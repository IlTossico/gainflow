"""Pure, read-only projections over catalog measurements."""
from decimal import Decimal, InvalidOperation
from pathlib import PurePosixPath


def native_values(m):
    """Include T03 rows, all measured with the -18 prevent preset."""
    risk = m.get("risk", m["limited"])
    return dict(risk=risk, protected_gain=m.get("protected_gain", m["gain"]),
                raw_gain=m.get("raw_gain", None if risk else m["gain"]))


def remember_targets(row, old):
    # Keep at most one pair of native gains per supported integer target.
    # A track may be unchanged even when its album membership changed.
    for field in ("measurement", "album_measurement"):
        before, now = old.get(field), row.get(field)
        if not before or not now or row.get("reused"):
            continue
        if field == "album_measurement" and (old["album_stale"] or old.get("members") != row.get("members")):
            continue
        if any(before[k] != now[k] for k in ("peak", "lufs", "peak_db")):
            continue
        values = before.get("targets", {}).copy()
        values[str(before.get("target", -18))] = native_values(before)
        now["targets"] = values


def project(m, profile):
    """Use exact native outputs where available, label estimates otherwise."""
    target = profile["target"]
    prevent = profile["clipping"] == "prevent"
    saved_target = m.get("target", -18)
    values = m.get("targets", {}).copy()
    values[str(saved_target)] = native_values(m)
    exact = str(target) in values or m["lufs"] is None
    native = values.get(str(target), values[str(saved_target)])
    risk, protected, raw = native["risk"], native["protected_gain"], native["raw_gain"]
    if not exact:
        # Rounded LUFS and peak dB each introduce up to 0.005 dB uncertainty.
        raw = round(target - m["lufs"], 2)
        peak = m["peak_db"]
        margin = raw + peak if peak is not None else -float("inf")
        risk = None if abs(margin) <= 0.011 else margin > 0
        protected = min(raw, -peak) if peak is not None else raw
    elif raw is None and not prevent:
        exact = False
        raw = round(target - m["lufs"], 2) if m["lufs"] is not None else 0
    return dict(m, target=target, targets=values, protected_gain=protected, raw_gain=raw,
                gain=protected if prevent else raw, risk=risk,
                limited=prevent and risk is True, exact=exact)


def compare(tags, proposals, prefix, m):
    for field in ("gain", "peak"):
        key = f"replaygain_{prefix}_{field}"
        new = f'{m[field]:+.2f} dB' if field == "gain" else f'{m[field]:.6f}'
        state = "absent"
        if key in tags:
            old = tags[key].strip()
            if field == "gain" and old.lower().endswith("db"):
                old = old[:-2].strip()
            try:
                state = "same" if Decimal(old) == Decimal(str(m[field])) else "replace"
            except InvalidOperation:
                state = "replace"
        proposals[key] = {"value": new, "change": state}


def preview(rows, profile, folders=None, *, selection=None):
    """Album values require a complete, in-scope group from one measurement."""
    index = {}
    for row in rows:
        path = row["path"]
        selected = row["selected"] if not folders else any(
            not folder or path.startswith(folder + "/") for folder in folders)
        if selection is not None:
            selected = path in selection
        p = dict(selected=selected, proposals={}, reasons=[], needs_scan=False,
                 excluded=False, risk=False, limited=False)
        row["preview"] = p
        index[path] = row
        if not selected:
            p["reasons"].append("Outside selection")
        if PurePosixPath(path).suffix.lower() not in profile["formats"]:
            p["reasons"].append("Format disabled or unsupported")
            continue
        if row.get("stale") or not row.get("measurement") or row["state"] == "error":
            p["reasons"].append("Scan required" if row.get("measurement") else "No valid measurement")
            p["needs_scan"] = True
            continue
        track = project(row["measurement"], profile)
        p["track"] = track
        if not selected:
            continue
        relevant = profile["track"] or bool(row.get("album"))
        p["needs_scan"] = not track["exact"] and relevant
        p["risk"] = track["risk"] is True and relevant and (profile["track"] or profile["clipping"] == "exclude")
        p["excluded"] = profile["clipping"] == "exclude" and p["risk"]
        if p["excluded"]:
            p["reasons"].append("Excluded: track clipping risk")
        elif profile["track"]:
            p["limited"] = track["limited"]
            if track["exact"]:
                compare(row["tags"], p["proposals"], "track", track)

    if not profile["album"]:
        return
    for row in rows:
        p = row["preview"]
        if not p["selected"] or "track" not in p:
            continue
        if not row.get("album"):
            if not profile["track"]:
                p["reasons"].append("Independent track: no album gain")
            continue
        if (row.get("album_stale") or row.get("deferred") not in (None, "Album member disabled by profile")
                or not row.get("album_measurement")):
            p["album_deferred"] = True
            p["reasons"].append("Album deferred: incomplete or unavailable")
            continue
        album = project(row["album_measurement"], profile)
        p["album"] = album
        p["needs_scan"] |= not album["exact"]
        p["album_risk"] = album["risk"] is True
        members = [index.get(path) for path in row["members"]]
        reason = None
        if any(not r or "track" not in r["preview"] or r.get("job") != row.get("job")
               or r.get("album_stale") or r.get("members") != row["members"] for r in members):
            reason = "incomplete, stale or disabled member"
        elif any(not r["preview"]["selected"] for r in members):
            reason = "select the complete album"
        elif profile["clipping"] == "exclude" and (
                album["risk"] or any(r["preview"]["excluded"] for r in members)):
            reason = "clipping risk"
        elif not album["exact"] or any(r["preview"]["needs_scan"] for r in members):
            reason = "scan required"
        if reason:
            p["album_deferred"] = True
            p["reasons"].append("Album deferred: " + reason)
        else:
            p["limited"] |= album["limited"]
            compare(row["tags"], p["proposals"], "album", album)
