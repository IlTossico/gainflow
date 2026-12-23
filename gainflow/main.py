import asyncio
import os
import re
import subprocess
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.sse import EventSourceResponse, ServerSentEvent
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from . import automations, catalog, database, jobs, profiles
from .preview import preview
from . import tag_api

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
    jobs.recover()
    automations.startup()
    try:
        yield
    finally:
        await asyncio.to_thread(automations.shutdown)
        await asyncio.to_thread(jobs.shutdown)
        database.engine.dispose()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(profiles.router)
app.include_router(tag_api.router)
app.include_router(automations.router)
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


class AnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    folders: list[str] = Field(min_length=1, max_length=1024)
    full: StrictBool = False
    confirmed: StrictBool = False
    library: str | None = None
    profile_id: int | None = Field(default=None, strict=True, gt=0)


class PreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    profile_id: int = Field(strict=True, gt=0)
    folders: list[str] = Field(default_factory=list, max_length=1024)
    paths: list[str] = Field(default_factory=list)


@app.post("/api/preview")
def proposals(request: PreviewRequest):
    profile = profiles.get(request.profile_id)
    try:
        for path in request.folders:
            catalog.validate(path)
    except ValueError:
        raise HTTPException(400, "Invalid folder")
    rows = jobs.results()
    preview(rows, profile, request.folders, selection=set(request.paths) or None)
    return {"profile": profile, "rows": rows}


class Maintenance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    library: str
    action: Literal["clear", "replace"]
    confirmed: StrictBool


@app.post("/api/library")
def maintain(request: Maintenance):
    if not request.confirmed:
        raise HTTPException(400, "Confirmation required")
    try:
        return jobs.maintain(request.library, request.action == "replace")
    except jobs.Busy:
        raise HTTPException(409, "Library changed or job running. Refresh and retry.")


@app.get("/api/folders")
def browse(path: str = ""):
    try:
        return catalog.folders(path)
    except (ValueError, OSError):
        raise HTTPException(400, "Invalid or unavailable folder")


@app.post("/api/jobs", status_code=202)
def analyze(request: AnalysisRequest):
    if request.full and not request.confirmed:
        raise HTTPException(400, "Confirm full scan first")
    try:
        return {"id": jobs.start(request.folders, request.full, request.library, request.profile_id)}
    except jobs.Busy:
        raise HTTPException(409, "Library changed or another job is running")
    except (ValueError, OSError):
        raise HTTPException(400, "Invalid or unavailable folder")


@app.post("/api/jobs/{job}/cancel", status_code=202)
def cancel(job: int):
    try:
        jobs.cancel(job)
    except jobs.Busy:
        raise HTTPException(409, "Job is no longer active")
    return {"id": job}


@app.get("/api/jobs/latest")
def latest():
    return jobs.status()


@app.get("/api/jobs/{job}")
def job_status(job: int):
    result = jobs.status(job)
    if result is None:
        raise HTTPException(404, "Unknown job")
    return result


@app.get("/api/results")
def results():
    return jobs.results()


@app.get("/api/events", response_class=EventSourceResponse)
async def events():
    previous = None
    while True:
        current = await asyncio.to_thread(jobs.status)
        if current != previous:
            yield ServerSentEvent(data=current)
            previous = current
        await asyncio.sleep(0.5)
