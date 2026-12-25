import asyncio
import json
from bisect import bisect_right
from collections import Counter
import os
import re
import subprocess
from datetime import UTC, datetime
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from sqlalchemy import text
from fastapi import FastAPI, HTTPException, Response
from fastapi.sse import EventSourceResponse, ServerSentEvent
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from . import auth, automations, catalog, database, jobs, mutations, profiles, tag_fields
from .preview import compare, preview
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
    auth.startup()
    database.save_music_source(only_missing=True)
    jobs.recover()
    automations.startup()
    try:
        yield
    finally:
        await asyncio.to_thread(automations.shutdown)
        await asyncio.to_thread(jobs.shutdown)
        database.engine.dispose()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(auth.RequireSession)
app.include_router(profiles.router)
app.include_router(tag_api.router)
app.include_router(automations.router)
app.mount("/static", StaticFiles(directory=static))


class Settings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    theme: Literal["dark", "light"]
    workers: int | None = Field(default=None, strict=True, ge=1, le=32)
    formats: list[str] | None = Field(default=None, min_length=1)


@app.get("/")
def index():
    return FileResponse(static / "index.html")


@app.get("/login")
def login_page():
    return FileResponse(static / "login.html")


@app.get("/api/login")
def login_state():
    return {"configured": auth.configured}


class Login(BaseModel):
    model_config = ConfigDict(extra="forbid")
    username: str = Field(max_length=1024)
    password: str = Field(max_length=1024)


@app.post("/api/login")
async def login(request: Login, response: Response):
    if not auth.matches(request.username, request.password):
        await asyncio.sleep(1)
        raise HTTPException(401, "Wrong username or password")
    auth.sign_in(response)
    return {}


@app.post("/api/logout")
def logout(response: Response):
    auth.sign_out(response)
    return {}


@app.get("/api/settings")
def settings():
    return dict(**database.read_settings(), engine="rsgain 3.8", cpus=os.process_cpu_count() or 1, supported=sorted(catalog.READERS),
                music_changed=database.music_changed())


@app.put("/api/settings")
def update(settings: Settings):
    formats = settings.formats
    if formats and not set(formats).issubset(catalog.READERS):
        raise HTTPException(422, "Unsupported format")
    database.save_settings(settings.theme, settings.workers, sorted(set(formats)) if formats else None)
    return database.read_settings()


class AnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    folders: list[str] = Field(default_factory=list, max_length=1024)
    tracks: list[str] | None = Field(default=None, min_length=1)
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
    profile = jobs.effective_profile(request.profile_id)
    try:
        for path in request.folders:
            catalog.validate(path)
    except ValueError:
        raise HTTPException(400, "Invalid folder")
    rows = results()
    preview(rows, profile, request.folders, selection=set(request.paths) or None)
    return {"profile": profile, "rows": rows}


class Maintenance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    library: str
    action: Literal["clear", "replace", "keep"]
    confirmed: StrictBool


@app.post("/api/library")
def maintain(request: Maintenance):
    if not request.confirmed:
        raise HTTPException(400, "Confirmation required")
    if request.action == "keep":
        database.save_music_source()
        return {"library": request.library}
    try:
        result = jobs.maintain(request.library, request.action == "replace")
    except jobs.Busy:
        raise HTTPException(409, "Library changed or job running. Refresh and retry.")
    if request.action == "replace":
        database.save_music_source()
    return result


@app.get("/api/folders")
def browse(path: str = ""):
    try:
        return catalog.folders(path)
    except (ValueError, OSError):
        raise HTTPException(400, "Invalid or unavailable folder")


@app.post("/api/jobs", status_code=202)
def analyze(request: AnalysisRequest):
    if bool(request.folders) == (request.tracks is not None):
        raise HTTPException(400, "Choose folders or tracks")
    if request.full and not request.confirmed:
        raise HTTPException(400, "Confirm full scan first")
    try:
        return {"id": jobs.start(request.folders, request.full, request.library, request.profile_id, tracks=request.tracks)}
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


class HistoryDeletion(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    last_job: int | None
    last_event: int | None
    confirm_rollback_loss: StrictBool


@app.get("/api/history")
def history():
    entries = mutations.history(include_scans=True)
    for entry in entries:
        entry["local_start"] = datetime.fromtimestamp(
            entry["started"], automations.zone or UTC).isoformat(timespec="seconds")
        # These operations store file paths as their scope; the others store folders.
        snapshot = entry["snapshot"]
        if snapshot["operation"] in ("Apply", "Remove", "Restore"):
            snapshot["scope"] = list(dict.fromkeys(p.rpartition("/")[0] for p in snapshot["scope"]))
    return {"jobs": entries, "events": automations.events()}


@app.get("/api/history/{job}")
def history_details(job: int):
    if jobs.status(job) is None:
        raise HTTPException(404, "Unknown job")
    tags = mutations.history(job)
    for row in tags:
        if intent := row["intent"]:
            row["values"] = {key: [tag_fields.readable(intent["before"][key]),
                                   tag_fields.readable(intent["after"][key])] for key in intent["fields"]}
    return {"analysis": jobs.outcomes(job), "tags": tags}


@app.delete("/api/history")
def delete_history(request: HistoryDeletion):
    if not request.confirm_rollback_loss:
        raise HTTPException(400, "Confirm permanent loss of rollback history")
    try:
        with automations.lock:
            jobs.clear_history(request.last_job, request.last_event)
    except jobs.Busy:
        raise HTTPException(409, "History changed, job running or pending verification. Refresh and retry.")
    return {"cleared": True}


@app.get("/api/jobs/{job}")
def job_status(job: int):
    result = jobs.status(job)
    if result is None:
        raise HTTPException(404, "Unknown job")
    return result


def saved_proposals(row):
    assessment = row.get("assessment", {})
    proposals = {}
    if (row["state"] != "measured" or row["stale"] or not row["selected"]
            or assessment.get("excluded")):
        return None
    if "track" in row["mode"]:
        compare(row["tags"], proposals, "track", row["measurement"])
    if ("album" in row["mode"] and row.get("album_measurement")
            and not row["album_stale"] and not assessment.get("album_deferred")):
        compare(row["tags"], proposals, "album", row["album_measurement"])
    return proposals


@app.get("/api/scanned")
def scanned():
    return jobs.scanned_folders()


@app.get("/api/results")
def results():
    rows = jobs.results()
    # Only a current catalog observation from a verified write proves application.
    with database.engine.connect() as conn:
        applied = dict(conn.execute(text("""
            SELECT c.path, MAX(m.job) FROM catalog c
            JOIN mutations m ON m.path=c.path AND m.observed=c.observed
            JOIN active_library a ON a.library=m.library JOIN jobs j ON j.id=m.job
            WHERE m.state='verified' AND m.undone IS NULL
              AND json_extract(j.snapshot,'$.operation') IN ('Apply','Analyze and Apply')
            GROUP BY c.path
        """)).all())
    for row in rows:
        if row["path"] in applied:
            row["applied_job"] = applied[row["path"]]
        proposals = saved_proposals(row)
        if proposals is not None:
            row["tag_changes"] = any(p["change"] != "same" for p in proposals.values())
            row["writable"] = catalog.Path(row["path"]).suffix.lower() in tag_fields.WRITABLE
            row["missing_tags"] = any(p["change"] == "absent" for p in proposals.values())
    return rows


@app.get("/api/dashboard")
def dashboard():
    counts = Counter()
    formats = Counter()
    albums, risky_albums, references = set(), set(), set()
    loudness, gains = [0] * 5, [0] * 5
    low = high = None
    total = 0.0
    for row in jobs.results():
        counts["tracks"] += 1
        counts[row["state"]] += 1
        formats[Path(row["path"]).suffix[1:].upper() or "Unknown"] += 1
        if row.get("size") is not None:
            counts["bytes"] += row["size"]
            counts["sized"] += 1
        if row.get("tags") is not None:
            counts["tagged" if row["tags"] else "untagged"] += 1
        m = row.get("measurement")
        if not m or row["stale"]:
            continue
        counts["analyzed"] += 1
        assessment = row.get("assessment", {})
        album = row.get("album_measurement") if not row["album_stale"] else None
        if album:
            key = row["members"][0]
            albums.add(key)
            if assessment.get("album_risk", album["limited"]):
                risky_albums.add(key)
        counts["risk"] += bool(assessment.get("risk", m["limited"]))
        counts["limited"] += bool(assessment.get("limited", m["limited"] or (album and album["limited"])))
        proposals = saved_proposals(row)
        if proposals:
            changes = {p["change"] for p in proposals.values()}
            counts["missing" if "absent" in changes else "outdated" if "replace" in changes else "current"] += 1
        value = m["lufs"]
        if value is not None:
            loudness[bisect_right((-24, -18, -14, -10), value)] += 1
            total += value
            low = value if low is None else min(low, value)
            high = value if high is None else max(high, value)
        gain = m.get("gain")
        if gain is not None:
            gains[0 if gain < -3 else 1 if gain < 0 else 2 if gain == 0 else 3 if gain <= 3 else 4] += 1
            if len(references) < 2:
                references.add((row["profile"], row["target"]))
    return dict(counts=counts, formats=formats, albums=len(albums), albumRisk=len(risky_albums),
                loudness=loudness, gains=gains, minimum=low, maximum=high,
                average=total / sum(loudness) if sum(loudness) else None,
                reference=next(iter(references)) if len(references) == 1 else None)


@app.get("/api/dashboard/activity")
def dashboard_activity():
    with database.engine.connect() as conn:
        scan = conn.execute(text("""
            SELECT j.id, j.progress, json_extract(j.snapshot, '$.scope') AS scope
            FROM jobs j JOIN active_library a ON a.library=j.library
            WHERE json_extract(j.snapshot, '$.full')=1
              AND json_extract(j.progress, '$.started') IS NOT NULL
            ORDER BY j.id DESC LIMIT 1
        """)).first()
    last = None
    if scan:
        progress = json.loads(scan.progress)
        last = dict(id=scan.id, state=progress["state"], started=progress["started"],
                    ended=progress.get("ended"), scope=json.loads(scan.scope),
                    local=datetime.fromtimestamp(progress["started"], automations.zone or UTC)
                    .isoformat(timespec="seconds"))
    schedules = automations.listing()["schedules"]
    upcoming = min((s for s in schedules if s["current"] and s["enabled"] and s["next"]),
                   key=lambda s: datetime.fromisoformat(s["next"]), default=None)
    if upcoming:
        names = {p["id"]: p["name"] for p in profiles.available()["profiles"]}
        upcoming = dict(id=upcoming["id"], next=upcoming["next"], profile=names.get(upcoming["profile_id"]))
    return dict(scan=last, upcoming=upcoming,
                enabled=any(s["current"] and s["enabled"] for s in schedules))


@app.get("/api/events", response_class=EventSourceResponse)
async def events():
    previous = None
    while True:
        current = await asyncio.to_thread(jobs.status)
        if current != previous:
            yield ServerSentEvent(data=current)
            previous = current
        await asyncio.sleep(0.5)
