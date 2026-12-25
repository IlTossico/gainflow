import json
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, event, text

from .catalog import READERS, music_source

engine = create_engine("sqlite:////config/gainflow.sqlite3", connect_args={"timeout": 5})


@event.listens_for(engine, "connect")
def configure(connection, _):
    connection.execute("PRAGMA foreign_keys=ON")
    mode = connection.execute("PRAGMA journal_mode").fetchone()[0]
    if mode != "delete":
        raise RuntimeError(f"Expected rollback journal, found {mode}")


def migrate():
    config = Config()
    config.set_main_option("script_location", str(Path(__file__).with_name("migrations")))
    with engine.begin() as conn:
        config.attributes["connection"] = conn
        command.upgrade(config, "head")
        if conn.exec_driver_sql("PRAGMA foreign_key_check").first():
            raise RuntimeError("Foreign key check failed")


def save_music_source(only_missing=False):
    source = music_source()
    if not source:
        return
    with engine.begin() as conn:
        conn.execute(text("UPDATE settings SET music_source=:source WHERE id=1"
                          + (" AND music_source IS NULL" if only_missing else "")), {"source": source})


def music_changed():
    source = music_source()
    with engine.connect() as conn:
        stored = conn.scalar(text("SELECT music_source FROM settings WHERE id=1"))
    # Older versions stored the full host path.
    same = stored == source or stored and source and stored.startswith("/mnt/") and stored.endswith(source)
    return bool(source and stored and not same)


def read_settings():
    with engine.connect() as conn:
        row = conn.execute(text("SELECT * FROM settings WHERE id=1")).one()
        return dict(theme=row.theme, workers=row.workers,
                    formats=json.loads(row.formats) if row.formats else sorted(READERS))


def save_settings(theme, workers, formats):
    with engine.begin() as conn:
        conn.execute(text("""UPDATE settings SET theme=:theme,
                     workers=coalesce(:workers, workers), formats=coalesce(:formats, formats)
                     WHERE id=1"""), dict(theme=theme, workers=workers,
                                          formats=json.dumps(formats) if formats else None))
