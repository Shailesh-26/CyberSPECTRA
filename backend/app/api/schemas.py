"""Shapes of API requests and responses. Requests are strict: unknown fields are rejected,
so a user can never sneak in fields like "role" or "is_platform_admin" (mass assignment)."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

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
    is_demo: bool = False


class MembershipOut(BaseModel):
    organisation: OrganisationOut
    role: Role


class UserOut(BaseModel):
    id: uuid.UUID
    email: str
    full_name: str
    is_platform_admin: bool
    mfa_enabled: bool
    # Supervisors and platform admins must use MFA.
    mfa_required: bool
    # True when MFA is required but not set up yet: only the MFA setup screens are allowed.
    mfa_setup_required: bool
    # Demo accounts can look at everything in the demo workspace but change nothing.
    is_demo: bool = False


class MeOut(BaseModel):
    user: UserOut
    memberships: list[MembershipOut]


class LoginOut(BaseModel):
    status: Literal["ok", "mfa_required"]
    me: MeOut | None = None


class MfaVerifyIn(StrictModel):
    code: Annotated[str | None, Field(max_length=20)] = None
    recovery_code: Annotated[str | None, Field(max_length=40)] = None


class MfaSetupOut(BaseModel):
    secret: str
    otpauth_uri: str


class MfaCodeIn(StrictModel):
    code: Annotated[str, Field(min_length=1, max_length=20)]


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]


class PasswordConfirmIn(StrictModel):
    password: Password


class MfaDisableIn(StrictModel):
    password: Password
    code: Annotated[str, Field(min_length=1, max_length=20)]


class ForgotPasswordIn(StrictModel):
    email: Annotated[str, Field(max_length=254)]


class ResetPasswordIn(StrictModel):
    token: Annotated[str, Field(min_length=20, max_length=100)]
    password: Password


class ChangePasswordIn(StrictModel):
    current_password: Password
    new_password: Password


class MessageOut(BaseModel):
    detail: str


class SessionInfo(BaseModel):
    id: uuid.UUID
    created_at: datetime
    last_seen_at: datetime
    expires_at: datetime
    ip: str | None
    user_agent: str | None
    current: bool


class TeamInviteIn(StrictModel):
    email: Email
    role: Role


class TeamInviteOut(BaseModel):
    id: uuid.UUID
    email: str
    role: Role
    link: str
    expires_at: datetime


class LinkCodeOut(BaseModel):
    id: uuid.UUID
    code: str
    expires_at: datetime


class InvitationOut(BaseModel):
    id: uuid.UUID
    kind: Literal["team", "entity_link"]
    email: str | None
    role: Role | None
    created_at: datetime
    expires_at: datetime


class MemberOut(BaseModel):
    user_id: uuid.UUID
    full_name: str
    email: str
    role: Role
    joined_at: datetime
    mfa_enabled: bool


class LinkIn(StrictModel):
    code: Annotated[str, Field(min_length=4, max_length=40)]


class LinkedOrganisationOut(BaseModel):
    organisation: OrganisationOut
    linked_at: datetime


class InvitePreviewIn(StrictModel):
    token: Annotated[str, Field(min_length=20, max_length=100)]


class InvitePreviewOut(BaseModel):
    organisation_name: str
    organisation_kind: OrgKind
    role: Role
    email: str
    expires_at: datetime
    account_exists: bool


class InviteAcceptIn(StrictModel):
    token: Annotated[str, Field(min_length=20, max_length=100)]
    full_name: PersonName | None = None
    password: Password | None = None


class SessionOut(BaseModel):
    me: MeOut | None
    # The website warns 2 minutes before this and logs out when it passes without activity.
    idle_timeout_minutes: int = 15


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


class DemoLoginIn(StrictModel):
    persona: Literal["supervisor", "entity"]


class DemoStatusOut(BaseModel):
    enabled: bool
    ready: bool
