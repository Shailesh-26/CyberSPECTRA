"""Building a Log Lens dataset: read the file, work out what each column is, write a typed Parquet copy.

Every column gets
  kind  time, number, ip, category, text or id (decided from the values, not the name)
  role  what it means in a log, when that can be told: time, severity, outcome, event, user, host, source_ip,
        destination_ip, port, bytes, message (decided from the name and the kind together)
The dashboards are chosen from these, so a firewall export, a web server log and a ticket dump each get their own.

Columns are stored as c0, c1, ... with the original names kept as labels; times are stored in UTC.
"""

from __future__ import annotations

import re
import secrets
from pathlib import Path

import duckdb

from app.ingest import engine
from app.ingest.files import Rejected
from app.lens import parse

TIME_FORMATS = ["%d/%m/%Y %H:%M:%S", "%d/%m/%Y %H:%M", "%d-%m-%Y %H:%M:%S", "%d-%m-%Y %H:%M", "%m/%d/%Y %I:%M:%S %p",
                "%m/%d/%Y %I:%M %p", "%Y/%m/%d %H:%M:%S", "%d/%b/%Y:%H:%M:%S %z", "%b %d %Y %H:%M:%S", "%d %b %Y %H:%M:%S",
                "%Y%m%d%H%M%S", "%d.%m.%Y %H:%M:%S"]
TIME_HINT = re.compile(r"time|date|^ts$|_ts$|^@?timestamp|epoch|created|updated|occurred|^rt$|^when$|logged", re.I)
# role: (kinds it can have, strong name pattern, weak name pattern). Patterns are matched on the last part of the
# column name (after the final dot), lower-cased. The strongest match wins; a column gets at most one role.
ROLES: dict[str, tuple[set[str], str, str]] = {
    "severity": ({"category"}, r"(^|_)(severity|sev|level|log_?level|priority|urgency)$", r"sever|level|prio"),
    "outcome": ({"category"}, r"(^|_)(outcome|result|disposition|verdict)$|^(act|conn_state|status|decision)$",
                r"outcome|result|action|allowed|status"),
    "event": ({"category"}, r"(^|_)(event_?name|event_?type|event_?code|event_?id|signature|rule_?name|alert_?name|activity|"
                            r"operation|title)$|^(name|method|msgid|message_?id)$",
              r"event|signature|rule|category|type|program|app|service|technique|tactic"),
    "source_ip": ({"ip", "category"}, r"(^|_)(src|src_?ip|source_?ip|source_?ip_?address|client_?ip|remote_?addr|ip_?address|"
                                      r"caller_?ip)$|^(client|c-ip|orig_h|ip|address_in_message)$", r"src|source|client|orig"),
    "destination_ip": ({"ip", "category"}, r"(^|_)(dst|dst_?ip|dest|dest_?ip|destination_?ip|server_?ip|target_?ip)$|^resp_h$",
                       r"dst|dest|resp_h"),
    "user": ({"category", "id"}, r"(^|_)(user|user_?name|username|account|account_?name|target_?user_?name|principal|actor|"
                                 r"login)$|^(suser|duser|user_in_message|subject_?user_?name)$", r"user(?!.?agent)|account|actor"),
    "host": ({"category", "id"}, r"(^|_)(host|host_?name|hostname|computer|computer_?name|device_?name|asset|server|machine|"
                                 r"workstation)$|^(device|dhost|shost|dvc|cs-host)$", r"host|computer|asset|server|machine"),
    "port": ({"category", "number"}, r"(^|_)(dpt|dst_?port|dest_?port|destination_?port|port)$|^resp_p$", r"(^|[^a-z])port$"),
    "bytes": ({"number"}, r"(^|_)(bytes|size|length|bytes_?out|bytes_?sent|orig_bytes|sent_?bytes|bytes_?in)$", r"bytes|size"),
    "message": ({"text", "category", "id"}, r"(^|_)(message|msg|description|text|details|summary|request|url|uri|path)$",
                r"message|description|request|url|path"),
}
GENERIC = {"name", "id", "type", "code", "ip", "address", "addr", "value", "action", "outcome", "port", "domain"}
NOT_NUMBERS = re.compile(r"^(line|spt|sport|src_?port|orig_p|source_?port|event_?version|version)$", re.I)


def assign_roles(columns: list[dict]) -> None:
    def base(c: dict) -> str:
        parts = [re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", x).strip().lower().replace(" ", "_") for x in c["name"].split(".")]
        # "host.name" means the host's name, "source.ip" the source address: keep the parent for generic words.
        return f"{parts[-2]}_{parts[-1]}" if len(parts) > 1 and parts[-1] in GENERIC else parts[-1]

    taken = {c["role"] for c in columns if c.get("role")}
    for role, (kinds, strong, weak) in ROLES.items():
        if role in taken:
            continue
        best, score = None, 0
        for c in columns:
            if c.get("role") or c["kind"] not in kinds:
                continue
            b = base(c)
            if role in ("source_ip", "destination_ip") and c["kind"] != "ip" and not re.search(r"ip|addr", b):
                continue
            s = 2 if re.search(strong, b) else 1 if re.search(weak, b) else 0
            if s > score:
                best, score = c, s
        if best is not None:
            best["role"] = role


PANEL_ORDER = ["severity", "outcome", "event", "source_ip", "destination_ip", "user", "host", "port"]


def _time_expr(col: str, epoch: bool) -> str:
    formats = "[" + ", ".join("'" + f + "'" for f in TIME_FORMATS) + "]"
    parts = [f"CAST(TRY_CAST({col} AS TIMESTAMPTZ) AS TIMESTAMP)", f"CAST(try_strptime({col}, {formats}) AS TIMESTAMP)"]
    if epoch:
        parts.append(f"CASE WHEN TRY_CAST({col} AS DOUBLE) BETWEEN 946684800 AND 4102444800 "
                     f"THEN CAST(to_timestamp(TRY_CAST({col} AS DOUBLE)) AS TIMESTAMP) "
                     f"WHEN TRY_CAST({col} AS DOUBLE) BETWEEN 946684800000 AND 4102444800000 "
                     f"THEN CAST(to_timestamp(TRY_CAST({col} AS DOUBLE) / 1000) AS TIMESTAMP) END")
    return "COALESCE(" + ", ".join(parts) + ")"


def build(path: Path, fmt: str, max_rows: int) -> tuple[str, dict]:
    """Returns (parquet file name, profile). Raises Rejected with a message for the user."""
    folder = path.parent
    con = engine.connect(folder)
    tmp_csv = folder / f"{secrets.token_hex(16)}.lens.csv"
    issues: list[dict] = []
    try:
        if fmt in ("csv", "parquet"):
            rel = engine.relation(con, path, fmt, as_text=True)
            names = list(rel.columns)
            if len(names) > parse.MAX_COLUMNS:
                raise Rejected(f"The file has {len(names)} columns; the limit is {parse.MAX_COLUMNS}.")
            rel.create_view("src")
            total = con.execute("SELECT count(*) FROM src").fetchone()[0]
            cols = ", ".join(f"{engine.q(n)} AS c{i}" for i, n in enumerate(names))
            con.execute(f"CREATE TABLE raw AS SELECT row_number() OVER () AS _n, {cols} FROM src LIMIT {int(max_rows)}")
            truncated = total > max_rows
        else:
            parsed = parse.to_csv(path, fmt, tmp_csv, max_rows)
            names, truncated = parsed.names, parsed.truncated
            if parsed.dropped_columns:
                issues.append({"level": "warning", "message": f"Records had more than {parse.MAX_COLUMNS} different fields; "
                                                              "the extra ones were left out."})
            if parsed.unparsed:
                issues.append({"level": "warning", "message": f"{parsed.unparsed:,} lines did not match the "
                                                              f"{parse.LABEL[fmt].lower()} pattern. They are kept in the "
                                                              "'unparsed' column so nothing is hidden."})
            if not names:
                raise Rejected("No records were found in the file.")
            con.execute("CREATE TABLE raw AS SELECT row_number() OVER () AS _n, * FROM read_csv($1, header = true, "
                        "all_varchar = true, quote = '\"', escape = '\"', strict_mode = false, null_padding = true)",
                        [str(tmp_csv)])
        rows = con.execute("SELECT count(*) FROM raw").fetchone()[0]
        if rows == 0:
            raise Rejected("The file has no rows.")
        if truncated:
            issues.append({"level": "warning", "message": f"Only the first {max_rows:,} rows were loaded (the limit per file)."})

        con.execute("CREATE TABLE s AS SELECT * FROM raw USING SAMPLE 20000 ROWS (reservoir, 7)")
        keys = [f"c{i}" for i in range(len(names))]
        parts = []
        for k in keys:
            v = f"NULLIF(trim({k}), '')"
            parts += [f"count({v})", f"approx_count_distinct({v})", f"avg(length({v}))",
                      f"count(TRY_CAST({v} AS DOUBLE))", f"count(*) FILTER (WHERE TRY_CAST({v} AS DOUBLE) = "
                      f"round(TRY_CAST({v} AS DOUBLE)))",
                      f"count(*) FILTER (WHERE regexp_full_match({v}, '(\\d{{1,3}}\\.){{3}}\\d{{1,3}}') OR "
                      f"regexp_full_match({v}, '[0-9a-fA-F]{{0,4}}(:[0-9a-fA-F]{{0,4}}){{2,7}}'))"]
        stats = con.execute(f"SELECT {', '.join(parts)} FROM s").fetchone()
        full = con.execute("SELECT " + ", ".join(f"count(NULLIF(trim({k}), '')), approx_count_distinct(NULLIF(trim({k}), ''))"
                                                 for k in keys) + " FROM raw").fetchone()

        columns: list[dict] = []
        for i, (k, name) in enumerate(zip(keys, names, strict=True)):
            nonempty, distinct, avglen, numeric, integer, ips = stats[i * 6: i * 6 + 6]
            avglen = float(avglen or 0)
            col = {"key": k, "name": name, "non_empty": full[i * 2], "distinct": full[i * 2 + 1]}
            kind = "category"
            if nonempty == 0:
                kind = "empty"
            else:
                epoch = bool(TIME_HINT.search(name.split(".")[-1]))
                timed = con.execute(f"SELECT count({_time_expr(f'NULLIF(trim({k}), {chr(39)}{chr(39)})', epoch)}) FROM s"
                                    ).fetchone()[0]
                numeric_only = numeric / nonempty >= 0.95
                if timed / nonempty >= 0.9 and (not numeric_only or epoch):
                    kind = "time"
                    col["epoch"] = epoch
                elif ips / nonempty >= 0.9:
                    kind = "ip"
                elif numeric_only:
                    small = integer / nonempty >= 0.95 and distinct <= 25
                    kind = "category" if small or re.search(r"port|code|id$|_id|status", name, re.I) and integer == numeric \
                        else "number"
                elif avglen >= 60 or (distinct > 500 and distinct / max(nonempty, 1) > 0.5 and avglen >= 25):
                    kind = "text"
                elif distinct / max(nonempty, 1) > 0.9 and distinct > 50:
                    kind = "id"
            if fmt not in ("csv", "parquet", "json", "jsonl") and name == "line":
                kind = "id"  # the line number added by the parser: useful in the table, meaningless in a chart
            col["kind"] = kind
            if kind == "number" and NOT_NUMBERS.search(name.split(".")[-1]):
                col["chart"] = False
            columns.append(col)

        known = {"apache": {"client_ip": "source_ip", "status": "outcome", "method": "event", "user": "user", "bytes": "bytes",
                            "path": "message"},
                 "syslog": {"severity": "severity", "app": "event", "host": "host", "message": "message",
                            "address_in_message": "source_ip", "user_in_message": "user"},
                 "cef": {"severity": "severity", "name": "event", "src": "source_ip", "dst": "destination_ip",
                         "suser": "user", "dhost": "host", "act": "outcome", "dpt": "port"},
                 "zeek": {"id.orig_h": "source_ip", "id.resp_h": "destination_ip", "id.resp_p": "port", "conn_state": "outcome",
                          "service": "event", "orig_bytes": "bytes"},
                 "lines": {"level": "severity", "message": "message", "address_in_message": "source_ip",
                           "user_in_message": "user"}}.get(fmt, {})
        for c in columns:
            if c["name"] in known and c["kind"] != "empty":
                c["role"] = known[c["name"]]
                if c["role"] == "message":
                    c["kind"] = "text"
                elif c["role"] in ("outcome", "event", "severity", "port") and c["kind"] in ("number", "id", "text"):
                    c["kind"] = "category"
        assign_roles(columns)
        times = [c for c in columns if c["kind"] == "time"]
        if times:
            primary = max(times, key=lambda c: (bool(TIME_HINT.search(c["name"])), c["non_empty"]))
            primary["role"] = "time"

        # Typed copy
        select = ["_n"]
        for c in columns:
            k = c["key"]
            v = f"NULLIF(trim({k}), '')"
            if c["kind"] == "time":
                select.append(f"{_time_expr(v, c.get('epoch', False))} AS {k}")
            elif c["kind"] == "number":
                select.append(f"TRY_CAST({v} AS DOUBLE) AS {k}")
            else:
                select.append(f"{v} AS {k}")
        name = f"{secrets.token_hex(16)}.parquet"
        con.execute(f"CREATE TABLE typed AS SELECT {', '.join(select)} FROM raw")
        con.execute(f"COPY typed TO '{folder / name}' (FORMAT parquet, COMPRESSION zstd)")

        for c in columns:
            k = c["key"]
            if c["kind"] in ("time", "number"):
                lo, hi, bad = con.execute(f"SELECT CAST(min({k}) AS VARCHAR), CAST(max({k}) AS VARCHAR), "
                                          f"count(*) FILTER (WHERE {k} IS NULL) FROM typed").fetchone()
                c["min"], c["max"] = lo, hi
                unreadable = bad - (rows - c["non_empty"])
                if unreadable > 0:
                    what = "a time" if c["kind"] == "time" else "a number"
                    issues.append({"level": "info", "message": f"{unreadable:,} values in '{c['name']}' could not be read as {what}."})
            elif c["kind"] != "empty":
                top = con.execute(f"SELECT left({k}, 80), count(*) FROM typed WHERE {k} IS NOT NULL GROUP BY 1 "
                                  f"ORDER BY 2 DESC, 1 LIMIT 3").fetchall()
                c["top"] = [{"value": v, "count": n} for v, n in top]
            if c["kind"] == "empty":
                issues.append({"level": "info", "message": f"'{c['name']}' is empty in every row."})

        duplicates = rows - con.execute("SELECT count(*) FROM (SELECT DISTINCT * EXCLUDE (_n) FROM typed)").fetchone()[0]
        if duplicates:
            issues.append({"level": "info", "message": f"{duplicates:,} rows are exact copies of another row."})
        primary_key = next((c["key"] for c in columns if c.get("role") == "time"), None)
        time_range, date_only = None, False
        if primary_key:
            lo, hi = con.execute(f"SELECT min({primary_key}), max({primary_key}) FROM typed").fetchone()
            time_range = [lo.isoformat() if lo else None, hi.isoformat() if hi else None]
            # Dates without a time of day (daily reports): the timeline should count days, not hours.
            date_only = con.execute(f"SELECT count(*) FILTER (WHERE {primary_key} <> date_trunc('day', {primary_key})) "
                                    f"FROM typed").fetchone()[0] == 0
        else:
            issues.append({"level": "info", "message": "No time column was found, so there is no timeline."})
        profile = {"rows": rows, "format": fmt, "format_label": parse.LABEL.get(fmt, fmt), "columns": columns,
                   "time_key": primary_key, "time_range": time_range, "date_only": date_only, "duplicates": duplicates, "issues": issues,
                   "truncated": truncated}
        return name, profile
    except duckdb.Error as exc:
        raise Rejected(f"The file could not be read: {engine._short(exc)}") from None
    finally:
        con.close()
        tmp_csv.unlink(missing_ok=True)
