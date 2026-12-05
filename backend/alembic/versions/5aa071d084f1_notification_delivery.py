from alembic import op
import sqlalchemy as sa

revision = "5aa071d084f1"
down_revision = "dd418f620a87"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("ALTER TYPE notificationtype ADD VALUE IF NOT EXISTS 'comment'")
    op.add_column("users", sa.Column("push_alerts", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("users", sa.Column("email_alerts", sa.Boolean(), nullable=False, server_default=sa.true()))
    op.add_column("notifications", sa.Column("recipient_role", sa.String(16)))
    op.add_column("notifications", sa.Column("event_key", sa.String(100)))
    op.add_column("notifications", sa.Column("project_id", sa.Integer()))
    op.add_column("notifications", sa.Column("subject_report_id", sa.Integer()))
    op.add_column("notifications", sa.Column("target_path", sa.String()))
    op.add_column("notifications", sa.Column("email_status", sa.String(16), nullable=False, server_default="skipped"))
    op.execute("UPDATE notifications SET recipient_role = 'legacy', subject_report_id = report_id")
    op.alter_column("notifications", "recipient_role", nullable=False)
    op.create_unique_constraint("uq_notification_recipient_event", "notifications", ["user_id", "event_key"])
    op.create_index("ix_notifications_recipient_role", "notifications", ["user_id", "recipient_role"])


def downgrade():
    op.drop_index("ix_notifications_recipient_role", table_name="notifications")
    op.drop_constraint("uq_notification_recipient_event", "notifications", type_="unique")
    for column in ("email_status", "target_path", "subject_report_id", "project_id", "event_key", "recipient_role"):
        op.drop_column("notifications", column)
    op.drop_column("users", "email_alerts")
    op.drop_column("users", "push_alerts")
