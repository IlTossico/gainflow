import os
import re
import subprocess
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict

from . import database

static = Path(__file__).with_name("static")


@asynccontextmanager
async def lifespan(app):
    if os.getuid() == 0:
        raise RuntimeError("Choose a non-root UID:GID")
    version = subprocess.run(
        ["rsgain", "--version"], check=True, capture_output=True, text=True, timeout=10
    )
    banner = re.sub(r"\x1b\[[0-9;]*m", "", version.stdout + version.stderr)
    if not re.search(r"\brsgain 3\.8(?:\.0)?\s", banner, re.I):
        raise RuntimeError(f"Unexpected rsgain version: {banner}")
    database.migrate()
    try:
        yield
    finally:
        database.engine.dispose()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.mount("/static", StaticFiles(directory=static))


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    theme: Literal["dark", "light"]


@app.get("/")
def index():
    return FileResponse(static / "index.html")


@app.get("/api/settings")
def settings():
    return {"theme": database.read_theme(), "engine": "rsgain 3.8"}


@app.put("/api/settings")
def update(settings: Settings):
    database.save_theme(settings.theme)
    return settings
