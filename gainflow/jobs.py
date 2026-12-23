"""One server-side Analyze worker. Only complete groups enter the results view."""
import json
import logging
from threading import Event, Lock, Thread
from time import time
from uuid import uuid4

from sqlalchemy import text

from . import catalog
from .analysis import Cancelled, analyze
from .database import engine

guard = Lock()
worker = None
stop = Event()


class Busy(Exception):
    pass


def status(job=None):
    with engine.connect() as conn:
        if job is not None:
            row = conn.execute(text("SELECT * FROM jobs WHERE id=:job"), {"job": job}).first()
            if not row:
                return None
            return dict(id=row.id, library=row.library, snapshot=json.loads(row.snapshot),
                        **json.loads(row.progress))
        row = conn.execute(text("""
            SELECT a.library, a.generation, j.id, j.snapshot, j.progress
            FROM active_library a LEFT JOIN jobs j ON j.library=a.library
            ORDER BY j.id DESC LIMIT 1
        """)).one()
        if row.id is None:
            return dict(state="idle", library=row.library, generation=row.generation)
        return dict(id=row.id, library=row.library, generation=row.generation,
                    snapshot=json.loads(row.snapshot), **json.loads(row.progress))


def results(snapshot=None):
    with engine.connect() as conn:
        rows = conn.execute(text("""
            SELECT c.job, c.stale, c.album_stale, o.result, j.snapshot
            FROM catalog c JOIN outcomes o USING (job, path)
            JOIN jobs j ON j.id=c.job JOIN active_library a ON a.library=j.library
            ORDER BY c.path
        """)).all()
    data = []
    for row in rows:
        item = json.loads(row.result)
        item.update(job=row.job, stale=bool(row.stale), album_stale=bool(row.album_stale))
        if snapshot:
            saved = json.loads(row.snapshot)
            item["compatible"] = all(saved.get(k) == snapshot[k] for k in
                ("engine", "build", "target", "peak", "clipping", "ceiling", "mode", "formats"))
        data.append(item)
    return data


def maintain(library, replace):
    with guard, engine.begin() as conn:
        if worker and worker.is_alive():
            raise Busy
        if conn.scalar(text("SELECT library FROM active_library")) != library:
            raise Busy
        if replace:
            library = str(uuid4())
            conn.execute(text("INSERT INTO libraries (id) VALUES (:id)"), {"id": library})
        conn.execute(text("DELETE FROM catalog"))
        conn.execute(text("UPDATE active_library SET library=:id, generation=generation+1"),
                     {"id": library})
    return {"library": library}


def save(job, progress, rows=(), removed=()):
    with engine.begin() as conn:
        if rows:
            conn.execute(text("INSERT INTO outcomes VALUES (:job, :path, :result)"),
                         [dict(job=job, path=r["path"], result=json.dumps(r)) for r in rows])
            conn.execute(text("""
                INSERT INTO catalog (path, job, stale, album_stale)
                VALUES (:path, :job, :stale, :album_stale)
                ON CONFLICT(path) DO UPDATE SET job=excluded.job,
                    stale=excluded.stale, album_stale=excluded.album_stale
            """), [dict(path=r["path"], job=job, stale=r.get("stale", False),
                       album_stale=r.get("album_stale", False)) for r in rows])
        if removed:
            conn.execute(text("DELETE FROM catalog WHERE path=:path"), [{"path": p} for p in removed])
        conn.execute(text("UPDATE jobs SET progress=:data WHERE id=:job"),
                     dict(data=json.dumps(progress), job=job))


def recover():
    last = status()
    if last["state"] == "running":
        job = last.pop("id")
        last.pop("library")
        last.pop("generation")
        last.pop("snapshot")
        last.update(state="interrupted", activity="Server restarted", ended=time(), eta=None)
        save(job, last)


def start(paths, full=False, library=None):
    global worker
    with guard:
        if worker and worker.is_alive():
            raise Busy
        paths = catalog.scope(paths)
        if library and status()["library"] != library:
            raise Busy
        snapshot = dict(scope=paths, profile="ReplayGain 2.0", target=-18, peak="Sample",
                        clipping="prevent", ceiling=0, mode="track + album", workers=1,
                        formats=sorted(catalog.READERS), engine="rsgain 3.8", build="gainflow-read-1",
                        operation="Analyze", full=full)
        progress = dict(state="running", started=time(), activity="Listing folders",
                        total=None, processed=0, measured=0, reused=0, removed=0,
                        skipped=0, error=0, deferred=0, eta=None)
        with engine.begin() as conn:
            job = conn.execute(text("""
                INSERT INTO jobs (library, snapshot, progress)
                SELECT library, :snapshot, :progress FROM active_library RETURNING id
            """), dict(snapshot=json.dumps(snapshot), progress=json.dumps(progress))).scalar_one()
        stop.clear()
        worker = Thread(target=run, args=(job, snapshot, progress), name="Analyze")
        try:
            worker.start()
        except RuntimeError:
            progress.update(state="failed", activity="Cannot start worker", ended=time())
            save(job, progress)
            raise
        return job


def cancel(job):
    with guard:
        latest = status()
        if not worker or not worker.is_alive() or job != latest.get("id") or latest["state"] != "running":
            raise Busy
        stop.set()


def shutdown():
    if worker and worker.is_alive():
        stop.set()
        worker.join()


def invalidate(previous, stale, albums):
    with engine.begin() as conn:
        for field, paths in (("stale", stale), ("album_stale", albums)):
            if paths:
                conn.execute(text(f"UPDATE catalog SET {field}=1 WHERE path=:path"),
                             [{"path": p} for p in paths])
                for path in paths:
                    if path in previous:
                        previous[path][field] = True


def keep_previous(row, old):
    if not old or not old.get("measurement"):
        return
    if row["state"] == "measured":
        if row.get("deferred") == "Album analysis failed" and old.get("album_measurement"):
            row.update(album_measurement=old["album_measurement"], members=old["members"],
                       album_stale=True)
        return
    valid = old["compatible"] and not old["stale"] and catalog.unchanged(row, old)
    if valid:
        try:
            with catalog.open_track(row["path"]) as current:
                valid = catalog.fingerprint(current) == row.get("identity")
        except (OSError, ValueError):
            valid = False
    row.update(measurement=old["measurement"], stale=not valid,
               measured_job=old.get("measured_job", old["job"]))
    if old.get("album_measurement"):
        row.update(album_measurement=old["album_measurement"], members=old["members"],
                   album_stale=not valid or old["album_stale"] or bool(row.get("deferred")))


def run(job, snapshot, progress):
    paths = snapshot["scope"]
    last_update = 0

    def activity(label):
        nonlocal last_update
        progress["activity"] = label
        if time() - last_update >= 0.3:
            save(job, progress)
            last_update = time()

    try:
        mount = catalog.mount_identity()
        previous = {r["path"]: r for r in results(snapshot)}
        cache = {} if snapshot["full"] else {p: r for p, r in previous.items() if r["compatible"]}
        groups, observed, missing = catalog.plan(
            paths, stop, lambda p: activity("Inspecting /" + p), previous, cache)
        if stop.is_set():
            raise Cancelled
        invalidate(previous, *catalog.invalidations(groups, observed, previous, missing))
        progress["total"] = sum(len(group) for group, _ in groups)
        began = time()
        last_update = 0
        save(job, progress)
        for group, album in groups:
            if stop.is_set():
                raise Cancelled
            activity("Analyzing " + group[0]["path"])
            batches = [group]
            if group[0]["state"] == "ready" and not catalog.reuse(group, album, cache):
                batches = analyze(group, album, stop)
            saved = 0
            for batch in batches:
                for row in batch:
                    keep_previous(row, previous.get(row["path"]))
                    progress["reused" if row.get("reused") else row["state"]] += 1
                    progress["deferred"] += int("deferred" in row)
                saved += len(batch)
                progress["processed"] += len(batch)
                done = progress["processed"]
                progress["eta"] = round((time() - began) * (progress["total"] - done) / done)
                save(job, progress, batch)
            progress["total"] -= len(group) - saved
        if stop.is_set():
            raise Cancelled
        removed = catalog.confirmed_missing(paths, missing, mount, previous)
        with guard:
            if stop.is_set():
                raise Cancelled
            warnings = progress["error"] or progress["skipped"] or progress["deferred"]
            deleted = sum(previous[p].get("reason") != "Incomplete folder listing" for p in removed)
            progress.update(state="partial" if warnings else "completed", removed=deleted,
                            ended=time(), eta=None,
                            activity="Analysis finished" if groups else "No audio files found")
            save(job, progress, removed=removed)
        return
    except Cancelled:
        progress.update(state="cancelled", activity="Cancelled")
    except OSError:
        progress.update(state="failed", activity="Empty, changed or unavailable music scope; no removals",
                        error=progress["error"] + 1)
    except Exception:
        logging.exception("Analyze job %s failed", job)
        progress.update(state="failed", activity="Analysis failed", error=progress["error"] + 1)
    progress.update(ended=time(), eta=None, removed=0)
    save(job, progress)
