"""Create the inference job dispatch outbox."""

from alembic import op
import sqlalchemy as sa


revision = "add_inference_job_outbox"
down_revision = "20261126_0002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "inference_job_outbox",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("job_id", sa.String(), nullable=False),
        sa.Column("event_type", sa.String(), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_attempt_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "status IN ('pending', 'delivered', 'failed')",
            name="ck_inference_job_outbox_status",
        ),
        sa.CheckConstraint(
            "attempts >= 0",
            name="ck_inference_job_outbox_attempts",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["inference_jobs.job_id"],
            name="fk_inference_job_outbox_job_id_inference_jobs",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("job_id", name="uq_inference_job_outbox_job_id"),
    )
    op.create_index(
        "ix_inference_job_outbox_status_next_attempt_at",
        "inference_job_outbox",
        ["status", "next_attempt_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_inference_job_outbox_status_next_attempt_at",
        table_name="inference_job_outbox",
    )
    op.drop_table("inference_job_outbox")
