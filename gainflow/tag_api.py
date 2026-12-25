"""One-use, server-side confirmation of a fixed selection and profile."""
import secrets
from threading import Lock
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from . import catalog, jobs, mutations
from .tag_fields import writable

router = APIRouter()
pending = {}
lock = Lock()


@router.get("/api/tag-history")
def history():
    return mutations.history()


@router.get("/api/tag-history/{job}")
def details(job: int):
    return mutations.history(job)


class Selection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: Literal["Apply", "Remove", "Analyze and Apply", "Restore"]
    library: str
    profile_id: int | None = None
    individual: StrictBool = False
    source: int | None = None
    paths: list[str] = Field(min_length=1)


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str
    confirmed: StrictBool


@router.post("/api/tag-plan")
def plan(request: Selection):
    if request.operation != "Restore" and request.profile_id is None:
        raise HTTPException(400, "Select a profile")
    current = jobs.status()
    if current["library"] != request.library or current["state"] == "running":
        raise HTTPException(409, "Library changed or job running")
    try:
        mount = catalog.mount_identity()
    except (OSError, ValueError):
        raise HTTPException(409, "Music mount unavailable")
    paths = sorted(set(request.paths))
    tracks = None
    if request.operation == "Restore":
        source = jobs.status(request.source) if request.source else None
        if (not source or source["library"] != request.library or
                source["snapshot"]["operation"] not in ("Apply", "Remove", "Analyze and Apply")):
            raise HTTPException(409, "Ineligible job or different library")
        items = mutations.restore_items(request.source, paths, request.library)
        snapshot = dict(source["snapshot"], operation="Restore", source=request.source, scope=paths)
    elif request.operation == "Analyze and Apply":
        try:
            if request.individual:
                tracks = catalog.selectable(paths)
                paths = catalog.track_parents(tracks)
            else:
                paths = catalog.scope(paths)
        except (OSError, ValueError):
            raise HTTPException(400, "Invalid folder")
        items = None  # The job lists the files itself, after confirmation.
    else:
        rows = jobs.results()
        if not set(paths).issubset(r["path"] for r in rows):
            raise HTTPException(409, "Unknown selection; refresh the library")
    if request.operation != "Restore":
        snapshot = jobs.options(request.profile_id, paths)
        snapshot["operation"] = request.operation
        if tracks is not None:
            snapshot["track_count"] = len(tracks)
        if request.operation != "Analyze and Apply":
            items = jobs.selected_items(rows, snapshot, paths)
    token = secrets.token_urlsafe(32)
    with lock:
        pending.clear()
        pending[token] = dict(tracks=tracks, current=current, snapshot=snapshot, items=items,
                              mount=mount, expires=monotonic() + 180)
    if items is not None:
        count, candidates = len(items), sum("skip" not in item for item in items)
    elif tracks is not None:
        count, candidates = len(tracks), sum(writable(p, snapshot["formats"]) for p in tracks)
    else:
        count = candidates = None
    return dict(token=token, snapshot=snapshot, count=count, candidates=candidates)


@router.post("/api/tag-jobs", status_code=202)
def confirm(request: Confirmation):
    if not request.confirmed:
        raise HTTPException(400, "Confirmation required")
    with lock:
        plan = pending.pop(request.token, None)
    if not plan or monotonic() > plan["expires"]:
        raise HTTPException(409, "Confirmation expired. Review again.")
    try:
        return {"id": jobs.start([], plan=plan)}
    except (jobs.Busy, OSError, ValueError):
        raise HTTPException(409, "Selection changed or busy. Review again.")
