"""Row-level security scoping.

The API decides which organisations the current user may see (app/services/access.py) and stores that list
on the database session. Before every transaction the list is written to the PostgreSQL setting `cs.org_ids`
with set_config(..., is_local => true), so it lasts only for that transaction and never leaks to the next
request that reuses the pooled connection. The RLS policies on the SOC tables (migration 0003) only return
rows whose organisation_id is in that list. No list means no rows.
"""

import uuid
from collections.abc import Iterable

from sqlalchemy import event, text
from sqlalchemy.orm import Session

_KEY = "cs_org_ids"
_SET = text("SELECT set_config('cs.org_ids', :ids, true)")


def _value(ids: Iterable[uuid.UUID]) -> str:
    return ",".join(sorted(str(i) for i in ids))


@event.listens_for(Session, "after_begin")
def _apply_scope(session: Session, transaction, connection) -> None:  # noqa: ANN001
    if _KEY in session.info:
        connection.execute(_SET, {"ids": session.info[_KEY]})


def scope_to(session: Session, org_ids: Iterable[uuid.UUID]) -> None:
    """Limit every SOC-table query on this session to these organisations."""
    value = _value(org_ids)
    session.info[_KEY] = value
    if session.in_transaction():
        session.execute(_SET, {"ids": value})
