"""Saving uploaded files safely and recognising what they are from their content, never from their name.

- Streamed to disk in chunks; stopped as soon as the size limit is passed (a huge file never fills memory).
- Stored under UPLOAD_DIR/<organisation id>/<random name>; the user's file name is never used as a path.
- Kind of file decided by looking at its bytes: Parquet (PAR1 magic), JSON array, JSON lines, or delimited text.
  Executables, archives, PDFs, office files and other binary files are refused with a clear message.
- Text that is not UTF-8 (UTF-16, Windows-1252) is converted to UTF-8 first, so every reader sees one encoding.
"""

from __future__ import annotations

import codecs
import hashlib
import json
import re
import secrets
import unicodedata
import uuid
from dataclasses import dataclass
from pathlib import Path

from fastapi import UploadFile

from app.core.config import get_settings

CHUNK = 1024 * 1024
SNIFF_BYTES = 64 * 1024

REFUSED_MAGIC = [
    (b"MZ", "a Windows program"),
    (b"\x7fELF", "a Linux program"),
    (b"%PDF", "a PDF"),
    (b"PK\x03\x04", "a ZIP archive or Office file (save the sheet as CSV first)"),
    (b"\x1f\x8b", "a compressed (gzip) file (extract it first)"),
    (b"Rar!", "a RAR archive"),
    (b"7z\xbc\xaf", "a 7-Zip archive"),
    (b"\xd0\xcf\x11\xe0", "an old Office file (save it as CSV first)"),
    (b"ElfFile", "a Windows event log in binary form (export it as CSV, XML or JSON first)"),
    (b"\x89PNG", "an image"),
    (b"\xff\xd8\xff", "an image"),
    (b"GIF8", "an image"),
    (b"SQLite format", "a database file"),
]


class Rejected(Exception):
    """The file cannot be accepted. The message is safe to show to the user."""


@dataclass
class Saved:
    path: Path
    stored_name: str
    size: int
    sha256: str
    fmt: str  # csv, json, jsonl, parquet; Log Lens also: apache, syslog, cef, zeek, logfmt, lines
    encoding: str  # utf-8, utf-16 (converted), cp1252 (converted), binary
    converted: bool


def upload_root() -> Path:
    root = Path(get_settings().upload_dir)
    if not root.is_absolute():
        root = Path(__file__).resolve().parents[2] / root
    root.mkdir(parents=True, exist_ok=True)
    return root.resolve()


def org_dir(organisation_id: uuid.UUID) -> Path:
    path = upload_root() / str(organisation_id)
    path.mkdir(parents=True, exist_ok=True)
    return path


def clean_name(name: str | None) -> str:
    """A display-only version of the user's file name: no paths, no control characters, at most 200 characters."""
    base = (name or "upload").replace("\\", "/").split("/")[-1]
    base = unicodedata.normalize("NFC", base)
    base = "".join(ch for ch in base if ch.isprintable()).strip().strip(".")
    return (base or "upload")[:200]


async def save(file: UploadFile, organisation_id: uuid.UUID, *, lens: bool = False) -> Saved:
    """Streams the upload to disk and recognises it. lens=True also accepts raw text logs (Log Lens)."""
    limit = get_settings().upload_max_mb * 1024 * 1024
    stored = f"{secrets.token_hex(16)}.bin"
    target = org_dir(organisation_id) / stored
    digest = hashlib.sha256()
    size = 0
    head = b""
    try:
        with target.open("wb") as out:
            while chunk := await file.read(CHUNK):
                size += len(chunk)
                if size > limit:
                    raise Rejected(f"The file is larger than {get_settings().upload_max_mb} MB.")
                if len(head) < SNIFF_BYTES:
                    head += chunk[: SNIFF_BYTES - len(head)]
                digest.update(chunk)
                out.write(chunk)
        if size == 0:
            raise Rejected("The file is empty.")
        fmt, encoding = (sniff_lens if lens else sniff)(head, target)
        converted = False
        if encoding not in ("utf-8", "binary"):
            transcode(target, encoding)
            converted = True
        return Saved(target, stored, size, digest.hexdigest(), fmt, encoding, converted)
    except BaseException:
        target.unlink(missing_ok=True)
        raise


def _refuse_binary(head: bytes, *, lens: bool = False) -> None:
    accepted = "CSV, JSON, JSON lines, Parquet or a text log" if lens else "CSV, JSON, JSON lines or Parquet"
    for magic, what in REFUSED_MAGIC:
        if head.startswith(magic):
            raise Rejected(f"This looks like {what}. Upload {accepted}.")


def _parquet(path: Path) -> None:
    with path.open("rb") as f:
        f.seek(-4, 2)
        if f.read(4) != b"PAR1":
            raise Rejected("This Parquet file is incomplete or damaged.")


def _encoding(head: bytes) -> str:
    if head.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return "utf-16"
    sample = head.removeprefix(codecs.BOM_UTF8)
    if b"\x00" in sample:
        raise Rejected("This is not a text file. Upload CSV, JSON, JSON lines or Parquet.")
    try:
        sample.decode("utf-8")
    except UnicodeDecodeError as exc:
        # A multi-byte character cut off at the end of the sample is fine; anything else is not UTF-8.
        if not (len(head) >= SNIFF_BYTES and exc.start >= len(sample) - 4):
            return "cp1252"
    return "utf-8"


def _text(head: bytes, encoding: str) -> str:
    text = head.decode(encoding, errors="ignore").lstrip("\ufeff").lstrip()
    if not text:
        raise Rejected("The file has no readable content.")
    return text


def sniff(head: bytes, path: Path) -> tuple[str, str]:
    _refuse_binary(head)
    if head.startswith(b"PAR1"):
        _parquet(path)
        return "parquet", "binary"
    encoding = _encoding(head)
    text = _text(head, encoding)
    if text[0] == "[":
        return "json", encoding
    if text[0] == "{":
        first = text.split("\n", 1)[0].strip()
        try:
            json.loads(first)
            return "jsonl", encoding
        except ValueError:
            raise Rejected("JSON must be a list of records ([...]) or one record per line.") from None
    if text.lstrip().startswith("<"):
        raise Rejected("XML and HTML are not supported yet. Export the data as CSV or JSON.")
    if not re.search(r"[,;\t|]", text.split("\n", 1)[0]):
        raise Rejected("No columns found: the first line has no comma, semicolon, tab or | between values.")
    return "csv", encoding


def sniff_lens(head: bytes, path: Path) -> tuple[str, str]:
    """Log Lens accepts everything sniff() does, plus raw text logs (web server, syslog, CEF, Zeek, key=value, plain
    lines) and JSON documents that wrap their records in an object (for example {"Records": [...]})."""
    from app.lens.parse import detect_text, plain_log  # local import: lens builds on this module

    _refuse_binary(head, lens=True)
    if head.startswith(b"PAR1"):
        _parquet(path)
        return "parquet", "binary"
    encoding = _encoding(head)
    text = _text(head, encoding)
    if text[0] == "[":
        return "json", encoding
    if text[0] == "{":
        first = text.split("\n", 1)[0].strip()
        try:
            json.loads(first)
            return "jsonl", encoding
        except ValueError:
            return "json", encoding  # one pretty-printed document; checked when it is read
    if text.startswith("<") and not re.match(r"<\d{1,3}>", text):
        raise Rejected("XML and HTML are not supported yet. Export the data as CSV, JSON or plain text.")
    lines = [line for line in text.splitlines()[:200] if line.strip()]
    kind = detect_text(lines)
    if kind != "lines":
        return kind, encoding
    if plain_log(lines):
        return "lines", encoding
    if re.search(r"[,;\t|]", lines[0]) and len(lines) > 1:
        return "csv", encoding
    return "lines", encoding


def transcode(path: Path, encoding: str) -> None:
    """Rewrites the file as UTF-8, streaming, so the readers only ever see UTF-8."""
    tmp = path.with_suffix(".utf8")
    with path.open("r", encoding=encoding, errors="replace", newline="") as src, tmp.open("w", encoding="utf-8", newline="") as dst:
        while chunk := src.read(CHUNK):
            dst.write(chunk)
    tmp.replace(path)


def stored_path(organisation_id: uuid.UUID, stored_name: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}\.bin", stored_name):
        raise Rejected("Invalid stored file name.")
    return org_dir(organisation_id) / stored_name


def remove(organisation_id: uuid.UUID, stored_name: str) -> None:
    try:
        stored_path(organisation_id, stored_name).unlink(missing_ok=True)
    except Rejected:
        pass
