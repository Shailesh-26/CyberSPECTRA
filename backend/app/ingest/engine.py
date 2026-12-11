"""Reading uploaded files with DuckDB, locked down, and profiling them (the data quality report).

The DuckDB connection is sandboxed before it touches the file: it may read only the organisation's own upload
folder, cannot reach the network, cannot load or install extensions, and the settings are then locked so nothing
can switch them back. Column names from the file are only ever used as quoted identifiers; values never become SQL.
"""

from __future__ import annotations

from pathlib import Path

import duckdb

from app.ingest.files import Rejected

MAX_COLUMNS = 200
TYPE_NAME = {
    "VARCHAR": "text", "BIGINT": "number", "INTEGER": "number", "SMALLINT": "number", "TINYINT": "number", "HUGEINT": "number",
    "UBIGINT": "number", "UINTEGER": "number", "DOUBLE": "number", "FLOAT": "number", "DECIMAL": "number", "BOOLEAN": "true or false",
    "DATE": "date", "TIMESTAMP": "date and time", "TIMESTAMP WITH TIME ZONE": "date and time", "TIMESTAMP_NS": "date and time",
    "TIMESTAMP_MS": "date and time", "TIMESTAMP_S": "date and time", "TIME": "time",
}


def connect(folder: Path) -> duckdb.DuckDBPyConnection:
    spill = folder.parent / ".tmp"  # DuckDB's overflow files stay inside the upload area too
    spill.mkdir(exist_ok=True)
    con = duckdb.connect(config={"autoinstall_known_extensions": False, "autoload_known_extensions": False, "threads": 2,
                                 "memory_limit": "512MB", "temp_directory": str(spill)})
    con.execute("SET TimeZone = 'UTC'")  # times without an offset are read as UTC, whatever the server's zone
    con.execute("SET allowed_directories = $1", [[str(folder) + "/"]])
    con.execute("SET enable_external_access = false")
    con.execute("SET lock_configuration = true")
    return con


def q(name: str) -> str:
    """Quote a column name as an identifier (double quotes doubled), so a hostile header cannot become SQL."""
    return '"' + name.replace('"', '""') + '"'


def relation(con: duckdb.DuckDBPyConnection, path: Path, fmt: str, *, as_text: bool) -> duckdb.DuckDBPyRelation:
    try:
        if fmt == "csv":
            # ignore_errors skips rows with the wrong number of values; they are counted by comparing line counts.
            return con.read_csv(str(path), header=True, all_varchar=as_text, ignore_errors=True, null_padding=True,
                                sample_size=20480)
        if fmt in ("json", "jsonl"):
            rel = con.read_json(str(path), format="array" if fmt == "json" else "newline_delimited",
                                maximum_object_size=1_048_576, sample_size=20480)
            if as_text:
                cols = ", ".join(f"CAST({q(c)} AS VARCHAR) AS {q(c)}" for c in rel.columns)
                return rel.project(cols)
            return rel
        if fmt == "parquet":
            rel = con.read_parquet(str(path))
            if as_text:
                cols = ", ".join(f"CAST({q(c)} AS VARCHAR) AS {q(c)}" for c in rel.columns)
                return rel.project(cols)
            return rel
    except duckdb.Error as exc:
        raise Rejected(f"The file could not be read: {_short(exc)}") from None
    raise Rejected("Unsupported format.")


def _short(exc: Exception) -> str:
    text = str(exc).split("\n")[0]
    # Never echo server paths back to the user.
    return text.split(" file ")[0][:160] if "/" in text or "\\" in text else text[:160]


def _type_name(duck_type: str) -> str:
    base = duck_type.split("(")[0].upper()
    if base.startswith(("STRUCT", "MAP", "LIST")) or duck_type.endswith("[]"):
        return "nested"
    return TYPE_NAME.get(base, "text")


def profile(path: Path, fmt: str, max_rows: int) -> dict:
    """Row count, columns with types, empties, distinct values, examples, and data quality issues."""
    con = connect(path.parent)
    try:
        rel = relation(con, path, fmt, as_text=False)
        columns = rel.columns
        types = [str(t) for t in rel.types]
        if not columns:
            raise Rejected("No columns were found in the file.")
        if len(columns) > MAX_COLUMNS:
            raise Rejected(f"The file has {len(columns)} columns; the limit is {MAX_COLUMNS}.")
        rel.create_view("src")
        try:
            rows = con.execute("SELECT count(*) FROM src").fetchone()[0]
        except duckdb.Error as exc:
            raise Rejected(f"The file could not be read: {_short(exc)}") from None
        if rows == 0:
            raise Rejected("The file has column names but no rows.")
        if rows > max_rows:
            raise Rejected(f"The file has {rows:,} rows; the limit is {max_rows:,} per upload. Split it by month.")

        parts = []
        for c in columns:
            col = q(c)
            parts.append(f"count(*) FILTER (WHERE {col} IS NULL OR trim(CAST({col} AS VARCHAR)) = '')")
            parts.append(f"approx_count_distinct({col})")
            parts.append(f"count(*) FILTER (WHERE regexp_matches(CAST({col} AS VARCHAR), '^[=+\\-@]') "
                         f"AND NOT regexp_matches(CAST({col} AS VARCHAR), '^[+\\-]?[0-9.]+$'))")
        stats = con.execute(f"SELECT {', '.join(parts)} FROM src").fetchone()
        try:
            duplicates = rows - con.execute("SELECT count(*) FROM (SELECT DISTINCT * FROM src)").fetchone()[0]
        except duckdb.Error:
            duplicates = 0

        cols_out = []
        issues: list[dict] = []
        for i, (c, t) in enumerate(zip(columns, types, strict=True)):
            empty, distinct, formula = stats[i * 3], stats[i * 3 + 1], stats[i * 3 + 2]
            col = q(c)
            top = con.execute(
                f"SELECT left(CAST({col} AS VARCHAR), 60) AS v, count(*) AS n FROM src "
                f"WHERE {col} IS NOT NULL AND trim(CAST({col} AS VARCHAR)) <> '' GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5"
            ).fetchall()
            info = {
                "name": c,
                "type": _type_name(t),
                "empty": empty,
                "empty_share": round(empty / rows, 4),
                "distinct": distinct,
                "top": [{"value": v, "count": n} for v, n in top],
            }
            if info["type"] in ("number", "date", "date and time"):
                lo, hi = con.execute(f"SELECT CAST(min({col}) AS VARCHAR), CAST(max({col}) AS VARCHAR) FROM src").fetchone()
                info["min"], info["max"] = lo, hi
            cols_out.append(info)
            if empty == rows:
                issues.append({"level": "warning", "column": c, "message": "Every value is empty."})
            elif empty / rows > 0.5:
                issues.append({"level": "info", "column": c, "message": f"{round(empty / rows * 100)}% of values are empty."})
            if formula:
                issues.append({"level": "warning", "column": c,
                               "message": f"{formula} values start with =, +, - or @. They are stored as plain text and "
                                          "would be escaped if exported to a spreadsheet."})
            if c.startswith("column") and c[6:].isdigit():
                issues.append({"level": "warning", "column": c, "message": "This column has no name in the file."})
        if duplicates:
            issues.append({"level": "warning", "column": None,
                           "message": f"{duplicates:,} rows are exact copies of another row. Copies are imported once."})
        skipped = _malformed_lines(path, rows) if fmt == "csv" else 0
        if skipped:
            issues.append({"level": "warning", "column": None,
                           "message": f"About {skipped:,} lines could not be split into the right number of values and were skipped."})
        return {"rows": rows, "columns": cols_out, "duplicates": duplicates, "issues": issues}
    finally:
        con.close()


def _malformed_lines(path: Path, rows: int) -> int:
    """Data lines in a CSV that DuckDB could not read (line count minus rows minus the header). Quoted line breaks
    can make this an overestimate, so it is reported as 'about'."""
    with path.open("rb") as f:
        lines = sum(1 for line in f if line.strip())
    return max(0, lines - 1 - rows)


def text_rows(path: Path, fmt: str, columns: list[str], *, limit: int | None = None, batch: int = 5000):
    """Yields lists of row tuples (all values as text) for the chosen columns, in file order."""
    con = connect(path.parent)
    try:
        rel = relation(con, path, fmt, as_text=True)
        present = [c for c in columns if c in rel.columns]
        missing = set(columns) - set(present)
        if missing:
            raise Rejected(f"Columns not found in the file: {', '.join(sorted(missing))}")
        rel.create_view("rows_src")
        select = ", ".join(q(c) for c in columns) if columns else "1"
        result = con.execute(f"SELECT {select} FROM rows_src" + (f" LIMIT {int(limit)}" if limit else ""))
        while chunk := result.fetchmany(batch):
            yield chunk
    finally:
        con.close()
