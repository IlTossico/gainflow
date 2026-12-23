"""Durable per-file intent, verification and restore ledger."""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"


def upgrade():
    op.add_column("catalog", sa.Column("observed", sa.JSON))
    op.create_table("mutations",
        sa.Column("job", sa.Integer, sa.ForeignKey("jobs.id"), primary_key=True),
        sa.Column("path", sa.String, primary_key=True),
        sa.Column("library", sa.String, sa.ForeignKey("libraries.id"), nullable=False),
        sa.Column("state", sa.String, nullable=False),
        sa.Column("detail", sa.String, nullable=False),
        sa.Column("intent", sa.JSON),
        sa.Column("observed", sa.JSON),
        sa.Column("restores", sa.Integer, sa.ForeignKey("jobs.id")),
        sa.Column("undone", sa.Integer, sa.ForeignKey("jobs.id")),
        sa.Column("blocked", sa.Boolean, nullable=False, server_default="0"))
    op.create_index("mutation_order", "mutations", ["library", "path", "job"])


def downgrade():
    op.drop_table("mutations")
    op.drop_column("catalog", "observed")
