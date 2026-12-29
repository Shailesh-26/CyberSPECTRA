"""Log Lens: upload any log file and explore it through dashboards built for that file.

Log Lens is private to the entity that uploads (supervisors do not see it) and works without a supervisor link.
Everyone in the entity can explore; the entity admin and data steward can add, remove, or send a file on to
Submissions. Nothing explored here counts as an official record until it is imported through Submissions.
"""

import logging
import secrets
import shutil
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, File, HTTPException, Query, Request, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import func, select, update

from app.api.deps import DB, CurrentUser
from app.api.routes.uploads import register
from app.api.schemas import StrictModel
from app.core.config import get_settings
from app.core.rate_limit import client_ip, enforce
from app.db.scoping import scope_to
from app.db.session import SessionLocal
from app.ingest import files
from app.lens import build, query
from app.lens.parse import LABEL
from app.models.enums import OrgKind, Role
from app.models.soc import LensDataset
from app.services import audit
from app.services.access import require_org

router = APIRouter(tags=["log lens"])
log = logging.getLogger("cyberspectra.lens")

EDITORS = {Role.ENTITY_ADMIN, Role.DATA_STEWARD}
MAX_DATASETS = 25
STALE_AFTER = timedelta(minutes=15)
COLUMN_KEY = r"^c\d{1,3}$"


class LensSummary(BaseModel):
    id: uuid.UUID
    name: str
    source_format: str
    format_label: str
    status: str
    row_count: int
    size_bytes: int
    error: str | None
    time_range: list[str | None] | None = None
    created_at: datetime
    can_send: bool


class LensOut(LensSummary):
    profile: dict


class ValueFilter(StrictModel):
    col: str = Field(pattern=COLUMN_KEY)
    values: list[Annotated[str, Field(max_length=500)] | None] = Field(min_length=1, max_length=50)
    exclude: bool = False


class RangeFilter(StrictModel):
    col: str = Field(pattern=COLUMN_KEY)
    min: float
    max: float


class FilterIn(StrictModel):
    time: list[datetime] | None = Field(default=None, min_length=2, max_length=2)
    values: list[ValueFilter] = Field(default_factory=list, max_length=20)
    ranges: list[RangeFilter] = Field(default_factory=list, max_length=10)
    q: str = Field(default="", max_length=200)


class SentOut(BaseModel):
    upload_id: uuid.UUID


def _summary(d: LensDataset) -> dict:
    return {"id": d.id, "name": d.name, "source_format": d.source_format, "format_label": LABEL.get(d.source_format, d.source_format),
            "status": d.status, "row_count": d.row_count, "size_bytes": d.size_bytes, "error": d.error,
            "time_range": (d.profile or {}).get("time_range"), "created_at": d.created_at,
            "can_send": d.source_format in ("csv", "json", "jsonl", "parquet")}


def _access(db, user, organisation_id: uuid.UUID, *, edit: bool = False):  # noqa: ANN001
    access = require_org(db, user, organisation_id)
    # Log Lens is the entity's own workspace: a linked supervisor gets the same 404 as a stranger.
    if access.organisation.kind != OrgKind.ENTITY or access.relation != "member":
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if edit and access.role not in EDITORS:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the entity admin or data steward can do this.")
    return access


def _get(db, organisation_id: uuid.UUID, lens_id: uuid.UUID, *, lock: bool = False) -> LensDataset:  # noqa: ANN001
    q = select(LensDataset).where(LensDataset.id == lens_id, LensDataset.organisation_id == organisation_id)
    d = db.scalar(q.with_for_update() if lock else q)
    if d is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if d.status == "processing" and datetime.now(UTC) - d.updated_at > STALE_AFTER:
        d.status, d.error = "failed", "Reading the file was interrupted. Remove it and upload it again."
        db.commit()
    return d


def _ready(d: LensDataset):  # noqa: ANN202
    if d.status != "ready" or not d.table_name:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This file is not ready yet.")
    return files.org_dir(d.organisation_id) / _parquet_name(d.table_name)


def _parquet_name(name: str) -> str:
    if len(name) != 40 or not name.endswith(".parquet") or any(ch not in "0123456789abcdef" for ch in name[:32]):
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Stored file name is invalid.")
    return name


def _filters(raw: str | None, profile: dict) -> query.Filters:
    if not raw:
        return query.Filters()
    try:
        body = FilterIn.model_validate_json(raw)
    except ValidationError:
        raise HTTPException(status_code=422, detail="The filters could not be read.") from None
    keys = {c["key"] for c in profile.get("columns", [])}
    if any(v.col not in keys for v in body.values) or any(r.col not in keys for r in body.ranges):
        raise HTTPException(status_code=422, detail="A filter refers to a column this file does not have.")
    time = None
    if body.time:
        a, b = (t.astimezone(UTC).replace(tzinfo=None) if t.tzinfo else t for t in body.time)
        if b <= a:
            raise HTTPException(status_code=422, detail="The end of the time range must be after its start.")
        time = (a, b)
    return query.Filters(time=time, values=[(v.col, v.values, v.exclude) for v in body.values],
                         ranges=[(r.col, min(r.min, r.max), max(r.min, r.max)) for r in body.ranges], text=body.q.strip())


@router.get("/organisations/{organisation_id}/lens", response_model=list[LensSummary], summary="Files in Log Lens, newest first")
def list_lens(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> list[dict]:
    _access(db, user, organisation_id)
    rows = db.scalars(select(LensDataset).where(LensDataset.organisation_id == organisation_id)
                      .order_by(LensDataset.created_at.desc()).limit(MAX_DATASETS))
    return [_summary(_get(db, organisation_id, d.id)) for d in rows]


@router.post("/organisations/{organisation_id}/lens", response_model=LensSummary, status_code=status.HTTP_202_ACCEPTED,
             summary="Add a log file; it is read and profiled in the background")
async def create_lens(organisation_id: uuid.UUID, request: Request, user: CurrentUser, db: DB, background: BackgroundTasks,
                      file: Annotated[UploadFile, File()]) -> dict:
    _access(db, user, organisation_id, edit=True)
    count = db.scalar(select(func.count()).select_from(LensDataset).where(LensDataset.organisation_id == organisation_id))
    if count >= MAX_DATASETS:
        raise HTTPException(status_code=409, detail=f"Log Lens holds {MAX_DATASETS} files at most. Remove one first.")
    enforce(f"lens:{organisation_id}", limit=30, window_seconds=3600, message="30 files an hour is the limit. Try again later.")
    try:
        saved = await files.save(file, organisation_id, lens=True)
    except files.Rejected as exc:
        code = status.HTTP_413_CONTENT_TOO_LARGE if "larger than" in str(exc) else status.HTTP_422_UNPROCESSABLE_CONTENT
        raise HTTPException(status_code=code, detail=str(exc)) from None
    name = files.clean_name(file.filename)
    d = LensDataset(id=uuid.uuid4(), organisation_id=organisation_id, created_by=user.id, name=name, original_name=name,
                    stored_name=saved.stored_name, size_bytes=saved.size, sha256=saved.sha256, source_format=saved.fmt,
                    encoding=saved.encoding, status="processing", profile={})
    db.add(d)
    audit.record(db, "lens.file_added", actor_user_id=user.id, organisation_id=organisation_id, ip=client_ip(request),
                 detail={"lens_id": str(d.id), "format": saved.fmt, "bytes": saved.size})
    db.commit()
    background.add_task(run_build, d.id, organisation_id, saved.converted, saved.encoding)
    return _summary(d)


def run_build(lens_id: uuid.UUID, organisation_id: uuid.UUID, converted: bool = False, encoding: str = "utf-8") -> None:
    """Background task: reads the file, writes the typed Parquet copy and stores the profile."""
    db = SessionLocal()
    scope_to(db, [organisation_id])
    try:
        d = db.get(LensDataset, lens_id)
        if d is None or d.status != "processing":
            return
        path = files.stored_path(organisation_id, d.stored_name)
        values: dict
        try:
            table, profile = build.build(path, d.source_format, get_settings().upload_max_rows)
            if converted:
                profile["issues"].insert(0, {"level": "info", "message": f"The file was in {encoding.upper()} and was converted to UTF-8."})
            values = {"status": "ready", "table_name": table, "profile": profile, "row_count": profile["rows"], "error": None}
        except files.Rejected as exc:
            values = {"status": "failed", "error": str(exc)}
        except Exception:  # noqa: BLE001 - any failure must end as a visible 'failed' state
            log.exception("Log Lens build failed for %s", lens_id)
            values = {"status": "failed", "error": "The file could not be read because of an unexpected error."}
        db.execute(update(LensDataset).where(LensDataset.id == lens_id).values(**values, updated_at=datetime.now(UTC)))
        db.commit()
    finally:
        db.close()


@router.get("/organisations/{organisation_id}/lens/{lens_id}", response_model=LensOut, summary="One file with its profile")
def get_lens(organisation_id: uuid.UUID, lens_id: uuid.UUID, user: CurrentUser, db: DB) -> dict:
    _access(db, user, organisation_id)
    d = _get(db, organisation_id, lens_id)
    return {**_summary(d), "profile": d.profile or {}}


TZ = Annotated[int, Query(ge=-720, le=840, description="Viewer's offset from UTC in minutes (330 for India)")]


@router.get("/organisations/{organisation_id}/lens/{lens_id}/view", summary="Dashboard numbers for the current filters")
async def view_lens(organisation_id: uuid.UUID, lens_id: uuid.UUID, user: CurrentUser, db: DB,
                    f: Annotated[str | None, Query(max_length=8000)] = None, tz: TZ = 0) -> dict:
    _access(db, user, organisation_id)
    enforce(f"lens-view:{user.id}", limit=300, window_seconds=60, message="Too many requests. Slow down a little.")
    d = _get(db, organisation_id, lens_id)
    path = _ready(d)
    filters = _filters(f, d.profile)
    try:
        return await run_in_threadpool(query.dashboard, path, d.profile, filters, tz)
    except query.BadFilter as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@router.get("/organisations/{organisation_id}/lens/{lens_id}/rows", summary="Matching rows, newest first")
async def lens_rows(organisation_id: uuid.UUID, lens_id: uuid.UUID, user: CurrentUser, db: DB,
                    f: Annotated[str | None, Query(max_length=8000)] = None,
                    offset: Annotated[int, Query(ge=0, le=500_000)] = 0,
                    limit: Annotated[int, Query(ge=1, le=200)] = 100, tz: TZ = 0) -> dict:
    _access(db, user, organisation_id)
    enforce(f"lens-view:{user.id}", limit=300, window_seconds=60, message="Too many requests. Slow down a little.")
    d = _get(db, organisation_id, lens_id)
    path = _ready(d)
    filters = _filters(f, d.profile)
    try:
        return await run_in_threadpool(query.rows, path, d.profile, filters, offset, limit, tz)
    except query.BadFilter as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


@router.post("/organisations/{organisation_id}/lens/{lens_id}/send", response_model=SentOut, status_code=status.HTTP_201_CREATED,
             summary="Send this file on to Submissions, to be mapped and imported as SOC records")
async def send_lens(organisation_id: uuid.UUID, lens_id: uuid.UUID, request: Request, user: CurrentUser, db: DB) -> SentOut:
    _access(db, user, organisation_id, edit=True)
    d = _get(db, organisation_id, lens_id)
    if d.source_format not in ("csv", "json", "jsonl", "parquet"):
        raise HTTPException(status_code=422, detail="Only CSV, JSON, JSON lines and Parquet files can be imported as records. "
                                                    "Raw logs stay in Log Lens.")
    enforce(f"upload:{organisation_id}", limit=30, window_seconds=3600, message="30 uploads an hour is the limit. Try again later.")
    source = files.stored_path(organisation_id, d.stored_name)
    target_name = f"{secrets.token_hex(16)}.bin"
    target = files.org_dir(organisation_id) / target_name
    await run_in_threadpool(shutil.copyfile, source, target)
    with target.open("rb") as fh:
        head = fh.read(files.SNIFF_BYTES)
    try:
        fmt, _ = files.sniff(head, target)  # Submissions is stricter than Log Lens (no wrapped JSON documents)
    except files.Rejected as exc:
        target.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(exc)) from None
    saved = files.Saved(target, target_name, d.size_bytes, d.sha256, fmt, "binary" if fmt == "parquet" else "utf-8", False)
    upload, _ = await register(db, user, organisation_id, saved, d.original_name, None, client_ip(request))
    return SentOut(upload_id=upload.id)


@router.delete("/organisations/{organisation_id}/lens/{lens_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Remove a file from Log Lens")
def remove_lens(organisation_id: uuid.UUID, lens_id: uuid.UUID, request: Request, user: CurrentUser, db: DB) -> None:
    _access(db, user, organisation_id, edit=True)
    d = _get(db, organisation_id, lens_id, lock=True)
    if d.status == "processing":
        raise HTTPException(status_code=409, detail="Wait until the file has been read.")
    files.remove(organisation_id, d.stored_name)
    if d.table_name:
        (files.org_dir(organisation_id) / _parquet_name(d.table_name)).unlink(missing_ok=True)
    db.delete(d)
    audit.record(db, "lens.file_removed", actor_user_id=user.id, organisation_id=organisation_id, ip=client_ip(request),
                 detail={"lens_id": str(lens_id), "name": d.name})
    db.commit()
