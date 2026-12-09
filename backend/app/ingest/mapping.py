"""Suggesting which file column fills which standard field, guessing the export kind, and previewing the result."""

from __future__ import annotations

import re
from collections import Counter
from difflib import SequenceMatcher

from app.ingest.schema import KINDS, SCHEMAS, Field, Invalid, convert

_PREFIXES = ("alert_", "case_", "incident_", "event_", "ticket_", "asset_", "log_")


def norm(name: str) -> str:
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", name.strip())  # camelCase -> camel_Case
    return re.sub(r"[^a-z0-9@:]+", "_", text.lower()).strip("_")


def _name_score(column: str, f: Field) -> float:
    c = norm(column)
    synonyms = [norm(s) for s in (f.name, *f.synonyms)]
    if c in synonyms:
        return 1.0
    stripped = c
    for p in _PREFIXES:
        if stripped.startswith(p) and len(stripped) > len(p) + 1:
            stripped = stripped[len(p):]
    if stripped in synonyms:
        return 0.9
    best = max(SequenceMatcher(None, c, s).ratio() for s in synonyms)
    parts = set(c.split("_"))
    if any(s in parts for s in synonyms if "_" not in s and len(s) > 3):
        best = max(best, 0.75)
    return best if best >= 0.72 else 0.0


def _value_score(f: Field, column: dict) -> float:
    """Share of the column's example values that convert cleanly to this field's type (1.0 for free text)."""
    if f.kind == "text":
        return 1.0
    samples = [t["value"] for t in column.get("top", [])]
    for key in ("min", "max"):
        if column.get(key):
            samples.append(column[key])
    if not samples:
        return 0.5
    ok = 0
    for value in samples:
        try:
            convert(f, value, column["name"])
            ok += 1
        except Invalid:
            pass
    return ok / len(samples)


def suggest(kind: str, columns: list[dict]) -> dict[str, dict]:
    """{field: {"column": name, "confidence": 0..1}} using names first, then whether the values fit."""
    schema = SCHEMAS[kind]
    candidates = []
    for f in schema.fields:
        for col in columns:
            name = _name_score(col["name"], f)
            if not name:
                continue
            values = _value_score(f, col)
            if f.kind != "text" and values < 0.3:
                continue
            candidates.append((round(name * (0.6 + 0.4 * values), 3), f.name, col["name"]))
    candidates.sort(reverse=True)
    used_fields: set[str] = set()
    used_columns: set[str] = set()
    out: dict[str, dict] = {}
    for score, field_name, column in candidates:
        if field_name in used_fields or column in used_columns:
            continue
        out[field_name] = {"column": column, "confidence": score}
        used_fields.add(field_name)
        used_columns.add(column)
    return out


def guess_kind(columns: list[dict]) -> list[dict]:
    """Every export kind with how well the file's columns cover it, best first."""
    ranked = []
    for kind in KINDS:
        schema = SCHEMAS[kind]
        mapping = suggest(kind, columns)
        required = [f for f in schema.fields if f.required]
        optional = [f for f in schema.fields if not f.required]
        req = sum(mapping.get(f.name, {}).get("confidence", 0) for f in required) / max(1, len(required))
        opt = sum(1 for f in optional if f.name in mapping) / max(1, len(optional))
        ranked.append({"kind": kind, "score": round(0.8 * req + 0.2 * opt, 3),
                       "missing_required": [f.name for f in required if f.name not in mapping]})
    ranked.sort(key=lambda r: r["score"], reverse=True)
    return ranked


def check_mapping(kind: str, mapping: dict[str, str], columns: list[str]) -> list[str]:
    """Problems that block an import: unknown fields, unknown columns, a column used twice, required fields unmapped."""
    schema = SCHEMAS[kind]
    problems = []
    for field_name, column in mapping.items():
        if schema.get(field_name) is None:
            problems.append(f"'{field_name}' is not a field of {kind}.")
        if column not in columns:
            problems.append(f"Column '{column}' is not in the file.")
    used = Counter(mapping.values())
    problems += [f"Column '{c}' is used for more than one field." for c, n in used.items() if n > 1]
    problems += [f"Choose a column for '{f.label}'." for f in schema.fields if f.required and f.name not in mapping]
    return problems


def convert_row(kind: str, mapping: dict[str, str], columns: list[str], row: tuple) -> tuple[dict, list[tuple[str, str]]]:
    """One raw row -> typed values and a list of (field, problem)."""
    schema = SCHEMAS[kind]
    values: dict = {}
    problems: list[tuple[str, str]] = []
    index = {c: i for i, c in enumerate(columns)}
    for f in schema.fields:
        column = mapping.get(f.name)
        if column is None:
            continue
        try:
            values[f.name] = convert(f, row[index[column]], column)
        except Invalid as exc:
            problems.append((f.name, str(exc)))
            values[f.name] = None
        if f.required and values.get(f.name) is None and not any(p[0] == f.name for p in problems):
            problems.append((f.name, "is empty"))
    return values, problems
