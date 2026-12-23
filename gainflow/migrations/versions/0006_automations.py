"""Persist local schedules and independent dispatch history."""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    op.create_table("automations",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("library", sa.String, sa.ForeignKey("libraries.id"), nullable=False),
        sa.Column("profile_id", sa.Integer, sa.ForeignKey("profiles.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("options", sa.JSON, nullable=False),
        sqlite_autoincrement=True)
    op.create_table("automation_events",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("automation", sa.Integer, nullable=False),
        sa.Column("occurred", sa.Float, nullable=False),
        sa.Column("message", sa.String, nullable=False))


def downgrade():
    op.drop_table("automation_events")
    op.drop_table("automations")
