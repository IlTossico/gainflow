"""Profile configuration and the exact options frozen at job start."""
import json
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from .catalog import READERS
from .database import engine

router = APIRouter(prefix="/api/profiles")


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=80)
    target: int = Field(strict=True, ge=-30, le=-5)
    track: StrictBool = True
    album: StrictBool = True
    clipping: Literal["prevent", "allow", "exclude"] = "prevent"
    formats: list[str] = Field(default_factory=lambda: sorted(READERS), min_length=1)
    overwrite: Literal["replace"] = "replace"

    @field_validator("formats")
    @classmethod
    def formats_allowed(cls, formats):
        if not set(formats).issubset(READERS):
            raise ValueError("Unsupported format")
        return sorted(set(formats))

    @model_validator(mode="after")
    def valid(self):
        if not self.track and not self.album:
            raise ValueError("Choose Track Gain, Album Gain or both")
        if not self.name.isprintable():
            raise ValueError("Invalid name")
        return self


def unpack(row):
    return dict(id=row.id, name=row.name, **json.loads(row.options))


@router.get("")
def available():
    with engine.connect() as conn:
        rows = conn.execute(text("SELECT * FROM profiles ORDER BY id"))
        return dict(profiles=[unpack(row) for row in rows], formats=sorted(READERS))


def get(profile_id):
    with engine.connect() as conn:
        row = conn.execute(text("""
            SELECT * FROM profiles WHERE :id IS NULL OR id=:id ORDER BY id LIMIT 1
        """), {"id": profile_id}).first()
    if not row:
        raise HTTPException(404, "Choose an existing profile")
    return unpack(row)


def save(profile, profile_id=None):
    values = dict(id=profile_id, name=profile.name,
                  options=profile.model_dump_json(exclude={"name"}))
    sql = ("INSERT INTO profiles (name, options) VALUES (:name, :options)"
           if profile_id is None else
           "UPDATE profiles SET name=:name, options=:options WHERE id=:id")
    try:
        with engine.begin() as conn:
            row = conn.execute(text(sql + " RETURNING *"), values).first()
            if not row:
                raise HTTPException(404, "Profile no longer exists")
            return unpack(row)
    except IntegrityError:
        raise HTTPException(409, "Choose a unique profile name")


@router.post("", status_code=201)
def create(profile: Profile):
    return save(profile)


@router.put("/{profile_id}")
def edit(profile_id: int, profile: Profile):
    return save(profile, profile_id)


@router.delete("/{profile_id}")
def delete(profile_id: int):
    # A referencing FK must restrict deletion, including disabled schedules.
    try:
        with engine.begin() as conn:
            if not conn.execute(text("DELETE FROM profiles WHERE id=:id"), {"id": profile_id}).rowcount:
                raise HTTPException(404, "Profile no longer exists")
    except IntegrityError:
        raise HTTPException(409, "Reassign or remove referencing automations first")
    return {"id": profile_id}
