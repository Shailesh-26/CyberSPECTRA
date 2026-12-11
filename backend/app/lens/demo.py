"""Log Lens files for the demo workspace, built from the demo dataset pack (demo/datasets/2-log-lens)."""

from __future__ import annotations

import hashlib
import secrets
import shutil
import uuid
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.scoping import scope_to
from app.ingest import files
from app.lens import build
from app.models.soc import LensDataset

PACK = Path(__file__).resolve().parents[3] / "demo" / "datasets" / "2-log-lens"
DEMO_FILES = ("web_access.log", "linux_auth_syslog.log", "windows_security_events.jsonl", "zeek_conn.log")


def seed_lens(db: Session, organisation_id: uuid.UUID, user_id: uuid.UUID | None) -> int:
    """Replaces the organisation's Log Lens files with the demo ones. Returns how many were built (0 without the pack).
    Row-level security is scoped to this organisation; the caller resets the scope afterwards."""
    scope_to(db, [organisation_id])
    for old in db.scalars(select(LensDataset).where(LensDataset.organisation_id == organisation_id)):
        files.remove(organisation_id, old.stored_name)
        if old.table_name:
            (files.org_dir(organisation_id) / old.table_name).unlink(missing_ok=True)
        db.delete(old)
    db.flush()
    if not PACK.is_dir():
        return 0
    built = 0
    for name in DEMO_FILES:
        source = PACK / name
        if not source.is_file():
            continue
        stored = f"{secrets.token_hex(16)}.bin"
        target = files.org_dir(organisation_id) / stored
        shutil.copyfile(source, target)
        data = target.read_bytes()
        fmt, encoding = files.sniff_lens(data[: files.SNIFF_BYTES], target)
        table, profile = build.build(target, fmt, get_settings().upload_max_rows)
        db.add(LensDataset(id=uuid.uuid4(), organisation_id=organisation_id, created_by=user_id, name=name, original_name=name,
                           stored_name=stored, table_name=table, size_bytes=len(data), sha256=hashlib.sha256(data).hexdigest(),
                           source_format=fmt, encoding=encoding, status="ready", row_count=profile["rows"], profile=profile))
        built += 1
    db.flush()  # written now, while row-level security is scoped to this organisation
    return built
