"""Keep analysis runs separate from the current library view."""
from uuid import uuid4

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    libraries = op.create_table("libraries",
        sa.Column("id", sa.String, primary_key=True))
    op.bulk_insert(libraries, [{"id": str(uuid4())}])
    op.create_table("jobs",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("library", sa.String, sa.ForeignKey("libraries.id"), nullable=False),
        sa.Column("snapshot", sa.JSON, nullable=False),
        sa.Column("progress", sa.JSON, nullable=False))
    op.create_table("outcomes",
        sa.Column("job", sa.Integer, sa.ForeignKey("jobs.id"), primary_key=True),
        sa.Column("path", sa.String, primary_key=True),
        sa.Column("result", sa.JSON, nullable=False))
    op.create_index("outcomes_path", "outcomes", ["path", "job"])


def downgrade():
    op.drop_table("outcomes")
    op.drop_table("jobs")
    op.drop_table("libraries")
