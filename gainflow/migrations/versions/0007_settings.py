"""Global analysis limits. NULL inherits the original supported format set."""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"


def upgrade():
    op.add_column("settings", sa.Column("workers", sa.Integer, nullable=False, server_default="1"))
    op.add_column("settings", sa.Column("formats", sa.JSON))


def downgrade():
    op.drop_column("settings", "formats")
    op.drop_column("settings", "workers")
