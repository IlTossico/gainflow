"""Keep disposable catalog pointers independent from durable job outcomes."""
import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.create_table("active_library",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("library", sa.String, sa.ForeignKey("libraries.id"), nullable=False),
        sa.Column("generation", sa.Integer, nullable=False),
        sa.CheckConstraint("id = 1"))
    op.execute("INSERT INTO active_library SELECT 1, id, 0 FROM libraries")
    op.create_table("catalog",
        sa.Column("path", sa.String, primary_key=True),
        sa.Column("job", sa.Integer, nullable=False),
        sa.Column("stale", sa.Boolean, nullable=False),
        sa.Column("album_stale", sa.Boolean, nullable=False),
        sa.ForeignKeyConstraint(["job", "path"], ["outcomes.job", "outcomes.path"]))
    op.execute("""
        INSERT INTO catalog (path, job, stale, album_stale)
        SELECT path, MAX(job), 0, 0 FROM outcomes GROUP BY path
    """)


def downgrade():
    op.drop_table("catalog")
    op.drop_table("active_library")
