"""Configurable reporting city and citizen announcement."""
from alembic import op
import sqlalchemy as sa

revision = "9f18ac2714bc"
down_revision = "5aa071d084f1"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("admin_settings", sa.Column("report_city", sa.String(64), nullable=False, server_default="Malabon"))
    op.add_column("admin_settings", sa.Column("announcement", sa.Text(), nullable=False, server_default=""))


def downgrade():
    op.drop_column("admin_settings", "announcement")
    op.drop_column("admin_settings", "report_city")
