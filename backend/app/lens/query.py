"""Answering dashboard questions about one Log Lens dataset.

Filters arrive as structured data, never as SQL: column keys are checked against the dataset's own profile and
every value is passed to DuckDB as a bound parameter. Each panel is counted with every filter except its own
(cross-filtering), so a selected bar still shows the alternatives next to it.

Insights are fixed rules over the counts (busiest period, longest silence, concentration, failure share). They
are arithmetic, not AI, and each one names the numbers behind it.
"""

from __future__ import annotations

import re
import statistics
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path

from app.ingest import engine

BUCKETS = [(timedelta(minutes=1), "1 minute"), (timedelta(minutes=5), "5 minutes"), (timedelta(minutes=15), "15 minutes"),
           (timedelta(hours=1), "1 hour"), (timedelta(hours=3), "3 hours"), (timedelta(hours=6), "6 hours"),
           (timedelta(days=1), "1 day"), (timedelta(days=7), "7 days"), (timedelta(days=30), "30 days")]
MAX_BUCKETS = 120
FAILURE = re.compile(r"fail|deny|denied|block|drop|reject|error|invalid|refused|unauthori[sz]ed|^4\d\d$|^5\d\d$|alert", re.I)
PANEL_ROLES = ["severity", "outcome", "event", "source_ip", "destination_ip", "user", "host", "port"]


class BadFilter(ValueError):
    """A filter that does not fit this dataset. The message is safe to show."""


@dataclass
class Filters:
    time: tuple[datetime, datetime] | None = None
    values: list[tuple[str, list[str | None], bool]] = field(default_factory=list)  # (key, values, exclude)
    ranges: list[tuple[str, float, float]] = field(default_factory=list)
    text: str = ""


def _columns(profile: dict) -> dict[str, dict]:
    return {c["key"]: c for c in profile["columns"]}


def where(profile: dict, f: Filters, skip: str | None = None) -> tuple[str, list]:
    cols = _columns(profile)
    clauses, params = [], []
    if f.time and profile.get("time_key"):
        clauses.append(f"{profile['time_key']} >= ? AND {profile['time_key']} < ?")
        params += [f.time[0], f.time[1]]
    for key, values, exclude in f.values:
        if key == skip:
            continue
        col = cols.get(key)
        if col is None or col["kind"] in ("time", "number", "empty"):
            raise BadFilter("A filter refers to a column this dataset does not have.")
        real = [v for v in values if v is not None]
        parts = []
        if real:
            parts.append(f"{key} IN ({', '.join('?' for _ in real)})")
            params += real
        if None in values:
            parts.append(f"{key} IS NULL")
        expr = "(" + " OR ".join(parts) + ")"
        clauses.append(f"NOT COALESCE({expr}, false)" if exclude else expr)
    for key, lo, hi in f.ranges:
        if key == skip:
            continue
        col = cols.get(key)
        if col is None or col["kind"] != "number":
            raise BadFilter("A range filter refers to a column that is not a number.")
        clauses.append(f"{key} >= ? AND {key} <= ?")
        params += [lo, hi]
    if f.text:
        searchable = [k for k, c in cols.items() if c["kind"] in ("category", "ip", "text", "id")]
        if searchable:
            clauses.append("(" + " OR ".join(f"contains(lower({k}), ?)" for k in searchable) + ")")
            params += [f.text.lower()] * len(searchable)
    return (" WHERE " + " AND ".join(clauses)) if clauses else "", params


def _bucket(span: timedelta, minimum: timedelta = timedelta(0)) -> tuple[timedelta, str]:
    for size, label in BUCKETS:
        if size >= minimum and span / size <= MAX_BUCKETS:
            return size, label
    return BUCKETS[-1]


def _floor(dt: datetime, size: timedelta) -> datetime:
    epoch = datetime(2000, 1, 3)  # a Monday, so 7-day buckets start on Mondays (DuckDB time_bucket does the same)
    return epoch + ((dt - epoch) // size) * size


def _duration(delta: timedelta) -> str:
    minutes = int(delta.total_seconds() // 60)
    days, rem = divmod(minutes, 1440)
    hours, mins = divmod(rem, 60)
    parts = [f"{days} day{'s' if days != 1 else ''}"] if days else []
    if hours:
        parts.append(f"{hours} h")
    if mins and not days:
        parts.append(f"{mins} min")
    return " ".join(parts) or "under a minute"


def panels_for(profile: dict) -> list[str]:
    cols = profile["columns"]
    by_role = {c.get("role"): c["key"] for c in cols if c.get("role")}
    useful = {c["key"] for c in cols if c["distinct"] > 1}
    chosen = [by_role[r] for r in PANEL_ROLES if r in by_role and by_role[r] in useful]
    rest = sorted((c for c in cols if c["kind"] in ("category", "ip") and c["key"] not in chosen and 1 < c["distinct"] <= 5000),
                  key=lambda c: (c["distinct"] > 40, -c["non_empty"], c["distinct"]))
    chosen += [c["key"] for c in rest]
    return chosen[:8]


def numbers_for(profile: dict) -> list[str]:
    cols = [c for c in profile["columns"] if c["kind"] == "number" and c["non_empty"] and c.get("chart", True)
            and c.get("role") != "port"]
    cols.sort(key=lambda c: c.get("role") != "bytes")
    return [c["key"] for c in cols[:3]]


def split_for(profile: dict) -> str | None:
    for role in ("severity", "outcome"):
        for c in profile["columns"]:
            if c.get("role") == role and 1 < c["distinct"] <= 8:
                return c["key"]
    return None


def tz_label(tz: int) -> str:
    if not tz:
        return "UTC"
    sign = "+" if tz > 0 else "-"
    return f"UTC{sign}{abs(tz) // 60:02d}:{abs(tz) % 60:02d}"


def dashboard(path: Path, profile: dict, f: Filters, tz: int = 0) -> dict:
    """tz: the viewer's offset from UTC in minutes. Timelines, the hour grid, insights and returned times use it;
    filters still compare in UTC."""
    con = engine.connect(path.parent)
    try:
        con.read_parquet(str(path)).create_view("t")
        w, p = where(profile, f)
        total = profile["rows"]
        matched = con.execute(f"SELECT count(*) FROM t{w}", p).fetchone()[0]
        out: dict = {"total": total, "matched": matched, "panels": [], "numbers": [], "timeline": None, "heatmap": None,
                     "insights": []}
        cols = _columns(profile)

        tkey = profile.get("time_key")
        if tkey:
            local = f"({tkey} + to_minutes({int(tz)}))"
            lo, hi = con.execute(f"SELECT min({local}), max({local}) FROM t{w}", p).fetchone()
            if lo and hi:
                date_only = profile.get("date_only", False)
                size, label = _bucket(max(hi - lo, timedelta(minutes=1)), timedelta(days=1) if date_only else timedelta(0))
                split = split_for(profile)
                start = _floor(lo, size)
                count = int((hi - start) / size) + 1
                series_names: list[str] = []
                if split:
                    # Chosen from the whole file, not the filtered rows, so a value keeps its colour while filtering.
                    tops = con.execute(f"SELECT {split}, count(*) FROM t GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 5").fetchall()
                    series_names = [v if v is not None else "(empty)" for v, _ in tops][:4]
                    has_other = len(tops) > 4
                    case = (f"CASE WHEN {split} IS NULL THEN '(empty)' WHEN {split} IN "
                            f"({', '.join('?' for _ in series_names) or 'NULL'}) THEN {split} ELSE 'other' END")
                    rows = con.execute(
                        f"SELECT time_bucket(INTERVAL '{int(size.total_seconds())} seconds', {local}, TIMESTAMP '2000-01-03') "
                        f"AS b, {case} AS s, count(*) FROM t{w} {'AND' if w else 'WHERE'} {tkey} IS NOT NULL GROUP BY 1, 2",
                        [*series_names, *p]).fetchall()
                    if has_other:  # noqa: SIM102
                        series_names.append("other")
                else:
                    rows = [(b, None, n) for b, n in con.execute(
                        f"SELECT time_bucket(INTERVAL '{int(size.total_seconds())} seconds', {local}, TIMESTAMP '2000-01-03') "
                        f"AS b, count(*) FROM t{w} {'AND' if w else 'WHERE'} {tkey} IS NOT NULL GROUP BY 1", p).fetchall()]
                index = {start + size * i: i for i in range(count)}
                totals = [0] * count
                by_series = {s: [0] * count for s in series_names}
                for b, s, n in rows:
                    i = index.get(b)
                    if i is None:
                        continue
                    totals[i] += n
                    if s in by_series:
                        by_series[s][i] += n
                out["timeline"] = {
                    "bucket": label, "bucket_seconds": int(size.total_seconds()),
                    "start": [(start + size * i).isoformat() for i in range(count)],
                    "total": totals, "split_key": split, "split_name": cols[split]["name"] if split else None,
                    "series": [{"name": s, "values": v} for s, v in by_series.items()],
                }
                out["timeline"]["tz_minutes"] = int(tz)
                out["insights"] += _time_insights(start, size, totals, label, tz)
                # A gap only means missing data when every event is counted: among, say, failed logins alone,
                # a quiet night is normal. So silence is looked for only without value, range or text filters.
                if not date_only and not (f.values or f.ranges or f.text):
                    out["insights"] += _silence(con, tkey, local, w, p, tz)
                hm = [] if date_only else con.execute(f"SELECT isodow({local}) - 1, hour({local}), count(*) FROM t{w} "
                                 f"{'AND' if w else 'WHERE'} {tkey} IS NOT NULL GROUP BY 1, 2", p).fetchall()
                grid = [[0] * 24 for _ in range(7)]
                for d, h, n in hm:
                    grid[d][h] = n
                out["heatmap"] = None if date_only else grid
            untimed = con.execute(f"SELECT count(*) FROM t{w} {'AND' if w else 'WHERE'} {tkey} IS NULL", p).fetchone()[0]
            if untimed:
                out["insights"].append({"kind": "quality", "count": untimed,
                                        "text": f"{untimed:,} matching rows have no readable time and are left out of the timeline."})

        selected = {k: v for k, v, _ in f.values}
        for key in panels_for(profile):
            wk, pk = where(profile, f, skip=key)
            top = con.execute(f"SELECT {key}, count(*) FROM t{wk} GROUP BY 1 ORDER BY 2 DESC, 1 NULLS LAST LIMIT 11", pk).fetchall()
            n_all = con.execute(f"SELECT count(*), approx_count_distinct({key}) FROM t{wk}", pk).fetchone()
            col = cols[key]
            out["panels"].append({"key": key, "name": col["name"], "role": col.get("role"), "kind": col["kind"],
                                  "values": [{"value": v, "count": n} for v, n in top[:10]], "more": len(top) > 10,
                                  "rows": n_all[0], "distinct": n_all[1], "selected": selected.get(key, [])})
            out["insights"] += _panel_insights(col, top, n_all[0])

        for key in numbers_for(profile):
            wk, pk = where(profile, f, skip=key)
            lo, hi, avg, med, n = con.execute(f"SELECT min({key}), max({key}), avg({key}), median({key}), count({key}) "
                                              f"FROM t{wk}", pk).fetchone()
            if not n:
                continue
            bins = []
            if hi > lo:
                width = (hi - lo) / 20
                counts = dict(con.execute(
                    f"SELECT least(floor(({key} - ?) / ?), 19)::INTEGER, count(*) FROM t{wk} "
                    f"{'AND' if wk else 'WHERE'} {key} IS NOT NULL GROUP BY 1", [lo, width, *pk]).fetchall())
                bins = [{"from": lo + width * i, "to": lo + width * (i + 1), "count": counts.get(i, 0)} for i in range(20)]
            else:
                bins = [{"from": lo, "to": hi, "count": n}]
            out["numbers"].append({"key": key, "name": cols[key]["name"], "role": cols[key].get("role"), "min": lo,
                                   "max": hi, "mean": avg, "median": med, "count": n, "bins": bins})
        out["insights"] = out["insights"][:6]
        return out
    finally:
        con.close()


def _time_insights(start: datetime, size: timedelta, totals: list[int], label: str, tz: int = 0) -> list[dict]:
    out = []
    active = [i for i, n in enumerate(totals) if n]
    if len(totals) >= 6 and active:
        peak = max(range(len(totals)), key=lambda i: totals[i])
        med = statistics.median(totals)
        if med >= 5 and totals[peak] >= 3 * med:  # a baseline of a handful of events is too thin to compare with
            at = start + size * peak
            out.append({"kind": "peak", "text": f"Busiest {label} starts {at.strftime('%d %b %H:%M')} {tz_label(tz)} "
                                                f"with {totals[peak]:,} events, {totals[peak] / med:.1f} times the typical "
                                                f"{label}.", "at": at.isoformat(), "until": (at + size).isoformat(),
                        "count": totals[peak], "ratio": round(totals[peak] / med, 1), "bucket": label})
    return out


def _silence(con, tkey: str, local: str, w: str, p: list, tz: int = 0) -> list[dict]:  # noqa: ANN001
    """The longest stretch with no events at all, measured exactly between consecutive events. Reported when it is
    at least 30 minutes and at least 60 times the usual (median) gap, so ordinary quiet nights are not flagged."""
    row = con.execute(
        f"WITH g AS (SELECT {local} AS a, lead({local}) OVER (ORDER BY {tkey}) AS b FROM t{w} {'AND' if w else 'WHERE'} "
        f"{tkey} IS NOT NULL), d AS (SELECT a, b, epoch(b) - epoch(a) AS s FROM g WHERE b IS NOT NULL) "
        f"SELECT (SELECT median(s) FROM d WHERE s > 0), a, b, s FROM d ORDER BY s DESC LIMIT 1", p).fetchone()
    if not row or row[0] is None:
        return []
    usual, a, b, gap = row
    if gap < 1800 or gap < 60 * usual:
        return []
    return [{"kind": "silence", "text": f"No events at all from {a.strftime('%d %b %H:%M')} to {b.strftime('%d %b %H:%M')} {tz_label(tz)} "
                                        f"({_duration(b - a)}), when the usual gap between events is {_duration(timedelta(seconds=usual))}. "
                                        "A source that stops sending can hide activity.",
             "from": a.isoformat(), "to": b.isoformat(), "seconds": int(gap), "usual_seconds": int(usual)}]


def _panel_insights(col: dict, top: list, rows: int) -> list[dict]:
    if not top or rows < 50:
        return []
    out = []
    role = col.get("role")
    value, n = top[0]
    if role in ("source_ip", "user", "host", "destination_ip") and value is not None and n / rows >= 0.25 and len(top) > 1:
        out.append({"kind": "concentration", "text": f"{value} accounts for {n / rows:.0%} of matching events in "
                                                     f"'{col['name']}' ({n:,} of {rows:,}).",
                    "key": col["key"], "column": col["name"], "value": value, "count": n, "rows": rows})
    if role == "outcome":
        failed = sum(c for v, c in top if v is not None and FAILURE.search(str(v)))
        if failed and failed / rows >= 0.05:
            out.append({"kind": "failure", "text": f"{failed / rows:.0%} of matching events have a failure-type value in "
                                                   f"'{col['name']}' ({failed:,} of {rows:,}).", "key": col["key"], "column": col["name"],
                        "values": [v for v, _ in top if v is not None and FAILURE.search(str(v))], "count": failed, "rows": rows})
    return out


def rows(path: Path, profile: dict, f: Filters, offset: int, limit: int, tz: int = 0) -> dict:
    con = engine.connect(path.parent)
    try:
        con.read_parquet(str(path)).create_view("t")
        w, p = where(profile, f)
        cols = [c for c in profile["columns"] if c["kind"] != "empty"]
        keys = [c["key"] for c in cols]
        select = ", ".join(f"{c['key']} + to_minutes({int(tz)}) AS {c['key']}" if c["kind"] == "time" else c["key"] for c in cols)
        tkey = profile.get("time_key")
        order = f"t.{tkey} DESC NULLS LAST, t._n" if tkey else "t._n"
        result = con.execute(f"SELECT t._n, {select} FROM t{w} ORDER BY {order} LIMIT {int(limit)} OFFSET {int(offset)}",
                             p).fetchall()
        def fmt(v: object) -> object:
            if isinstance(v, datetime):
                return v.isoformat()
            if isinstance(v, float) and v.is_integer():
                return int(v)
            return v
        return {"keys": keys, "rows": [[fmt(v) for v in r] for r in result], "offset": offset}
    finally:
        con.close()
