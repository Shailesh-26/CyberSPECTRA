"""Universal upload: send a file, see what was detected and how good the data is, map its columns onto the standard
SOC schema, preview, import. Only an entity's admin or data steward can upload; supervisors read the results.
"""

import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, File, Header, HTTPException, Request, UploadFile, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from app.api.deps import DB, CurrentUser
from app.api.schemas import StrictModel
from app.core.config import get_settings
from app.core.rate_limit import client_ip, enforce
from app.detect.engine import run_detection
from app.ingest import engine, files
from app.ingest.importer import run_import
from app.ingest.mapping import check_mapping, convert_row, guess_kind, suggest
from app.ingest.schema import KIND_LABEL, KINDS, SCHEMAS
from app.models.enums import OrgKind, Role
from app.models.soc import Dataset, Upload
from app.services import audit
from app.services.access import require_org

router = APIRouter(tags=["uploads"])

Kind = Literal["alerts", "cases", "case_events", "asset_inventory", "log_source_health"]
UPLOADERS = {Role.ENTITY_ADMIN, Role.DATA_STEWARD}
STALE_AFTER = timedelta(minutes=15)


class FieldInfo(BaseModel):
    name: str
    label: str
    kind: str
    required: bool
    help: str


class KindInfo(BaseModel):
    kind: str
    label: str
    fields: list[FieldInfo]


class UploadOut(BaseModel):
    id: uuid.UUID
    original_name: str
    size_bytes: int
    detected_format: str
    encoding: str | None
    export_kind: str | None
    provenance: str | None
    status: str
    row_count: int
    progress: int
    profile: dict
    mapping: dict
    result: dict
    error: str | None
    created_at: datetime
    imported_at: datetime | None
    duplicate_of: uuid.UUID | None = None


class MappingIn(StrictModel):
    export_kind: Kind
    mapping: dict[str, Annotated[str, Field(max_length=200)]] = Field(max_length=20)


class ImportIn(MappingIn):
    provenance: Literal["real_security", "real_workflow", "synthetic"]


class PreviewOut(BaseModel):
    rows: list[dict]
    checked: int
    invalid_rows: int
    field_problems: dict[str, dict]
    problems: list[str]


def _out(upload: Upload, duplicate_of: uuid.UUID | None = None) -> UploadOut:
    return UploadOut.model_validate({**{c: getattr(upload, c) for c in UploadOut.model_fields if hasattr(upload, c)},
                                     "duplicate_of": duplicate_of})


def _uploader(db, user, organisation_id: uuid.UUID):
    access = require_org(db, user, organisation_id)
    if access.organisation.kind != OrgKind.ENTITY:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    if access.relation != "member" or access.role not in UPLOADERS:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the entity admin or data steward can upload.")
    return access


def _get(db, organisation_id: uuid.UUID, upload_id: uuid.UUID, *, lock: bool = False) -> Upload:
    query = select(Upload).where(Upload.id == upload_id, Upload.organisation_id == organisation_id)
    upload = db.scalar(query.with_for_update() if lock else query)
    if upload is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    # An import interrupted by a server restart would otherwise stay 'importing' for ever.
    if upload.status == "importing" and datetime.now(UTC) - upload.updated_at > STALE_AFTER:
        upload.status, upload.error, upload.progress = "failed", "The import was interrupted. Nothing was saved; start it again.", 0
        db.commit()
    return upload


@router.get("/upload-schema", response_model=list[KindInfo], summary="The standard SOC schema uploads are mapped onto")
def upload_schema(_: CurrentUser) -> list[KindInfo]:
    return [KindInfo(kind=k, label=KIND_LABEL[k], fields=[FieldInfo(name=f.name, label=f.label, kind=f.kind,
                                                                    required=f.required, help=f.help) for f in SCHEMAS[k].fields])
            for k in KINDS]


@router.get("/organisations/{organisation_id}/uploads", response_model=list[UploadOut], summary="Uploads, newest first")
def list_uploads(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> list[UploadOut]:
    require_org(db, user, organisation_id)
    rows = db.scalars(select(Upload).where(Upload.organisation_id == organisation_id).order_by(Upload.created_at.desc()).limit(50))
    out = []
    for upload in rows:
        out.append(_out(_get(db, organisation_id, upload.id)))
    return out


@router.post("/organisations/{organisation_id}/uploads", response_model=UploadOut, status_code=status.HTTP_201_CREATED,
             summary="Upload a file: it is stored, recognised and profiled")
async def create_upload(
    organisation_id: uuid.UUID,
    request: Request,
    user: CurrentUser,
    db: DB,
    file: Annotated[UploadFile, File()],
    idempotency_key: Annotated[str | None, Header(max_length=80)] = None,
) -> UploadOut:
    _uploader(db, user, organisation_id)
    if idempotency_key is not None and not re.fullmatch(r"[A-Za-z0-9_\-]{8,80}", idempotency_key):
        raise HTTPException(status_code=422, detail="Idempotency-Key must be 8 to 80 letters, digits, - or _.")
    if idempotency_key:
        # The same request sent twice (a double click, a retried network call) returns the first upload.
        existing = db.scalar(select(Upload).where(Upload.organisation_id == organisation_id,
                                                  Upload.idempotency_key == idempotency_key))
        if existing:
            return _out(existing)
    enforce(f"upload:{organisation_id}", limit=30, window_seconds=3600, message="30 uploads an hour is the limit. Try again later.")

    try:
        saved = await files.save(file, organisation_id)
    except files.Rejected as exc:
        code = status.HTTP_413_CONTENT_TOO_LARGE if "larger than" in str(exc) else status.HTTP_422_UNPROCESSABLE_CONTENT
        raise HTTPException(status_code=code, detail=str(exc)) from None
    upload, duplicate = await register(db, user, organisation_id, saved, file.filename, idempotency_key, client_ip(request))
    return _out(upload, duplicate)


async def register(db, user, organisation_id: uuid.UUID, saved: files.Saved, filename: str | None,  # noqa: ANN001
                   idempotency_key: str | None, ip: str | None) -> tuple[Upload, uuid.UUID | None]:
    """Profiles a saved file and records it as an upload ready for mapping. Also used by Log Lens to send a file on."""
    try:
        profile = await run_in_threadpool(engine.profile, saved.path, saved.fmt, get_settings().upload_max_rows)
    except files.Rejected as exc:
        saved.path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=str(exc)) from None

    kinds = guess_kind(profile["columns"])
    profile["kinds"] = kinds
    profile["suggestions"] = {k: suggest(k, profile["columns"]) for k in KINDS}
    if saved.converted:
        profile["issues"].insert(0, {"level": "info", "column": None,
                                     "message": f"The file was in {saved.encoding.upper()} and was converted to UTF-8."})
    best = kinds[0]["kind"] if kinds[0]["score"] >= 0.5 else None
    upload = Upload(
        id=uuid.uuid4(), organisation_id=organisation_id, uploaded_by=user.id, original_name=files.clean_name(filename),
        stored_name=saved.stored_name, size_bytes=saved.size, sha256=saved.sha256, idempotency_key=idempotency_key,
        detected_format=saved.fmt, encoding=saved.encoding, export_kind=best, status="profiled", row_count=profile["rows"],
        profile=profile, mapping={f: s["column"] for f, s in profile["suggestions"].get(best, {}).items()} if best else {},
    )
    duplicate = db.scalar(select(Upload.id).where(Upload.organisation_id == organisation_id, Upload.sha256 == saved.sha256,
                                                  Upload.status == "imported").limit(1))
    db.add(upload)
    audit.record(db, "records.upload_received", actor_user_id=user.id, organisation_id=organisation_id,
                 ip=ip, detail={"upload_id": str(upload.id), "format": saved.fmt, "rows": profile["rows"],
                                "bytes": saved.size})
    db.commit()
    return upload, duplicate


@router.get("/organisations/{organisation_id}/uploads/{upload_id}", response_model=UploadOut, summary="One upload")
def get_upload(organisation_id: uuid.UUID, upload_id: uuid.UUID, user: CurrentUser, db: DB) -> UploadOut:
    require_org(db, user, organisation_id)
    return _out(_get(db, organisation_id, upload_id))


@router.post("/organisations/{organisation_id}/uploads/{upload_id}/preview", response_model=PreviewOut,
             summary="Convert the first rows with a mapping and count problems")
def preview(organisation_id: uuid.UUID, upload_id: uuid.UUID, body: MappingIn, user: CurrentUser, db: DB) -> PreviewOut:
    _uploader(db, user, organisation_id)
    upload = _get(db, organisation_id, upload_id)
    columns = [c["name"] for c in upload.profile.get("columns", [])]
    problems = check_mapping(body.export_kind, body.mapping, columns)
    if any("not in the file" in p or "not a field" in p for p in problems):
        raise HTTPException(status_code=422, detail=problems[0])
    used = list(dict.fromkeys(body.mapping.values()))
    rows, field_problems, invalid, checked = [], {}, 0, 0
    path = files.stored_path(organisation_id, upload.stored_name)
    schema = SCHEMAS[body.export_kind]
    try:
        for batch in engine.text_rows(path, upload.detected_format, used, limit=5000):
            for raw in batch:
                checked += 1
                values, row_problems = convert_row(body.export_kind, body.mapping, used, raw)
                if any(schema.get(f).required for f, _ in row_problems):
                    invalid += 1
                for f, message in row_problems:
                    entry = field_problems.setdefault(f, {"count": 0, "examples": []})
                    entry["count"] += 1
                    if len(entry["examples"]) < 3 and message not in entry["examples"]:
                        entry["examples"].append(message)
                if len(rows) < 20:
                    rows.append({"row": checked + 1, "values": {k: (v.isoformat() if hasattr(v, "isoformat") else v)
                                                                for k, v in values.items()},
                                 "problems": [{"field": f, "message": m} for f, m in row_problems]})
    except files.Rejected as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    return PreviewOut(rows=rows, checked=checked, invalid_rows=invalid, field_problems=field_problems, problems=problems)


@router.post("/organisations/{organisation_id}/uploads/{upload_id}/import", response_model=UploadOut,
             status_code=status.HTTP_202_ACCEPTED, summary="Start importing with this mapping (runs in the background)")
def start_import(organisation_id: uuid.UUID, upload_id: uuid.UUID, body: ImportIn, request: Request, user: CurrentUser,
                 db: DB, background: BackgroundTasks) -> UploadOut:
    _uploader(db, user, organisation_id)
    upload = _get(db, organisation_id, upload_id, lock=True)  # row lock: two clicks cannot start two imports
    if upload.status not in ("profiled", "failed"):
        raise HTTPException(status_code=409, detail="This upload is already imported or importing.")
    columns = [c["name"] for c in upload.profile.get("columns", [])]
    problems = check_mapping(body.export_kind, body.mapping, columns)
    if problems:
        raise HTTPException(status_code=422, detail=problems[0])
    upload.export_kind, upload.mapping, upload.provenance = body.export_kind, body.mapping, body.provenance
    upload.status, upload.progress, upload.error, upload.result = "importing", 0, None, {}
    upload.updated_at = datetime.now(UTC)
    db.commit()
    background.add_task(run_import, upload.id, organisation_id, user.id, client_ip(request))
    return _out(upload)


@router.delete("/organisations/{organisation_id}/uploads/{upload_id}", status_code=status.HTTP_204_NO_CONTENT,
               summary="Remove an upload and every record it imported")
def remove_upload(organisation_id: uuid.UUID, upload_id: uuid.UUID, request: Request, user: CurrentUser, db: DB,
                  background: BackgroundTasks) -> None:
    _uploader(db, user, organisation_id)
    upload = _get(db, organisation_id, upload_id, lock=True)
    if upload.status == "importing":
        raise HTTPException(status_code=409, detail="Wait for the import to finish first.")
    if upload.dataset_id:
        db.execute(delete(Dataset).where(Dataset.id == upload.dataset_id, Dataset.organisation_id == organisation_id))
    files.remove(organisation_id, upload.stored_name)
    db.delete(upload)
    audit.record(db, "records.upload_removed", actor_user_id=user.id, organisation_id=organisation_id,
                 ip=client_ip(request), detail={"upload_id": str(upload_id), "name": upload.original_name})
    db.commit()
    if upload.dataset_id:
        background.add_task(run_detection, organisation_id, "removal", user.id)
