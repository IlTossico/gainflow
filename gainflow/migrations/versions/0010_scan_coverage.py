"""Stop trusting scans from versions that did not record a cleared analysis."""
from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade():
    # Which older scans still match the catalog is unknown. One new Analyze
    # restores the coverage and reuses the saved results.
    op.execute("UPDATE jobs SET progress=json_set(progress, '$.cleared', 1) WHERE progress!='{}'")


def downgrade():
    pass  # The earlier marks cannot be told apart.
