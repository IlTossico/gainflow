"""One-use, server-side confirmation of a fixed selection and profile."""
import secrets
from threading import Event, Lock
from time import monotonic
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool

from . import catalog, jobs, mutations
from .tag_fields import WRITABLE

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
    analysis_id: int | None = Field(default=None, strict=True, gt=0)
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
                tracks = paths
                paths = catalog.track_parents(tracks)
            else:
                paths = catalog.scope(paths)
        except (OSError, ValueError):
            raise HTTPException(400, "Invalid folder")
        observed = catalog.inventory(paths, Event(), lambda _: None, {}, recursive=tracks is None)
        if tracks is not None:
            if not set(tracks).issubset(observed):
                raise HTTPException(409, "Selected tracks unavailable")
            observed = {p: observed[p] for p in tracks}
        items = [dict(path=p, stamp=[r.get("size"), r.get("mtime_ns")],
                      tags=r.get("tags"), eligible=r["state"] == "ready", reason=r.get("reason"))
                 for p, r in observed.items()]
        if not items:
            raise HTTPException(409, "No audio files found")
    else:
        rows = jobs.results()
        if not set(paths).issubset(r["path"] for r in rows):
            raise HTTPException(409, "Unknown selection; refresh the library")
    if request.operation != "Restore":
        snapshot = jobs.options(request.profile_id, paths)
        snapshot["operation"] = request.operation
        if tracks is not None:
            snapshot["track_count"] = len(tracks)
        if request.analysis_id is not None:
            saved = current.get("snapshot", {})
            keys = ("profile_id", "target", "mode", "formats", "clipping", "engine", "build", "peak", "ceiling")
            if (request.operation != "Apply" or current.get("id") != request.analysis_id
                    or current["state"] not in ("completed", "partial") or saved.get("operation") != "Analyze"
                    or any(saved.get(key) != snapshot[key] for key in keys)
                    or not set(paths).issubset(r["path"] for r in rows if r["job"] == request.analysis_id
                                               and r["selected"] and not r["stale"] and r["state"] == "measured")):
                raise HTTPException(409, "Analysis context changed. Analyze the selection again.")
        if request.operation != "Analyze and Apply":
            items = jobs.selected_items(rows, snapshot, paths)
        else:
            for item in items:
                ext = catalog.Path(item["path"]).suffix.lower()
                if item["eligible"] and (ext not in WRITABLE or ext not in snapshot["formats"]):
                    item.update(eligible=False, reason="Read-only or disabled format")
    token = secrets.token_urlsafe(32)
    with lock:
        pending.clear()
        pending[token] = dict(tracks=tracks, current=current, snapshot=snapshot, items=items,
                              mount=mount, expires=monotonic() + 180)
    return dict(token=token, snapshot=snapshot, count=len(items),
                candidates=sum("skip" not in item and item.get("eligible", True) for item in items))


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
