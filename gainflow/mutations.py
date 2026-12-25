"""One durable intent per attempted file. Never hold SQLite during music I/O."""
import fcntl
import json
import os
from contextlib import ExitStack, contextmanager, nullcontext
from pathlib import PurePosixPath

from sqlalchemy import text

from . import catalog
from .database import engine
from .tag_fields import FIELDS, Unsafe, observe, prepare, require, write

TRACK = {k for k in FIELDS if k.startswith("replaygain_track_")}
ALBUM = FIELDS - TRACK


def stamp(row):
    return [row["size"], row["mtime_ns"]]


def invalidate_history(library, observed, missing=()):
    """A later successful rescan or new write cannot revive a broken chain."""
    with engine.begin() as conn:
        rows = conn.execute(text("""
            SELECT path, observed FROM mutations AS m WHERE library=:library
            AND state='verified' AND job=(SELECT MAX(job) FROM mutations
              WHERE path=m.path AND library=m.library AND state='verified')
        """), {"library": library})
        changed = set(missing)
        for path, data in rows:
            row = observed.get(path)
            if row is not None:
                last = json.loads(data)
                if (row.get("size") is None or stamp(row) != stamp(last)
                        or row.get("tags") != last["tags"]):
                    changed.add(path)
        if changed:
            conn.execute(text("UPDATE mutations SET blocked=1 WHERE library=:library AND path=:path"),
                         [dict(library=library, path=p) for p in changed])


def gone(path):
    try:
        with catalog.open_track(path):
            return False
    except FileNotFoundError:
        return True
    except (OSError, ValueError):
        return False  # The guarded preflight reports it.


def restore_items(source, paths, library):
    events = {e["path"]: e for e in history(source)}
    items = {}
    with engine.connect() as conn:
        for path in paths:
            event = events.get(path)
            item = items[path] = dict(path=path, changes={}, restores=source)
            if gone(path):
                item["skip"] = "File missing"
                continue
            if (not event or event["library"] != library or event["state"] != "verified"
                    or event["restores"] or event["undone"] or event["blocked"]):
                item["skip"] = "Not eligible or external change detected"
                continue
            if event["newer"]:
                item["skip"] = "Restore the newer change first"
                continue
            latest = conn.execute(text("""
                SELECT observed FROM mutations WHERE library=:library AND path=:path
                AND state='verified' ORDER BY job DESC LIMIT 1
            """), dict(library=library, path=path)).scalar_one()
            intent = event["intent"]
            item.update(stamp=stamp(json.loads(latest)), tags=event["observed"]["tags"],
                        restore=intent["before"], expected=intent["after"],
                        changes=dict.fromkeys(intent["fields"]))

    eligible = {p for p, item in items.items() if "skip" not in item}
    for path in paths:
        if path not in eligible:
            continue
        intent = events[path]["intent"]
        # Deleted files no longer belong to the album; added ones were never written.
        members = [p for p in intent["members"] if not gone(p)]
        if not members:
            continue
        # Only tracks this job wrote, and that still hold its values, must be restored.
        required = [p for p in members if events.get(p, {}).get("state") == "verified"
                    and not events[p]["undone"]]
        blocker = next((p for p in required if p not in eligible), None)
        if blocker:
            items[path]["skip"] = f"Album restore deferred: {blocker} cannot be restored or is not selected"
            continue
        for member in members:
            if member not in required:
                witness = expected_state(source, member, library) or intent["witnesses"][member]
                items[member] = dict(path=member, stamp=witness.get("stamp") or stamp(witness),
                                     tags=witness["tags"], changes={}, restores=source,
                                     skip="Already matches")
            items[member]["members"] = members
    return list(items.values())


def expected_state(source, path, library):
    """Gainflow's own later writes are not external changes."""
    with engine.connect() as conn:
        observed = conn.execute(text("""
            SELECT observed FROM mutations WHERE library=:library AND path=:path
            AND state='verified' AND job>=:source ORDER BY job DESC LIMIT 1
        """), dict(library=library, path=path, source=source)).scalar_one_or_none()
    return observed and json.loads(observed)


def history(job=None, *, include_scans=False):
    with engine.connect() as conn:
        if job is not None:
            rows = conn.execute(text("""
                SELECT m.*, EXISTS (
                    SELECT 1 FROM mutations n WHERE n.library=m.library AND n.path=m.path
                    AND n.job>m.job AND n.state='verified' AND n.restores IS NULL AND n.undone IS NULL
                ) AS newer FROM mutations m WHERE m.job=:job ORDER BY path
            """), {"job": job}).mappings().all()
            return [dict(row, intent=json.loads(row.intent) if row.intent else None,
                         observed=json.loads(row.observed) if row.observed else None) for row in rows]
        rows = conn.execute(text("""
            SELECT j.*, a.library=j.library AS active FROM jobs j CROSS JOIN active_library a
            WHERE j.progress!='{}' AND (:scans OR json_extract(j.snapshot, '$.operation') != 'Analyze')
            ORDER BY j.id DESC
        """), {"scans": include_scans}).all()
    return [dict(id=r.id, library=r.library, active=bool(r.active), snapshot=json.loads(r.snapshot),
                 **json.loads(r.progress)) for r in rows]


def same_file(f, path, identity):
    require(list(catalog.fingerprint(f)) == identity and os.fstat(f.fileno()).st_nlink == 1,
            "File changed or hard-linked")
    with catalog.open_track(path) as check:
        require(list(catalog.fingerprint(check)) == identity, "Path changed")


def external_change(path):
    with engine.begin() as conn:
        conn.execute(text("UPDATE catalog SET stale=1, album_stale=1 WHERE path=:path"), {"path": path})
        conn.execute(text("""
            UPDATE mutations SET blocked=1 WHERE path=:path AND library=(SELECT library FROM active_library)
        """), {"path": path})


@contextmanager
def locked(item):
    path = item["path"]
    try:
        handle = catalog.open_track(path, writable=True)
    except FileNotFoundError:
        external_change(path)
        raise
    with handle as f:
        fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if list(catalog.fingerprint(f)[:2]) != item["stamp"]:
            external_change(path)
            raise Unsafe("External change; rescan required")
        current = observe(f, path)
        if stamp(current) != item["stamp"] or current["tags"] != item["tags"]:
            external_change(path)
            raise Unsafe("External change; rescan required")
        same_file(f, path, current["identity"])
        yield f, current


def record(job, path, state, detail, intent=None, restores=None):
    with engine.begin() as conn:
        conn.execute(text("""
            INSERT INTO mutations (job, path, library, state, detail, intent, restores)
            SELECT id, :path, library, :state, :detail, :intent, :restores FROM jobs WHERE id=:job
        """), dict(job=job, path=path, state=state, detail=detail,
                   intent=json.dumps(intent) if intent else None, restores=restores))


def outcome(job, path, state, detail, observed=None):
    with engine.begin() as conn:
        data = dict(job=job, path=path, state=state, detail=detail,
                    observed=json.dumps(observed) if observed else None)
        conn.execute(text("""
            UPDATE mutations SET state=:state, detail=:detail, observed=:observed
            WHERE job=:job AND path=:path AND state='pending'
        """), data)
        if state == "verified":
            conn.execute(text("UPDATE catalog SET observed=:observed WHERE path=:path"), data)
            conn.execute(text("""
                UPDATE mutations SET undone=:job WHERE path=:path AND job=(
                    SELECT restores FROM mutations WHERE job=:job AND path=:path)
            """), data)
        else:
            conn.execute(text("UPDATE catalog SET stale=1, album_stale=1 WHERE path=:path"), data)
            conn.execute(text("""
                UPDATE mutations SET blocked=1 WHERE path=:path
                AND library=(SELECT library FROM jobs WHERE id=:job) AND job<=:job
            """), data)


def describe(exc):
    if isinstance(exc, Unsafe):
        return str(exc)
    if isinstance(exc, OSError):
        return exc.strerror or "File unavailable"
    return "Unsupported or unreadable metadata (" + type(exc).__name__ + ")"


def reconcile(library):
    with engine.connect() as conn:
        pending = conn.execute(text("""
            SELECT job,path,intent FROM mutations WHERE library=:id AND state='pending'
        """), {"id": library}).all()
    for job, path, raw in pending:
        intent = json.loads(raw)
        observed = None
        try:
            with catalog.open_track(path) as f:
                observed = observe(f, path)
                fields = prepare(f, path)[0]
            if fields == intent["before"] and stamp(observed) == stamp(intent["original"]):
                detail = "Original fields and fingerprint observed"
            elif fields == intent["after"]:
                detail = "Intended fields observed without committed verification"
            else:
                detail = "File conflicts with pending intent"
        except Exception as exc:
            detail = describe(exc)
        outcome(job, path, "uncertain", detail + "; inspect and rescan", observed)


def current_albums(paths, stop, known):
    """List each set of folders once per job, again only if an entry was added or removed."""
    parents = {catalog.relative(PurePosixPath(p).parent) for p in paths}
    # The base folder reveals a new disc beside the known ones.
    watched = sorted(parents | {catalog.relative(catalog.base(p)) for p in paths})
    times = []
    for folder in watched:
        with catalog.directory(folder) as fd:
            times.append(os.fstat(fd).st_mtime_ns)
    key = tuple(sorted(parents))
    if key not in known or known[key][0] != times:
        work, _, _ = catalog.plan(parents, stop, lambda _: None, {}, {}, recursive=False)
        require(not stop.is_set(), "Cancelled")
        known[key] = times, {tuple(r["path"] for r in rows) for rows, album in work if album}
    return known[key][1]


def check_group(group, stop, stack, known):
    paths = sorted(i["path"] for i in group)
    restoring = any(i.get("restores") for i in group)
    # A restore only puts back what was written, so a changed album does not prevent it.
    if not restoring:
        require(tuple(paths) in current_albums(paths, stop, known), "Album membership changed")
    handles = {}
    for item in group:
        require(not stop.is_set(), "Cancelled")
        try:
            f, current = stack.enter_context(locked(item))
            handles[item["path"]] = (f, current)
            before = prepare(f, item["path"], item["changes"], item.get("restore"))[0]
            require(before == item.get("expected", before), "External tag change")
        except Exception as exc:
            if not restoring:
                raise
            raise Unsafe(f"{item['path']}: {describe(exc)}") from exc
    return handles


def preflight(items, stop):
    groups = {}
    known = {}
    for item in items:
        groups.setdefault(tuple(item.get("members", [item["path"]])), []).append(item)
    for members, group in groups.items():
        if stop.is_set():
            return
        if "members" not in group[0]:
            yield from group
            continue
        read_only = any(i.get("skip") == "Read-only format" for i in group)
        with ExitStack() as stack:
            try:
                require(set(members) == {i["path"] for i in group}, "Select the entire album")
                require(not read_only, "it contains a read-only format")
                handles = check_group(group, stop, stack, known)
            except Exception as exc:
                stack.close()
                note = "Album deferred: " + describe(exc)
                for item in group:
                    item.pop("members", None)
                    item["note"] = note
                    item["changes"] = {k: v for k, v in item["changes"].items() if k in TRACK}
                    if item.get("restores"):
                        item.update(skip=note, failure="error")
                    elif "skip" not in item and not item["changes"]:
                        item["skip"] = note
                        if not read_only:
                            item["failure"] = "error"
                yield from group
                continue
            witnesses = {i["path"]: dict(stamp=i["stamp"], tags=i["tags"]) for i in group}
            failed = False
            for item in group:
                item["witnesses"] = witnesses
                item["handles"] = handles
                if failed:
                    item.update(skip="Album stopped after partial failure", failure="error")
                yield item
                if item.get("outcome") == "error":
                    failed = True


def mutate(job, item):
    path = item["path"]
    pending = False
    try:
        handles = item.get("handles")
        with (nullcontext(handles[path]) if handles else locked(item)) as (f, current):
            if handles:
                for sibling, (handle, info) in handles.items():
                    same_file(handle, sibling, info["identity"])
            before, after, offset, original, new = prepare(f, path, item["changes"], item.get("restore"))
            require(before == item.get("expected", before), "External tag change")
            if original == new:
                record(job, path, "unchanged", "Already matches")
                return "unchanged"
            intent = dict(before=before, after=after, original=current,
                          witnesses=item.get("witnesses", {}),
                          members=item.get("members", []), fields=list(item["changes"]))
            record(job, path, "pending", "Awaiting verification", intent, item.get("restores"))
            pending = True
            same_file(f, path, current["identity"])
            require(os.pread(f.fileno(), len(original), offset) == original, "Metadata changed")
            observed = write(f, path, offset, original, new, after)
            same_file(f, path, observed["identity"])
            outcome(job, path, "verified", item.get("note", "Verified"), observed)
            if handles:
                handles[path] = (f, observed)
            return "verified"
    except Exception as exc:
        if pending:
            outcome(job, path, "uncertain", describe(exc))
        else:
            record(job, path, "error", describe(exc))
        return "error"
