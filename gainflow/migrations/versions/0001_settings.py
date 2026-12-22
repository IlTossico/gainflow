"""Initialize the single shared settings row."""
from alembic import op
import sqlalchemy as sa

revision = "0001"
down_revision = None


def upgrade():
    settings = op.create_table(
        "settings",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("theme", sa.String, nullable=False),
        sa.CheckConstraint("id = 1"),
        sa.CheckConstraint("theme IN ('dark', 'light')"),
    )
    op.bulk_insert(settings, [{"id": 1, "theme": "dark"}])


def downgrade():
    op.drop_table("settings")
