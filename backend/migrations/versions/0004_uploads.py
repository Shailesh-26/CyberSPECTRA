"""Uploads: one row per uploaded export, with detection results, mapping and import outcome. RLS protected.

Revision ID: 0004
Revises: 0003
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    # Uploaded data does not say an analyst's tier or shift; unknown stays unknown instead of being made up.
    op.alter_column("analysts", "tier", nullable=True)
    op.alter_column("analysts", "shift", nullable=True)
    op.add_column("alerts", sa.Column("case_ref", sa.String(40)))
    op.create_index("ix_alerts_case_ref", "alerts", ["organisation_id", "case_ref"])
    op.create_table(
        "uploads",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("organisation_id", UUID, sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("uploaded_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("original_name", sa.String(200), nullable=False),
        sa.Column("stored_name", sa.String(80), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False, index=True),
        sa.Column("idempotency_key", sa.String(80)),
        sa.Column("detected_format", sa.String(20), nullable=False),
        sa.Column("encoding", sa.String(20)),
        sa.Column("export_kind", sa.String(30)),
        sa.Column("provenance", sa.String(20)),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("row_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("profile", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("mapping", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("result", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("progress", sa.SmallInteger(), nullable=False, server_default="0"),
        sa.Column("dataset_id", UUID, sa.ForeignKey("datasets.id", ondelete="SET NULL")),
        sa.Column("error", sa.Text()),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
        sa.Column("imported_at", TS),
        sa.UniqueConstraint("organisation_id", "idempotency_key", name="uq_upload_idempotency"),
        sa.CheckConstraint("status IN ('profiled','importing','imported','failed','removed')", name="ck_upload_status"),
        sa.CheckConstraint("progress BETWEEN 0 AND 100", name="ck_upload_progress"),
        sa.CheckConstraint("size_bytes >= 0 AND row_count >= 0", name="ck_upload_sizes"),
        sa.CheckConstraint(
            "provenance IS NULL OR provenance IN ('real_security','real_workflow','synthetic')", name="ck_upload_provenance"
        ),
    )
    op.execute("ALTER TABLE uploads ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE uploads FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY org_isolation ON uploads "
        "USING (organisation_id = ANY (cs_visible_org_ids())) "
        "WITH CHECK (organisation_id = ANY (cs_visible_org_ids()))"
    )


def downgrade() -> None:
    op.drop_table("uploads")
    op.drop_index("ix_alerts_case_ref", table_name="alerts")
    op.drop_column("alerts", "case_ref")
    # Row-level security would hide every row from this UPDATE; lift it for the owner only while filling the gaps.
    op.execute("ALTER TABLE analysts NO FORCE ROW LEVEL SECURITY")
    op.execute("UPDATE analysts SET tier = 1 WHERE tier IS NULL")
    op.execute("UPDATE analysts SET shift = 'day' WHERE shift IS NULL")
    op.execute("ALTER TABLE analysts FORCE ROW LEVEL SECURITY")
    op.alter_column("analysts", "shift", nullable=False)
    op.alter_column("analysts", "tier", nullable=False)
