"""Organisation details. Members see their own organisation; everyone else gets 404 (no IDOR)."""

import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import select

from app.api.deps import DB, CurrentUser
from app.api.schemas import OrganisationOut
from app.models.accounts import Membership, Organisation

router = APIRouter(prefix="/organisations", tags=["organisations"])


@router.get("/{organisation_id}", response_model=OrganisationOut, summary="One organisation you belong to")
def get_organisation(organisation_id: uuid.UUID, user: CurrentUser, db: DB) -> OrganisationOut:
    query = select(Organisation).where(Organisation.id == organisation_id, Organisation.deleted_at.is_(None))
    if not user.is_platform_admin:
        query = query.join(Membership).where(Membership.user_id == user.id)
    organisation = db.scalar(query)
    if organisation is None:
        # The same answer whether it does not exist or is not yours, so IDs cannot be probed.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")
    return OrganisationOut.model_validate(organisation, from_attributes=True)
