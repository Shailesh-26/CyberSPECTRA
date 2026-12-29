"""Findings with evidence, detection runs, editable rules (policy register) and their change history.

Every new table is RLS protected (ENABLE + FORCE) like the other SOC tables.

Revision ID: 0006
Revises: 0005
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)
JSONB = postgresql.JSONB()
NEW_TABLES = ("workflow_standards", "policy_changes", "detection_runs", "findings", "finding_evidence")


def _org():
    return sa.Column("organisation_id", UUID, sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False, index=True)


def upgrade() -> None:
    # ---- typo-tolerant search. pg_trgm is a "trusted" extension (PostgreSQL 13+), so the database owner may add it.
    # If a server refuses, search keeps working with exact substring matching (app/services/search.py checks).
    bind = op.get_bind()
    nested = bind.begin_nested()
    try:
        bind.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS pg_trgm")
        nested.commit()
    except Exception:  # noqa: BLE001 - optional feature
        nested.rollback()

    # ---- escalation and triage rules become editable
    op.alter_column("escalation_policies", "dataset_id", nullable=True)
    op.alter_column("escalation_policies", "escalate_within_minutes", nullable=True)
    op.add_column("escalation_policies", sa.Column("requires_escalation", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("escalation_policies", sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"))
    op.add_column("escalation_policies", sa.Column("origin", sa.String(20), nullable=False, server_default="records"))
    op.add_column("escalation_policies", sa.Column("version", sa.Integer(), nullable=False, server_default="1"))
    op.add_column("escalation_policies", sa.Column("updated_at", TS))
    op.add_column("escalation_policies", sa.Column("updated_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL")))
    # The simulator's "critical cases are triaged within 15 minutes" rule is a triage rule only. Rows created by
    # earlier versions of the simulator are marked so here (a rebuilt demo writes the flag itself).
    op.execute("UPDATE escalation_policies SET requires_escalation = false WHERE reference = 'SOC runbook RB-2, section 3.2'")
    op.create_check_constraint("ck_policy_severity", "escalation_policies", "min_severity BETWEEN 1 AND 4")
    op.create_check_constraint("ck_policy_criticality", "escalation_policies", "min_criticality BETWEEN 1 AND 4")
    op.create_check_constraint("ck_policy_triage", "escalation_policies", "triage_within_minutes BETWEEN 1 AND 1440")
    op.create_check_constraint(
        "ck_policy_escalation", "escalation_policies",
        "(escalate_within_minutes IS NULL OR escalate_within_minutes BETWEEN 1 AND 10080) "
        "AND (NOT requires_escalation OR escalate_within_minutes IS NOT NULL)",
    )
    op.create_check_constraint("ck_policy_origin", "escalation_policies", "origin IN ('records','baseline','custom')")

    op.create_table(
        "workflow_standards",
        sa.Column("organisation_id", UUID, sa.ForeignKey("organisations.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("require_triage_before_close", sa.Boolean(), nullable=False),
        sa.Column("bulk_max_closures", sa.SmallInteger(), nullable=False),
        sa.Column("bulk_window_minutes", sa.SmallInteger(), nullable=False),
        sa.Column("note_reuse_max_share", sa.SmallInteger(), nullable=False),
        sa.Column("note_reuse_min_closures", sa.SmallInteger(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("updated_at", TS),
        sa.Column("updated_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.CheckConstraint("bulk_max_closures BETWEEN 3 AND 100", name="ck_ws_bulk_max"),
        sa.CheckConstraint("bulk_window_minutes BETWEEN 1 AND 120", name="ck_ws_bulk_window"),
        sa.CheckConstraint("note_reuse_max_share BETWEEN 10 AND 100", name="ck_ws_note_share"),
        sa.CheckConstraint("note_reuse_min_closures BETWEEN 5 AND 1000", name="ck_ws_note_min"),
    )

    op.create_table(
        "policy_changes",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column("organisation_id", UUID, sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("changed_at", TS, nullable=False),
        sa.Column("changed_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("subject", sa.String(20), nullable=False),
        sa.Column("action", sa.String(20), nullable=False),
        sa.Column("policy_id", UUID),
        sa.Column("before", JSONB),
        sa.Column("after", JSONB),
        sa.Column("weaker_than_baseline", sa.Boolean(), nullable=False, server_default="false"),
        sa.CheckConstraint("subject IN ('rule','workflow')", name="ck_pc_subject"),
        sa.CheckConstraint("action IN ('created','updated','deactivated','reactivated','adopted_baseline')", name="ck_pc_action"),
    )
    op.create_index("ix_policy_changes_org", "policy_changes", ["organisation_id", "changed_at"])

    op.create_table(
        "detection_runs",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        sa.Column("started_at", TS, nullable=False),
        sa.Column("finished_at", TS),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("trigger", sa.String(30), nullable=False),
        sa.Column("triggered_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("engine_version", sa.String(20), nullable=False),
        sa.Column("as_of", TS),
        sa.Column("summary", JSONB, nullable=False, server_default="{}"),
        sa.Column("error", sa.Text()),
        sa.CheckConstraint("status IN ('running','done','failed')", name="ck_run_status"),
    )
    op.create_index("ix_detection_runs_org", "detection_runs", ["organisation_id", "started_at"])

    op.create_table(
        "findings",
        sa.Column("id", UUID, primary_key=True),
        _org(),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("detector", sa.String(40), nullable=False),
        sa.Column("state", sa.String(30), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("priority", sa.SmallInteger(), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("period", sa.Date()),
        sa.Column("subject_kind", sa.String(20), nullable=False),
        sa.Column("subject_id", sa.String(64), nullable=False),
        sa.Column("subject_label", sa.String(160), nullable=False),
        sa.Column("severity", sa.SmallInteger()),
        sa.Column("criticality", sa.SmallInteger()),
        sa.Column("facts", JSONB, nullable=False, server_default="{}"),
        sa.Column("evidence_hash", sa.String(64), nullable=False),
        sa.Column("first_seen_at", TS, nullable=False),
        sa.Column("last_seen_at", TS, nullable=False),
        sa.Column("first_run_id", UUID, sa.ForeignKey("detection_runs.id", ondelete="SET NULL")),
        sa.Column("last_run_id", UUID, sa.ForeignKey("detection_runs.id", ondelete="SET NULL")),
        sa.Column("withdrawn_at", TS),
        sa.UniqueConstraint("organisation_id", "fingerprint", name="uq_finding_fingerprint"),
        sa.CheckConstraint(
            "detector IN ('missed_escalation','late_escalation','late_triage','closed_without_triage','bulk_closure',"
            "'note_reuse','export_missing')", name="ck_finding_detector"),
        sa.CheckConstraint("state IN ('potential_gap','submission_incomplete')", name="ck_finding_state"),
        sa.CheckConstraint("status IN ('open','withdrawn')", name="ck_finding_status"),
        sa.CheckConstraint("priority BETWEEN 0 AND 100", name="ck_finding_priority"),
        sa.CheckConstraint("subject_kind IN ('case','analyst','submission')", name="ck_finding_subject"),
    )
    op.create_index("ix_findings_org_status_priority", "findings", ["organisation_id", "status", "priority"])

    op.create_table(
        "finding_evidence",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        _org(),
        sa.Column("finding_id", UUID, sa.ForeignKey("findings.id", ondelete="CASCADE"), nullable=False),
        sa.Column("position", sa.SmallInteger(), nullable=False),
        sa.Column("role", sa.String(20), nullable=False),
        sa.Column("record_kind", sa.String(20), nullable=False),
        sa.Column("record_id", sa.String(64)),
        sa.Column("label", sa.String(200), nullable=False),
        sa.Column("snapshot", JSONB, nullable=False, server_default="{}"),
        sa.CheckConstraint("role IN ('subject','supporting','expected')", name="ck_evidence_role"),
        sa.CheckConstraint("record_kind IN ('case','alert','case_event','submission','policy','expected')",
                           name="ck_evidence_kind"),
    )
    op.create_index("ix_finding_evidence_finding", "finding_evidence", ["finding_id", "position"])
    op.create_index("ix_finding_evidence_record", "finding_evidence", ["organisation_id", "record_kind", "record_id"])

    for table in NEW_TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY org_isolation ON {table} "
            "USING (organisation_id = ANY (cs_visible_org_ids())) "
            "WITH CHECK (organisation_id = ANY (cs_visible_org_ids()))"
        )


def downgrade() -> None:
    for table in reversed(NEW_TABLES):
        op.drop_table(table)
    # Rules written in the app have no dataset; they cannot survive the old NOT NULL column.
    op.execute("DELETE FROM escalation_policies WHERE dataset_id IS NULL")
    op.execute("UPDATE escalation_policies SET escalate_within_minutes = 120 WHERE escalate_within_minutes IS NULL")
    for name in ("ck_policy_severity", "ck_policy_criticality", "ck_policy_triage", "ck_policy_escalation", "ck_policy_origin"):
        op.drop_constraint(name, "escalation_policies", type_="check")
    for column in ("updated_by", "updated_at", "version", "origin", "is_active", "requires_escalation"):
        op.drop_column("escalation_policies", column)
    op.alter_column("escalation_policies", "escalate_within_minutes", nullable=False)
    op.alter_column("escalation_policies", "dataset_id", nullable=False)
