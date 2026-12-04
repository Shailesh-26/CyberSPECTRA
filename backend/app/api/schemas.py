"""Shapes of API requests and responses. Requests are strict: unknown fields are rejected,
so a user can never sneak in fields like "role" or "is_platform_admin" (mass assignment)."""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field

from app.core.text import clean_email, clean_text
from app.models.enums import OrgKind, Role, Sector, SizeBand


def _name(min_len: int, max_len: int):
    def check(value: str) -> str:
        value = clean_text(value)
        if len(value) < min_len:
            raise ValueError("This is too short." if value else "This field is required.")
        if len(value) > max_len:
            raise ValueError(f"Use at most {max_len} characters.")
        return value

    return check


PersonName = Annotated[str, Field(max_length=400), AfterValidator(_name(2, 80))]
OrgName = Annotated[str, Field(max_length=600), AfterValidator(_name(2, 120))]
Email = Annotated[EmailStr, AfterValidator(clean_email)]
Password = Annotated[str, Field(min_length=1, max_length=128)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SignupIn(StrictModel):
    full_name: PersonName
    email: Email
    password: Password
    organisation_name: OrgName
    sector: Sector
    size_band: SizeBand


class LoginIn(StrictModel):
    email: Annotated[str, Field(max_length=254)]
    password: Password


class CreateSupervisorIn(StrictModel):
    organisation_name: OrgName
    lead_full_name: PersonName
    lead_email: Email
    lead_password: Password


class OrganisationOut(BaseModel):
    id: uuid.UUID
    name: str
    kind: OrgKind
    sector: Sector | None
    size_band: SizeBand | None
    created_at: datetime


class MembershipOut(BaseModel):
    organisation: OrganisationOut
    role: Role


class UserOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    is_platform_admin: bool


class MeOut(BaseModel):
    user: UserOut
    memberships: list[MembershipOut]


class SessionOut(BaseModel):
    me: MeOut | None


class CsrfOut(BaseModel):
    csrf_token: str


class OrganisationPage(BaseModel):
    items: list[OrganisationOut]
    total: int
    limit: int
    offset: int


class AuditEventOut(BaseModel):
    id: int
    occurred_at: datetime
    action: str
    actor_user_id: uuid.UUID | None
    organisation_id: uuid.UUID | None
    ip: str | None
    detail: dict


class AuditVerifyOut(BaseModel):
    ok: bool
    checked: int
    first_broken_id: int | None
