"""Remember the host music path to notice a changed mount. NULL until first seen."""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"


def upgrade():
    op.add_column("settings", sa.Column("music_source", sa.String))


def downgrade():
    op.drop_column("settings", "music_source")
