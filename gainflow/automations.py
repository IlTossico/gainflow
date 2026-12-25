"""Local calendar definitions, with a single UTC wake-up for simultaneous runs."""
import json
import logging
import os
from datetime import UTC, datetime, timedelta
from threading import Lock
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool, model_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from . import catalog, jobs
from .database import engine

router = APIRouter(prefix="/api/automations")
lock = Lock()
scheduler = None
zone = None
upcoming = {}


class Schedule(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    library: str = Field(min_length=1)
    folders: list[str] = Field(min_length=1, max_length=1024)
    profile_id: int = Field(gt=0)
    frequency: Literal["daily", "weekly", "monthly"]
    time: str = Field(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")
    day: int | None = None
    enabled: StrictBool = True
    write: StrictBool = False

    @model_validator(mode="after")
    def calendar_day(self):
        if self.frequency == "daily":
            if self.day is not None:
                raise ValueError("Daily schedules have no day selector")
        elif self.day is None or not 1 <= self.day <= (7 if self.frequency == "weekly" else 31):
            raise ValueError("Invalid calendar day")
        return self


def next_run(schedule, after):
    if not schedule.enabled or zone is None:
        return None
    hour, minute = map(int, schedule.time.split(":"))
    date = after.astimezone(zone).date()
    while True:
        if (schedule.frequency == "daily"
                or schedule.frequency == "weekly" and date.isoweekday() == schedule.day
                or schedule.frequency == "monthly" and date.day == schedule.day):
            local = datetime(date.year, date.month, date.day, hour, minute, tzinfo=zone, fold=0)
            instant = local.astimezone(UTC)
            # Round trip rejects gaps. Compare in UTC even in the repeated hour.
            if instant > after and instant.astimezone(zone) == local:
                return instant
        date += timedelta(days=1)


def definitions():
    with engine.connect() as conn:
        return {r.id: Schedule(library=r.library, profile_id=r.profile_id, **json.loads(r.options))
                for r in conn.execute(text("SELECT * FROM automations ORDER BY id"))}


def startup():
    global zone, scheduler
    upcoming.clear()
    try:
        if os.getenv("TZ"):
            zone = ZoneInfo(os.environ["TZ"])
        else:
            with open("/etc/localtime", "rb") as source:
                zone = ZoneInfo.from_file(source, key="/etc/localtime")
    except (OSError, ValueError, ZoneInfoNotFoundError):
        logging.exception("Scheduling disabled: set TZ to a valid IANA zone")
        zone = None
        return
    now = datetime.now(UTC)
    for key, schedule in definitions().items():
        upcoming[key] = next_run(schedule, now)
    scheduler = BackgroundScheduler(timezone=UTC)
    # Even a late wake-up must advance the displayed dates. Only dispatch()
    # decides if an occurrence is still timely enough to start a job.
    scheduler.add_job(dispatch, "cron", second=0, coalesce=True, max_instances=1,
                      misfire_grace_time=None)
    scheduler.start()


def shutdown():
    if scheduler and scheduler.running:
        scheduler.shutdown()


def record(key, message):
    with engine.begin() as conn:
        conn.execute(text("""INSERT INTO automation_events (automation, occurred, message)
                             VALUES (:key, :at, :message)"""),
                     dict(key=key, at=datetime.now(UTC).timestamp(), message=message))


def dispatch():
    with lock:
        now = datetime.now(UTC)
        due = [key for key, at in upcoming.items() if at and at <= now]
        if not due:
            return
        schedules = definitions()
        busy = False
        for key in sorted(due):
            at = upcoming[key]
            schedule = schedules[key]
            upcoming[key] = next_run(schedule, now)
            try:
                # Measured once: starting an earlier automation must not delay this one.
                if now - at > timedelta(seconds=60):
                    message = "Skipped — missed execution"
                elif jobs.status()["library"] != schedule.library:
                    message = "Skipped — library replaced"
                elif busy:
                    message = "Skipped — another job is running"
                else:
                    job = jobs.start(schedule.folders, library=schedule.library,
                                     profile_id=schedule.profile_id, automation=key, write=schedule.write)
                    busy = True
                    message = f"Started job #{job}"
            except jobs.Busy:
                busy = True
                message = "Skipped — another job is running"
            except Exception:
                logging.exception("Automation %s failed", key)
                message = "Failed to start job — check folders and server logs"
            try:
                record(key, message)
            except Exception:
                logging.exception("Cannot record automation %s: %s", key, message)


@router.get("/events")
def events():
    with engine.connect() as conn:
        return [dict(id=r.id, automation=r.automation, message=r.message,
                     occurred=datetime.fromtimestamp(r.occurred, zone or UTC).isoformat())
                for r in conn.execute(text("SELECT * FROM automation_events ORDER BY id DESC"))]


@router.get("")
def listing():
    with lock:
        library = jobs.status()["library"]
        now = datetime.now(UTC)
        rows = []
        for key, schedule in definitions().items():
            valid = library == schedule.library
            at = upcoming.get(key) if valid and zone and scheduler.running else None
            rows.append(dict(id=key, **schedule.model_dump(), current=valid,
                             next=at.astimezone(zone).isoformat() if at else None))
        return dict(library=library, schedules=rows,
                    timezone=zone.key if zone and scheduler.running else None,
                    local=now.astimezone(zone).isoformat(timespec="minutes") if zone else None)


@router.post("", status_code=201)
def create(schedule: Schedule):
    return save(schedule)


@router.put("/{key}")
def edit(key: int, schedule: Schedule):
    return save(schedule, key)


def save(schedule, key=None):
    if schedule.enabled and (not zone or not scheduler.running):
        raise HTTPException(409, "Scheduling unavailable. Check TZ and restart.")
    try:
        if schedule.enabled:
            schedule.folders = catalog.scope(schedule.folders)
        else:
            for path in schedule.folders:
                catalog.validate(path)
    except (ValueError, OSError):
        raise HTTPException(400, "Invalid or unavailable folders")
    values = dict(key=key, library=schedule.library, profile=schedule.profile_id,
                  options=schedule.model_dump_json(exclude={"library", "profile_id"}))
    sql = ("INSERT INTO automations (library, profile_id, options) VALUES (:library, :profile, :options)"
           if key is None else
           "UPDATE automations SET library=:library, profile_id=:profile, options=:options WHERE id=:key")
    with lock:
        if schedule.library != jobs.status()["library"]:
            raise HTTPException(409, "Library changed. Refresh first.")
        try:
            with engine.begin() as conn:
                key = conn.scalar(text(sql + " RETURNING id"), values)
                if key is None:
                    raise HTTPException(404, "Unknown automation")
        except IntegrityError:
            raise HTTPException(409, "Choose an existing profile")
        upcoming[key] = next_run(schedule, datetime.now(UTC))
        return {"id": key}


@router.delete("/{key}")
def delete(key: int):
    with lock:
        with engine.begin() as conn:
            if not conn.execute(text("DELETE FROM automations WHERE id=:key"), {"key": key}).rowcount:
                raise HTTPException(404, "Unknown automation")
        upcoming.pop(key, None)
        return {"id": key}
