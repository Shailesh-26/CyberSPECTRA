"""SOC records (datasets, submissions, assets, log sources, coverage registry, analysts, policies, cases,
alerts, case events, seed answer key), row-level security, and demo flags.

Revision ID: 0003
Revises: 0002
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)

RLS_TABLES = (
    "datasets", "submissions", "assets", "log_sources", "coverage_expectations", "log_source_days",
    "analysts", "escalation_policies", "cases", "alerts", "case_events", "seed_scenarios",
)


def _org() -> sa.Column:
    return sa.Column("organisation_id", UUID, sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)


def _ds() -> sa.Column:
    return sa.Column("dataset_id", UUID, sa.ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, index=True)


def upgrade() -> None:
    op.add_column("organisations", sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.add_column("users", sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()))

    op.create_table(
        "datasets",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("provenance", sa.String(20), nullable=False),
        sa.Column("source", sa.String(40), nullable=False),
        sa.Column("seed", sa.BigInteger()),
        sa.Column("profile", sa.String(30)),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("row_counts", postgresql.JSONB(), nullable=False, server_default="{}"),
        sa.Column("created_at", TS, nullable=False),
        sa.Column("created_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.CheckConstraint("provenance IN ('real_security','real_workflow','synthetic')", name="ck_dataset_provenance"),
        sa.CheckConstraint("period_end >= period_start", name="ck_dataset_period"),
    )
    op.create_table(
        "submissions",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("period", sa.Date(), nullable=False),
        sa.Column("export_kind", sa.String(30), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("received_at", TS),
        sa.Column("row_count", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("dataset_id", "period", "export_kind", name="uq_submission_period_kind"),
        sa.CheckConstraint("status IN ('received','missing','failed_parse')", name="ck_submission_status"),
        sa.CheckConstraint("row_count >= 0", name="ck_submission_rows"),
    )
    op.create_table(
        "assets",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("asset_type", sa.String(30), nullable=False),
        sa.Column("criticality", sa.SmallInteger(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False, server_default="active"),
        sa.Column("decommissioned_on", sa.Date()),
        sa.Column("owner_team", sa.String(60)),
        sa.CheckConstraint("criticality BETWEEN 1 AND 4", name="ck_asset_criticality"),
        sa.CheckConstraint("status IN ('active','decommissioned')", name="ck_asset_status"),
    )
    op.create_table(
        "log_sources",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("asset_id", UUID, sa.ForeignKey("assets.id", ondelete="CASCADE"), index=True),
        sa.Column("source_type", sa.String(30), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
    )
    op.create_table(
        "coverage_expectations",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("asset_id", UUID, sa.ForeignKey("assets.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("source_type", sa.String(30), nullable=False),
        sa.Column("expected_frequency", sa.String(20), nullable=False),
        sa.Column("required_by", sa.String(120)),
        sa.UniqueConstraint("asset_id", "source_type", name="uq_coverage_asset_source"),
    )
    op.create_table(
        "log_source_days",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        _org(),
        _ds(),
        sa.Column("log_source_id", UUID, sa.ForeignKey("log_sources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("event_count", sa.Integer(), nullable=False),
        sa.UniqueConstraint("log_source_id", "day", name="uq_log_source_day"),
        sa.CheckConstraint("event_count >= 0", name="ck_log_source_day_count"),
    )
    op.create_table(
        "analysts",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("handle", sa.String(20), nullable=False),
        sa.Column("tier", sa.SmallInteger(), nullable=False),
        sa.Column("shift", sa.String(10), nullable=False),
    )
    op.create_table(
        "escalation_policies",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("min_severity", sa.SmallInteger(), nullable=False),
        sa.Column("min_criticality", sa.SmallInteger(), nullable=False),
        sa.Column("escalate_within_minutes", sa.Integer(), nullable=False),
        sa.Column("triage_within_minutes", sa.Integer(), nullable=False),
        sa.Column("reference", sa.String(160)),
    )
    op.create_table(
        "cases",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("external_id", sa.String(40), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("severity", sa.SmallInteger(), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("disposition", sa.String(20)),
        sa.Column("asset_id", UUID, sa.ForeignKey("assets.id", ondelete="SET NULL")),
        sa.Column("assigned_analyst_id", UUID, sa.ForeignKey("analysts.id", ondelete="SET NULL")),
        sa.Column("opened_at", TS, nullable=False),
        sa.Column("triaged_at", TS),
        sa.Column("escalated_at", TS),
        sa.Column("closed_at", TS),
        sa.Column("closure_note", sa.Text()),
        sa.Column("alert_count", sa.Integer(), nullable=False, server_default="0"),
        sa.UniqueConstraint("dataset_id", "external_id", name="uq_case_external"),
        sa.CheckConstraint("severity BETWEEN 1 AND 4", name="ck_case_severity"),
        sa.CheckConstraint("status IN ('open','closed')", name="ck_case_status"),
        sa.CheckConstraint(
            "disposition IS NULL OR disposition IN ('true_positive','benign_positive','false_positive')",
            name="ck_case_disposition",
        ),
        sa.CheckConstraint("closed_at IS NULL OR closed_at >= opened_at", name="ck_case_closed_after_open"),
    )
    op.create_index("ix_cases_org_opened", "cases", ["organisation_id", "opened_at"])
    op.create_table(
        "alerts",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("external_id", sa.String(40), nullable=False),
        sa.Column("detected_at", TS, nullable=False),
        sa.Column("detector", sa.String(60), nullable=False),
        sa.Column("rule_name", sa.String(160), nullable=False),
        sa.Column("tactic", sa.String(40), nullable=False),
        sa.Column("technique", sa.String(20)),
        sa.Column("severity", sa.SmallInteger(), nullable=False),
        sa.Column("asset_id", UUID, sa.ForeignKey("assets.id", ondelete="SET NULL")),
        sa.Column("log_source_id", UUID, sa.ForeignKey("log_sources.id", ondelete="SET NULL")),
        sa.Column("case_id", UUID, sa.ForeignKey("cases.id", ondelete="SET NULL")),
        sa.CheckConstraint("severity BETWEEN 1 AND 4", name="ck_alert_severity"),
    )
    op.create_index("ix_alerts_org_detected", "alerts", ["organisation_id", "detected_at"])
    op.create_index("ix_alerts_case", "alerts", ["case_id"])
    op.create_table(
        "case_events",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        _org(),
        _ds(),
        sa.Column("case_id", UUID, sa.ForeignKey("cases.id", ondelete="CASCADE"), nullable=False),
        sa.Column("occurred_at", TS, nullable=False),
        sa.Column("action", sa.String(30), nullable=False),
        sa.Column("analyst_id", UUID, sa.ForeignKey("analysts.id", ondelete="SET NULL")),
        sa.Column("detail", sa.Text()),
    )
    op.create_index("ix_case_events_case", "case_events", ["case_id", "occurred_at"])
    op.create_table(
        "seed_scenarios",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        _ds(),
        sa.Column("kind", sa.String(40), nullable=False),
        sa.Column("target_table", sa.String(40), nullable=False),
        sa.Column("target_id", sa.String(64), nullable=False),
        sa.Column("should_flag", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("detail", postgresql.JSONB(), nullable=False, server_default="{}"),
    )

    # Row-level security. FORCE makes it apply to the table owner too (the app's own database user).
    # Superusers always bypass RLS, which is why the app must not connect as one (see README).
    op.execute(
        """
        CREATE OR REPLACE FUNCTION cs_visible_org_ids() RETURNS uuid[]
        LANGUAGE sql STABLE AS $$
          SELECT CASE
            WHEN coalesce(current_setting('cs.org_ids', true), '') = '' THEN ARRAY[]::uuid[]
            ELSE string_to_array(current_setting('cs.org_ids', true), ',')::uuid[]
          END
        $$;
        """
    )
    for table in RLS_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY org_isolation ON {table} "
            "USING (organisation_id = ANY (cs_visible_org_ids())) "
            "WITH CHECK (organisation_id = ANY (cs_visible_org_ids()))"
        )


def downgrade() -> None:
    for table in reversed(RLS_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION IF EXISTS cs_visible_org_ids()")
    op.drop_column("users", "is_demo")
    op.drop_column("organisations", "is_demo")
