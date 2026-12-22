from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, event, text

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


def read_theme():
    with engine.connect() as conn:
        return conn.execute(text("SELECT theme FROM settings WHERE id=1")).scalar_one()


def save_theme(theme):
    with engine.begin() as conn:
        conn.execute(text("UPDATE settings SET theme=:theme WHERE id=1"), {"theme": theme})
