"""Seed editable profiles. Job snapshots deliberately have no profile FK."""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    profiles = op.create_table("profiles",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(collation="NOCASE"), nullable=False, unique=True),
        sa.Column("options", sa.JSON, nullable=False),
        sqlite_autoincrement=True)
    formats = [".aiff", ".flac", ".m4a", ".mp2", ".mp3", ".mp4", ".ogg", ".wav", ".wma", ".wv"]
    presets = [("ReplayGain 2.0", -18), ("Spotify Normal", -14), ("Spotify Quiet", -19),
               ("Spotify Loud", -11), ("Apple Music", -16)]
    op.bulk_insert(profiles, [
        dict(name=name, options=dict(target=target, track=True, album=True,
             clipping="prevent", formats=formats, overwrite="replace"))
        for name, target in presets
    ])


def downgrade():
    op.drop_table("profiles")
