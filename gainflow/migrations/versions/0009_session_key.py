"""Random key that signs login sessions, so they survive restarts."""
import secrets

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade():
    op.add_column("settings", sa.Column("session_key", sa.String))
    op.get_bind().execute(sa.text("UPDATE settings SET session_key=:key"), {"key": secrets.token_hex(32)})


def downgrade():
    op.drop_column("settings", "session_key")
