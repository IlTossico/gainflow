"""One server-side worker shared by analysis and all confirmed tag operations."""
import json
import logging
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from itertools import islice
from threading import Event, Lock, Thread
from time import time
from uuid import uuid4

from sqlalchemy import text

from . import catalog, profiles, mutations
from .analysis import Cancelled, analyze
from .database import engine, read_settings
from .preview import preview, remember_targets
from .tag_fields import WRITABLE, writable

guard = Lock()
worker = None
stop = Event()


class Busy(Exception):
    pass


def status(job=None):
    # Polled and streamed: leave out the scope, which can list every file.
    with engine.connect() as conn:
        if job is not None:
            row = conn.execute(text("""
                SELECT id, library, json_remove(snapshot, '$.scope') AS snapshot, progress
                FROM jobs WHERE id=:job AND progress!='{}'
            """), {"job": job}).first()
            if not row:
                return None
            return dict(id=row.id, library=row.library, snapshot=json.loads(row.snapshot),
                        **json.loads(row.progress))
        row = conn.execute(text("""
            SELECT a.library, a.generation, j.id, json_remove(j.snapshot, '$.scope') AS snapshot, j.progress
            FROM active_library a LEFT JOIN jobs j ON j.library=a.library AND j.progress!='{}'
            ORDER BY j.id DESC LIMIT 1
        """)).one()
        if row.id is None:
            return dict(state="idle", library=row.library, generation=row.generation)
        return dict(id=row.id, library=row.library, generation=row.generation,
                    snapshot=json.loads(row.snapshot), **json.loads(row.progress))


def outcomes(job):
    with engine.connect() as conn:
        return [dict(row) for row in conn.execute(text("""
            SELECT path, json_extract(result,'$.state') AS state,
                   json_extract(result,'$.reused') AS reused,
                   json_extract(result,'$.reason') AS reason,
                   json_extract(result,'$.deferred') AS deferred,
                   json_extract(result,'$.assessment.excluded') AS excluded,
                   json_extract(result,'$.assessment.album_deferred') AS album_deferred,
                   json_extract(result,'$.measurement.lufs') AS lufs
            FROM outcomes WHERE job=:job ORDER BY path
        """), {"job": job}).mappings()]


def results(snapshot=None):
    with engine.connect() as conn:
        rows = conn.execute(text("""
            SELECT c.job, c.stale, c.album_stale, c.observed, o.result, j.snapshot
            FROM catalog c JOIN outcomes o USING (job, path)
            JOIN jobs j ON j.id=c.job JOIN active_library a ON a.library=j.library
            ORDER BY c.path
        """)).all()
    data = []
    for row in rows:
        item = json.loads(row.result)
        if row.observed:
            item.update(json.loads(row.observed))
        item.update(job=row.job, stale=bool(row.stale), album_stale=bool(row.album_stale))
        saved = json.loads(row.snapshot)
        if snapshot:
            item["compatible"] = all(saved.get(k) == snapshot[k] for k in
                ("engine", "build", "peak", "ceiling"))
        else:
            item["profile"] = saved["profile"]
            item["target"] = saved["target"]
            item["mode"] = saved["mode"]
            item["clipping"] = saved.get("clipping")  # Absent after older history cleanups.
        data.append(item)
    return data


def scanned_folders():
    """Folders covered by a finished scan since the analysis was last cleared.

    Subfolders that could not be listed keep their own catalog row.
    """
    with engine.connect() as conn:
        return list(conn.scalars(text("""
            SELECT DISTINCT folder.value
            FROM jobs j JOIN active_library a ON a.library=j.library,
                 json_each(j.snapshot, '$.scope') folder
            WHERE json_extract(j.progress, '$.state') IN ('completed', 'partial')
              AND json_extract(j.progress, '$.cleared') IS NULL
              AND json_extract(j.snapshot, '$.operation') IN ('Analyze', 'Analyze and Apply')
              AND json_extract(j.snapshot, '$.track_count') IS NULL
            ORDER BY folder.value
        """)))


def prune_cache(conn):
    # Cleared job rows carry only the provenance needed by current measurements.
    # Keep the high-water ID so stale restore links can never identify a new job.
    conn.execute(text("""
        DELETE FROM outcomes WHERE job IN (SELECT id FROM jobs WHERE progress='{}')
        AND NOT EXISTS (SELECT 1 FROM catalog WHERE catalog.path=outcomes.path
                        AND catalog.job=outcomes.job)
    """))
    conn.execute(text("""
        DELETE FROM jobs WHERE progress='{}' AND id < (SELECT max(id) FROM jobs)
        AND id NOT IN (SELECT job FROM catalog)
    """))


def clear_history(last_job, last_event):
    with guard, engine.begin() as conn:
        if worker and worker.is_alive():
            raise Busy
        if (conn.scalar(text("SELECT max(id) FROM jobs WHERE progress!='{}'")) != last_job
                or conn.scalar(text("SELECT max(id) FROM automation_events")) != last_event
                or conn.scalar(text("SELECT 1 FROM mutations WHERE state='pending' LIMIT 1"))
                or conn.scalar(text("SELECT 1 FROM jobs WHERE json_extract(progress,'$.state')='running' LIMIT 1"))):
            raise Busy
        # Clear the entire chain together. Removing a newer mutation alone
        # could incorrectly make an older one eligible for rollback.
        conn.execute(text("DELETE FROM mutations"))
        conn.execute(text("DELETE FROM automation_events"))
        conn.execute(text("""
            UPDATE jobs SET progress='{}', snapshot=json_object(
                'engine',json_extract(snapshot,'$.engine'), 'build',json_extract(snapshot,'$.build'),
                'peak',json_extract(snapshot,'$.peak'), 'ceiling',json_extract(snapshot,'$.ceiling'),
                'profile',json_extract(snapshot,'$.profile'), 'target',json_extract(snapshot,'$.target'),
                'mode',json_extract(snapshot,'$.mode'), 'clipping',json_extract(snapshot,'$.clipping'))
        """))
        prune_cache(conn)
        conn.execute(text("UPDATE active_library SET generation=generation+1"))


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
        # Earlier scans no longer describe what the catalog contains.
        conn.execute(text("UPDATE jobs SET progress=json_set(progress, '$.cleared', 1) WHERE progress!='{}'"))
        prune_cache(conn)
        conn.execute(text("UPDATE active_library SET library=:id, generation=generation+1"),
                     {"id": library})
    return {"library": library}


def save(job, progress, rows=(), removed=()):
    progress["updated"] = time()
    with engine.begin() as conn:
        if rows:
            conn.execute(text("INSERT INTO outcomes VALUES (:job, :path, :result)"),
                         [dict(job=job, path=r["path"], result=json.dumps(r)) for r in rows])
            conn.execute(text("""
                INSERT INTO catalog (path, job, stale, album_stale)
                VALUES (:path, :job, :stale, :album_stale)
                ON CONFLICT(path) DO UPDATE SET job=excluded.job,
                    stale=excluded.stale, album_stale=excluded.album_stale, observed=NULL
            """), [dict(path=r["path"], job=job, stale=r.get("stale", False),
                       album_stale=r.get("album_stale", False)) for r in rows])
        if removed:
            conn.execute(text("DELETE FROM catalog WHERE path=:path"), [{"path": p} for p in removed])
        conn.execute(text("UPDATE jobs SET progress=:data WHERE id=:job"),
                     dict(data=json.dumps(progress), job=job))
        if progress["state"] != "running" and conn.scalar(text("SELECT 1 FROM jobs WHERE progress='{}' LIMIT 1")):
            prune_cache(conn)


def recover():
    last = status()
    mutations.reconcile(last["library"])
    if last["state"] == "running":
        job = last.pop("id")
        last.pop("library")
        last.pop("generation")
        last.pop("snapshot")
        events = mutations.history(job)
        if events:
            states = [event["state"] for event in events]
            last.update(processed=len(events), verified=states.count("verified"),
                        unchanged=states.count("unchanged"), skipped=states.count("skipped"),
                        error=last.get("analysis_errors", 0) + states.count("error") + states.count("uncertain"))
        last.update(state="interrupted", activity="Server restarted; work was not resumed",
                    ended=last.get("updated"), eta=None)
        save(job, last)


def effective_profile(profile_id):
    profile = profiles.get(profile_id)
    settings = read_settings()
    profile["formats"] = sorted(set(profile["formats"]).intersection(settings["formats"]))
    profile["workers"] = settings["workers"]
    return profile


def options(profile_id, paths, full=False):
    profile = effective_profile(profile_id)
    mode = " + ".join(k for k in ("track", "album") if profile[k])
    return dict(scope=paths, profile=profile.pop("name"), profile_id=profile.pop("id"),
                peak="Sample", mono="single", ceiling=0, mode=mode,
                engine="rsgain 3.8", build="gainflow-read-1",
                operation="Analyze", full=full, **profile)


def start(paths, full=False, library=None, profile_id=None, plan=None, *, automation=None, write=False, tracks=None):
    global worker
    if not guard.acquire(blocking=automation is None):
        raise Busy
    try:
        if worker and worker.is_alive():
            raise Busy
        current = status()
        if library and current["library"] != library:
            raise Busy
        if plan:
            if (plan["current"] != current or current["state"] == "running"
                    or plan["mount"] != catalog.mount_identity()):
                raise Busy
            snapshot = plan["snapshot"]
            if snapshot["operation"] != "Restore":
                current_options = options(snapshot["profile_id"], snapshot["scope"])
                tracks = plan.get("tracks")
                if tracks is not None:
                    current_options["track_count"] = len(tracks)
                if dict(current_options, operation=snapshot["operation"]) != snapshot:
                    raise Busy
        else:
            if tracks is not None:
                tracks = sorted(set(catalog.selectable(tracks)))
                snapshot = options(profile_id, catalog.track_parents(tracks), full)
                snapshot["track_count"] = len(tracks)
            else:
                snapshot = options(profile_id, catalog.scope(paths), full)
            if automation is not None:
                snapshot["automation"] = automation
                if write:
                    snapshot["operation"] = "Analyze and Apply"
        progress = dict(state="running", started=time(), activity="Listing folders",
                        total=None, processed=0, measured=0, reused=0, removed=0,
                        skipped=0, error=0, deferred=0, risk=0, album_risk=0,
                        limited=0, excluded=0, eta=None)
        with engine.begin() as conn:
            job = conn.execute(text("""
                INSERT INTO jobs (library, snapshot, progress)
                SELECT library, :snapshot, :progress FROM active_library RETURNING id
            """), dict(snapshot=json.dumps(snapshot), progress=json.dumps(progress))).scalar_one()
        stop.clear()
        worker = Thread(target=run, args=(job, snapshot, progress, plan, tracks), name=snapshot["operation"])
        try:
            worker.start()
        except RuntimeError:
            progress.update(state="failed", activity="Cannot start worker", ended=time())
            save(job, progress)
            raise
        return job
    finally:
        guard.release()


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
        elif (not row.get("album_measurement") and old.get("album_measurement")
              and not old["album_stale"] and old["compatible"] and catalog.unchanged(row, old)):
            row.update(album_measurement=old["album_measurement"], members=old["members"])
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


def selected_items(rows, snapshot, paths):
    preview(rows, snapshot, selection=set(paths))
    index = {r["path"]: r for r in rows}
    selected = set(paths)
    items = []
    for path in paths:
        row = index[path]
        p = row["preview"]
        changes = {key: t["value"] for key, t in p["proposals"].items() if t["change"] != "same"}
        note = "; ".join(p["reasons"])
        if p["needs_scan"]:
            note = "Scan required"
        members = row.get("members", [])
        if snapshot["operation"] == "Remove":
            changes = {}
            if "track" in p:
                note = ""
                if snapshot["track"]:
                    changes.update({k: None for k in row["tags"] if k in mutations.TRACK})
                if snapshot["album"] and row.get("album"):
                    if (members and selected.issuperset(members) and all(
                            "track" in index[m]["preview"] and not index[m]["album_stale"]
                            and index[m].get("members") == members for m in members)):
                        changes.update({k: None for k in row["tags"] if k in mutations.ALBUM})
                    else:
                        note = "Album removal deferred: select a complete current album"
        item = dict(path=path, changes=changes, tags=row.get("tags", {}),
                    stamp=[row.get("size"), row.get("mtime_ns")], note=note or "Verified")
        if not changes:
            item["skip"] = note or "Already matches"
        elif catalog.Path(path).suffix.lower() not in WRITABLE:
            item.update(skip="Read-only format", changes={})
        items.append(item)
    by_path = {i["path"]: i for i in items}
    for item in items:
        if item["changes"].keys() & mutations.ALBUM:
            members = index[item["path"]]["members"]
            for path in members:
                by_path[path]["members"] = members
    return items


def write_phase(job, plan, progress, missing=None, previous=None):
    items = plan["items"]
    progress.update(total=len(items), processed=0, verified=0, unchanged=0, eta=None, phase="tags",
                    analysis_errors=progress["error"], analysis_deferred=progress["deferred"],
                    analysis_skipped=progress["skipped"], skipped=0, deferred=0)
    save(job, progress)
    for item in mutations.preflight(items, stop):
        if stop.is_set():
            raise Cancelled
        if catalog.mount_identity() != plan["mount"]:
            raise OSError("Mount changed")
        path = item["path"]
        progress["activity"] = plan["snapshot"]["operation"] + " · " + path
        save(job, progress)
        if "skip" in item:
            state = item.get("failure") or ("unchanged" if item["skip"] == "Already matches" else "skipped")
            mutations.record(job, path, state, item["skip"])
        else:
            state = mutations.mutate(job, item)
        item["outcome"] = state
        if "deferred" in item.get("skip", item.get("note", "")).lower():
            progress["deferred"] += 1
        progress[state] += 1
        progress["processed"] += 1
        save(job, progress)
    removed = set()
    if missing:
        removed = catalog.confirmed_missing(plan["snapshot"]["scope"], missing, plan["mount"], previous)
    with guard:
        if stop.is_set():
            raise Cancelled
        warnings = progress["error"] or progress["skipped"] or progress["deferred"]
        progress.update(state="partial" if warnings else "completed", removed=len(removed),
                        activity="Tag operation finished" if items else "No audio files found", ended=time())
        save(job, progress, removed=removed)


def measured_groups(groups, cache, snapshot, activity):
    # Each group owns distinct rows. Only the coordinator writes SQLite and tags.
    def measure(entry):
        group, album = entry
        if stop.is_set():
            raise Cancelled
        if group[0]["state"] != "ready" or catalog.reuse(group, album, cache, snapshot):
            return [group]
        batches = analyze(group, album, stop, snapshot)
        return batches if workers == 1 else list(batches)

    workers = snapshot["workers"]
    if workers == 1:
        for entry in groups:
            activity("Analyzing " + entry[0][0]["path"])
            yield entry[0], measure(entry)
        return
    with ThreadPoolExecutor(max_workers=workers) as pool:
        waiting = iter(groups)
        active = {pool.submit(measure, entry): entry[0] for entry in islice(waiting, workers)}
        while active:
            path = next(iter(active.values()))[0]["path"]
            activity(f"Analyzing {len(active)} album{'s' if len(active) > 1 else ''} · " + path)
            finished = [(future, active.pop(future))
                        for future in wait(active, return_when=FIRST_COMPLETED).done]
            # Refill before saving, so that no thread waits for the database.
            for entry in islice(waiting, len(finished)):
                active[pool.submit(measure, entry)] = entry[0]
            for future, group in finished:
                yield group, future.result()


def run(job, snapshot, progress, plan=None, tracks=None):
    paths = snapshot["scope"]
    last_update = 0

    def activity(label):
        nonlocal last_update
        progress["activity"] = label
        if time() - last_update >= 0.3:
            save(job, progress)
            last_update = time()

    try:
        if plan and snapshot["operation"] != "Analyze and Apply":
            write_phase(job, plan, progress)
            return
        mount = catalog.mount_identity()
        previous = {r["path"]: r for r in results(snapshot)}
        cache = {} if snapshot["full"] else {p: r for p, r in previous.items() if r["compatible"]}
        groups, observed, missing = catalog.plan(
            paths, stop, lambda p: activity("Inspecting /" + p), previous, cache,
            recursive=tracks is None, tracks=tracks)
        if snapshot["operation"] == "Analyze and Apply":
            # The confirmed or scheduled scope is authorized. Freeze only selected
            # inputs before analysis, excluding any extra album members.
            plan = dict(snapshot=snapshot, mount=mount, items=[
                dict(path=p, stamp=[r.get("size"), r.get("mtime_ns")], tags=r.get("tags"),
                     eligible=r["state"] == "ready" and writable(p, snapshot["formats"]),
                     reason=r.get("reason") or (None if writable(p, snapshot["formats"])
                                                else "Read-only or disabled format"))
                for p, r in observed.items() if r["selected"]
            ])
        if stop.is_set():
            raise Cancelled
        mutations.invalidate_history(status()["library"], observed, missing)
        invalidate(previous, *catalog.invalidations(groups, observed, previous, missing))
        groups = list(catalog.for_profile(groups, snapshot))
        progress["new"] = 0
        progress["total"] = sum(len(group) for group, _ in groups)
        # The remaining time follows the bytes to measure: reused files take no time.
        weights = {id(group): 0 if group[0]["state"] != "ready"
                   or catalog.reusable(group, album, cache, snapshot)
                   else sum(r.get("size") or 0 for r in group) for group, album in groups}
        heavy, measured = sum(weights.values()), 0
        began = time()
        last_update = 0
        save(job, progress)
        for group, batches in measured_groups(groups, cache, snapshot, activity):
            if stop.is_set():
                raise Cancelled
            saved = 0
            measured += weights[id(group)]
            for batch in batches:
                for row in batch:
                    if row["selected"] and row["path"] not in previous:
                        progress["new"] += 1
                    keep_previous(row, previous.get(row["path"]))
                    old = cache.get(row["path"])
                    if (row["state"] == "measured" and catalog.unchanged(row, old)
                            and not old["stale"]):
                        remember_targets(row, old)
                preview(batch, snapshot)
                progress["album_risk"] += int(any(r["preview"].get("album_risk") for r in batch))
                for row in batch:
                    proposal = row.pop("preview")
                    row["assessment"] = {k: proposal.get(k, False)
                                         for k in ("risk", "album_risk", "limited", "excluded", "album_deferred")}
                    for key in ("risk", "limited", "excluded"):
                        progress[key] += int(proposal[key])
                    progress["reused" if row.get("reused") else row["state"]] += 1
                    progress["deferred"] += int(row["assessment"]["album_deferred"])
                saved += len(batch)
                progress["processed"] += len(batch)
                elapsed = time() - began
                progress["eta"] = round(elapsed * (heavy - measured) / measured) if measured and elapsed >= 10 else None
                save(job, progress, batch)
            progress["total"] -= len(group) - saved
        if stop.is_set():
            raise Cancelled
        if plan:
            # Only paths observed at confirmation, selected by this scan and
            # still carrying the confirmed fingerprint can enter the writer.
            rows = results()
            approved = {i["path"]: i for i in plan["items"]}
            paths_to_write = [r["path"] for r in rows if r["job"] == job and r["selected"]
                              and r["path"] in approved and approved[r["path"]]["eligible"]
                              and approved[r["path"]]["stamp"] == [r.get("size"), r.get("mtime_ns")]
                              and approved[r["path"]]["tags"] == r.get("tags")]
            items = selected_items(rows, snapshot, paths_to_write)
            accepted = set(paths_to_write)
            items.extend(dict(path=p, skip=approved[p].get("reason") or "Changed or unavailable since confirmation")
                         for p in approved if p not in accepted)
            write_phase(job, dict(plan, items=items), progress, missing, previous)
            return
        removed = catalog.confirmed_missing(paths, missing, mount, previous)
        with guard:
            if stop.is_set():
                raise Cancelled
            warnings = progress["error"] or progress["skipped"] or progress["deferred"] or progress["excluded"]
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
        logging.exception("Job %s failed", job)
        progress.update(state="failed", activity=snapshot["operation"] + " failed", error=progress["error"] + 1)
    progress.update(ended=time(), eta=None, removed=0)
    save(job, progress)
