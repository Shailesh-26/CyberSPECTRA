"""Log Lens datasets: files explored with automatic dashboards. RLS protected like every other SOC table.

Revision ID: 0005
Revises: 0004
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "lens_datasets",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("organisation_id", UUID, sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("created_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("original_name", sa.String(200), nullable=False),
        sa.Column("stored_name", sa.String(80), nullable=False),
        sa.Column("table_name", sa.String(80)),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("source_format", sa.String(20), nullable=False),
        sa.Column("encoding", sa.String(20)),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("row_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("profile", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("error", sa.Text()),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("updated_at", TS, nullable=False),
        sa.CheckConstraint("status IN ('processing','ready','failed')", name="ck_lens_status"),
        sa.CheckConstraint("size_bytes >= 0 AND row_count >= 0", name="ck_lens_sizes"),
        sa.CheckConstraint("source_format IN ('csv','json','jsonl','parquet','apache','syslog','cef','zeek','logfmt','lines')",
                           name="ck_lens_format"),
    )
    op.execute("ALTER TABLE lens_datasets ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE lens_datasets FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY org_isolation ON lens_datasets "
        "USING (organisation_id = ANY (cs_visible_org_ids())) "
        "WITH CHECK (organisation_id = ANY (cs_visible_org_ids()))"
    )


def downgrade() -> None:
    op.drop_table("lens_datasets")
