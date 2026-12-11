"""Turning raw logs into rows and columns.

Structured files (CSV, Parquet) are read by DuckDB directly. Everything else is parsed here, line by line, into
a temporary CSV with generated column names (c0, c1, ...), which DuckDB then reads. The original column names are
kept only as display labels, so a hostile name in a log can never become part of a query.

Recognised text formats (decided from the first 200 lines):
  apache   web server access logs (Apache / Nginx common and combined)
  syslog   RFC 5424 and RFC 3164 (BSD) syslog lines, with priority decoded into facility and severity
  cef      ArcSight Common Event Format, with or without a syslog header
  zeek     Zeek / Bro tab-separated logs with a #fields header
  logfmt   key=value lines
  lines    anything else: one row per line, with a time and a level picked out when a line has them
"""

from __future__ import annotations

import csv
import json
import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

MAX_COLUMNS = 200
MAX_VALUE = 2000
FLATTEN_DEPTH = 4

LABEL = {
    "csv": "Delimited text (CSV)", "json": "JSON", "jsonl": "JSON lines", "parquet": "Parquet",
    "apache": "Web server access log", "syslog": "Syslog", "cef": "Common Event Format (CEF)",
    "zeek": "Zeek log", "logfmt": "Key=value log", "lines": "Plain text lines",
}

APACHE = re.compile(
    r'^(?P<client_ip>\S+) (?P<ident>\S+) (?P<user>\S+) \[(?P<time>[^\]]+)\] "(?P<method>[A-Z]+|-) ?(?P<path>[^" ]*)'
    r' ?(?P<protocol>[^"]*)" (?P<status>\d{3}) (?P<bytes>\d+|-)(?: "(?P<referrer>[^"]*)" "(?P<user_agent>[^"]*)")?'
)
SYSLOG5424 = re.compile(
    r"^<(?P<pri>\d{1,3})>1 (?P<time>\S+) (?P<host>\S+) (?P<app>\S+) (?P<procid>\S+) (?P<msgid>\S+)"
    r" (?P<sd>-|(?:\[(?:[^\]\\]|\\.)*\])+) ?(?P<message>.*)$"
)
SYSLOG3164 = re.compile(
    r"^(?:<(?P<pri>\d{1,3})>)?(?P<time>[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d) (?P<host>\S+) "
    r"(?P<app>[^\[:\s]+)(?:\[(?P<pid>\d+)\])?: ?(?P<message>.*)$"
)
CEF = re.compile(r"CEF:(?P<version>\d+)\|")
KV = re.compile(r'([A-Za-z_][\w.\-]*)=("(?:[^"\\]|\\.)*"|\S*)')
CONTROL = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
LEADING_TIME = re.compile(
    r"^\[?(?P<time>\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?"
    r"|[A-Z][a-z]{2} [ \d]\d \d\d:\d\d:\d\d)\]?\s*"
)
LEVEL = re.compile(r"\b(TRACE|DEBUG|INFO|NOTICE|WARN(?:ING)?|ERROR|ERR|CRIT(?:ICAL)?|ALERT|FATAL|EMERG(?:ENCY)?)\b", re.I)

SEVERITY = ["emergency", "alert", "critical", "error", "warning", "notice", "informational", "debug"]
FACILITY = ["kernel", "user", "mail", "system", "security", "syslog", "printer", "news", "uucp", "clock", "authpriv",
            "ftp", "ntp", "audit", "alert", "cron", "local0", "local1", "local2", "local3", "local4", "local5", "local6",
            "local7"]


def clean(value: object) -> str:
    """Text safe to store and show: no terminal escape codes or control characters, at most 2000 characters."""
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)
    return CONTROL.sub("", text)[:MAX_VALUE]


def plain_log(lines: list[str]) -> bool:
    """Most lines start with a timestamp: an application log, even if a comma in the time makes it look like CSV."""
    return bool(lines) and sum(1 for line in lines if LEADING_TIME.match(line)) >= 0.6 * len(lines)


def detect_text(lines: list[str]) -> str:
    """The text format most lines match; 'lines' when none fits at least 60% of them."""
    if not lines:
        return "lines"
    if lines[0].startswith("#separator") or any(line.startswith("#fields\t") for line in lines[:12]):
        return "zeek"
    body = [line for line in lines if not line.startswith("#")] or lines
    counts = {
        "cef": sum(1 for line in body if CEF.search(line)),
        "apache": sum(1 for line in body if APACHE.match(line)),
        "syslog": sum(1 for line in body if SYSLOG5424.match(line) or SYSLOG3164.match(line)),
        "logfmt": sum(1 for line in body if len(KV.findall(line)) >= 3 and "=" in line.split(" ", 1)[0]),
    }
    best, hits = max(counts.items(), key=lambda kv: kv[1])
    return best if hits >= 0.6 * len(body) else "lines"


# ---------------------------------------------------------------------------- timestamps written as ISO 8601 UTC

def _iso(dt: datetime) -> str:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _apache_time(text: str) -> str:
    try:
        return _iso(datetime.strptime(text, "%d/%b/%Y:%H:%M:%S %z"))
    except ValueError:
        return text


def _bsd_time(text: str, now: datetime) -> str:
    """BSD syslog times carry no year: take this year, or last year if that would put the line in the future."""
    try:
        dt = datetime.strptime(f"{now.year} {' '.join(text.split())}", "%Y %b %d %H:%M:%S").replace(tzinfo=UTC)
    except ValueError:
        return text
    if dt > now + timedelta(days=1):
        dt = dt.replace(year=now.year - 1)
    return _iso(dt)


def _pri(pri: str | None) -> tuple[str, str]:
    if not pri or not pri.isdigit() or int(pri) > 191:
        return "", ""
    value = int(pri)
    return FACILITY[value // 8], SEVERITY[value % 8]


# ---------------------------------------------------------------------------- one generator per format

def _lines(path: Path) -> Iterator[str]:
    with path.open("r", encoding="utf-8", errors="replace", newline="") as f:
        for raw in f:
            line = raw.rstrip("\r\n")
            if line.strip():
                yield line


def _apache(path: Path) -> Iterator[dict]:
    names = ["time", "client_ip", "user", "method", "path", "protocol", "status", "bytes", "referrer", "user_agent"]
    for n, line in enumerate(_lines(path), 1):
        m = APACHE.match(line)
        if not m:
            yield {"line": n, "unparsed": line}
            continue
        row = {k: m.group(k) for k in names}
        row["time"] = _apache_time(row["time"])
        row = {k: ("" if v in (None, "-") else v) for k, v in row.items()}
        yield {"line": n, **row}


IPV4 = re.compile(r"(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])")
MSG_USER = re.compile(r"(?:\bfor (?:invalid user )?|\buser[= ])([A-Za-z0-9._@$\-]{1,64})")


def _from_message(row: dict, message: str, *, user: bool = True) -> dict:
    """Picks the first IP address (and, for syslog, the user name) out of a free-text message."""
    if m := IPV4.search(message):
        row["address_in_message"] = m.group(0)
    if user and (m := MSG_USER.search(message)):
        row["user_in_message"] = m.group(1)
    return row


def _syslog(path: Path) -> Iterator[dict]:
    now = datetime.now(UTC)
    for n, line in enumerate(_lines(path), 1):
        if m := SYSLOG5424.match(line):
            facility, severity = _pri(m.group("pri"))
            yield _from_message({"line": n, "time": m.group("time"), "host": m.group("host"), "app": m.group("app"),
                                 "process_id": m.group("procid"), "message_id": m.group("msgid"), "facility": facility,
                                 "severity": severity, "message": m.group("message")}, m.group("message"))
        elif m := SYSLOG3164.match(line):
            facility, severity = _pri(m.group("pri"))
            yield _from_message({"line": n, "time": _bsd_time(m.group("time"), now), "host": m.group("host"),
                                 "app": m.group("app"), "process_id": m.group("pid") or "", "facility": facility,
                                 "severity": severity, "message": m.group("message")}, m.group("message"))
        else:
            yield {"line": n, "unparsed": line}


def _cef_split(text: str, parts: int) -> list[str]:
    """Splits on | that are not escaped as \\|."""
    out, cur, i = [], [], 0
    while i < len(text):
        ch = text[i]
        if ch == "\\" and i + 1 < len(text):
            cur.append(text[i + 1])
            i += 2
            continue
        if ch == "|" and len(out) < parts - 1:
            out.append("".join(cur))
            cur = []
        else:
            cur.append(ch)
        i += 1
    out.append("".join(cur))
    return out


CEF_EXT_KEY = re.compile(r"(?:^|\s)([A-Za-z0-9_.]+)=")


def _cef_extension(ext: str) -> dict:
    """CEF extension values may contain spaces; a value runs until the next ' key='."""
    keys = list(CEF_EXT_KEY.finditer(ext))
    out = {}
    for i, k in enumerate(keys):
        end = keys[i + 1].start() if i + 1 < len(keys) else len(ext)
        out[k.group(1)] = ext[k.end():end].strip().replace("\\=", "=")
    return out


def _cef_time(value: str) -> str:
    if value.isdigit() and len(value) >= 12:
        return _iso(datetime.fromtimestamp(int(value) / 1000, UTC))
    for fmt in ("%b %d %Y %H:%M:%S", "%b %d %Y %H:%M:%S.%f"):
        try:
            return _iso(datetime.strptime(value, fmt))
        except ValueError:
            continue
    return value


def _cef(path: Path) -> Iterator[dict]:
    now = datetime.now(UTC)
    for n, line in enumerate(_lines(path), 1):
        m = CEF.search(line)
        if not m:
            yield {"line": n, "unparsed": line}
            continue
        header = line[: m.start()].strip()
        fields = _cef_split(line[m.start() + 4:], 8)
        if len(fields) < 8:
            yield {"line": n, "unparsed": line}
            continue
        row = {"line": n, "vendor": fields[1], "product": fields[2], "product_version": fields[3],
               "signature_id": fields[4], "name": fields[5], "severity": fields[6]}
        ext = _cef_extension(fields[7])
        time = ext.pop("rt", "") or ext.pop("end", "")
        if not time and (h := SYSLOG3164.match(header + " x: y") if header else None):
            time = _bsd_time(h.group("time"), now)
        row["time"] = _cef_time(time) if time else ""
        row.update(ext)
        yield row


def _zeek(path: Path) -> Iterator[dict]:
    names: list[str] = []
    sep, empty, unset = "\t", "(empty)", "-"
    n = 0
    for line in _lines(path):
        if line.startswith("#"):
            if line.startswith("#separator"):
                token = line.split(" ", 1)[-1].strip()
                sep = bytes(token, "utf-8").decode("unicode_escape") if token.startswith("\\x") else token
            elif line.startswith("#fields"):
                names = line.split(sep)[1:]
            elif line.startswith("#empty_field"):
                empty = line.split(sep)[1] if sep in line else empty
            elif line.startswith("#unset_field"):
                unset = line.split(sep)[1] if sep in line else unset
            continue
        n += 1
        values = line.split(sep)
        if not names:
            names = [f"field_{i + 1}" for i in range(len(values))]
        row = {"line": n}
        for k, v in zip(names, values, strict=False):
            row[k] = "" if v in (empty, unset) else v
        if "ts" in row and re.fullmatch(r"\d{9,10}(\.\d+)?", row["ts"]):
            row["ts"] = _iso(datetime.fromtimestamp(float(row["ts"]), UTC))
        yield row


def _logfmt(path: Path) -> Iterator[dict]:
    for n, line in enumerate(_lines(path), 1):
        pairs = KV.findall(line)
        if not pairs:
            yield {"line": n, "unparsed": line}
            continue
        row = {"line": n}
        for k, v in pairs:
            if v.startswith('"') and v.endswith('"') and len(v) >= 2:
                v = v[1:-1].replace('\\"', '"')
            row[k] = v
        yield row


def _plain(path: Path) -> Iterator[dict]:
    now = datetime.now(UTC)
    for n, line in enumerate(_lines(path), 1):
        row = {"line": n, "time": "", "level": "", "message": line}
        if m := LEADING_TIME.match(line):
            t = m.group("time")
            row["time"] = _bsd_time(t, now) if t[:3].isalpha() else t.replace(",", ".")
            row["message"] = line[m.end():]
        if lv := LEVEL.search(row["message"][:80]):
            word = lv.group(1).upper()
            row["level"] = {"WARN": "WARNING", "ERR": "ERROR", "CRIT": "CRITICAL", "EMERG": "EMERGENCY"}.get(word, word)
        yield _from_message(row, row["message"], user=False)


def _flatten(record: object, prefix: str = "", depth: int = 0, out: dict | None = None) -> dict:
    out = {} if out is None else out
    if isinstance(record, dict) and depth < FLATTEN_DEPTH:
        for k, v in record.items():
            _flatten(v, f"{prefix}.{k}" if prefix else str(k), depth + 1, out)
    elif prefix:
        out[prefix] = "" if record is None else (record if isinstance(record, str) else json.dumps(record, default=str)
                                                  if isinstance(record, (dict, list)) else str(record))
    else:
        out["value"] = record if isinstance(record, str) else json.dumps(record, default=str)
    return out


def _json_records(path: Path, fmt: str) -> Iterator[dict]:
    from app.ingest.files import Rejected

    if fmt == "jsonl":
        with path.open("r", encoding="utf-8", errors="replace") as f:
            for n, line in enumerate(f, 1):
                if not line.strip():
                    continue
                try:
                    yield _flatten(json.loads(line))
                except ValueError:
                    yield {"unparsed": line.strip()[:MAX_VALUE], "line": str(n)}
        return
    try:
        with path.open("r", encoding="utf-8", errors="replace") as f:
            doc = json.load(f)
    except ValueError:
        raise Rejected("This JSON could not be read. Check that it is complete.") from None
    if isinstance(doc, dict):
        # A wrapper object such as {"Records": [...]} or {"hits": {"hits": [...]}}: use its largest list of records.
        lists = []

        def walk(node: object, depth: int) -> None:
            if depth > 3 or not isinstance(node, dict):
                return
            for v in node.values():
                if isinstance(v, list) and v and all(isinstance(x, dict) for x in v[:50]):
                    lists.append(v)
                else:
                    walk(v, depth + 1)

        walk(doc, 0)
        doc = max(lists, key=len) if lists else [doc]
    if not isinstance(doc, list):
        raise Rejected("This JSON holds a single value, not records.")
    for item in doc:
        yield _flatten(item)


PARSERS = {"apache": _apache, "syslog": _syslog, "cef": _cef, "zeek": _zeek, "logfmt": _logfmt, "lines": _plain}


def records(path: Path, fmt: str) -> Iterable[dict]:
    if fmt in ("json", "jsonl"):
        return _json_records(path, fmt)
    return PARSERS[fmt](path)


@dataclass
class Parsed:
    names: list[str]  # display names, in column order c0..cN
    rows: int
    unparsed: int  # lines that did not match the detected format (kept as 'unparsed')
    truncated: bool  # more than max_rows records existed
    dropped_columns: bool  # more than MAX_COLUMNS distinct fields existed


def to_csv(path: Path, fmt: str, target: Path, max_rows: int) -> Parsed:
    """Writes the parsed records to target as CSV with headers c0..cN. Rows are held in memory only up to the
    row limit, so the full column list is known before writing."""
    names: dict[str, int] = {}
    rows: list[dict] = []
    unparsed = 0
    more = False
    dropped_columns = False
    for rec in records(path, fmt):
        if len(rows) >= max_rows:
            more = True
            break
        if "unparsed" in rec:
            unparsed += 1
        row = {}
        for k, v in rec.items():
            key = clean(str(k))[:120] or "field"
            if key not in names:
                if len(names) >= MAX_COLUMNS:
                    dropped_columns = True
                    continue
                names[key] = len(names)
            row[names[key]] = clean(v) if v is not None else ""
        rows.append(row)
    with target.open("w", encoding="utf-8", newline="") as out:
        writer = csv.writer(out, quoting=csv.QUOTE_ALL)
        writer.writerow([f"c{i}" for i in range(len(names))])
        width = len(names)
        for row in rows:
            writer.writerow([row.get(i, "") for i in range(width)])
    return Parsed(list(names), len(rows), unparsed, more, dropped_columns)
