"""Read-only inventory. Paths crossing the API are relative to /music."""
import os
import re
import stat
import unicodedata
from contextlib import contextmanager
from pathlib import PurePosixPath as Path

from mutagen.aiff import AIFF
from mutagen.asf import ASF
from mutagen.asf._objects import StreamPropertiesObject
from mutagen.flac import FLAC
from mutagen.mp3 import MP3
from mutagen.mp4 import MP4, Atoms
from mutagen.ogg import OggPage
from mutagen.oggopus import OggOpus
from mutagen.oggvorbis import OggVorbis
from mutagen.wave import WAVE
from mutagen.wavpack import WavPack

from .preview import project

READERS = {".flac": FLAC, ".ogg": OggVorbis, ".mp3": MP3, ".mp2": MP3,
           ".wav": WAVE, ".aiff": AIFF, ".wv": WavPack, ".wma": ASF,
           ".mp4": MP4, ".m4a": MP4}
OTHER = set(".opus .spx .oga .aif .snd .ape .tak .mpc .dsf .mka .mkv .webm .aac .alac .ac3 .dts .au .m4b .dff .m4p .mpa .amr .caf .ra .tta .ofr .w64".split())
DISC = re.compile(r"(?:cd|disc|disk)[ _.-]*0*(\d+)", re.I)
FLAGS = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK


def validate(path):
    if path and (any(p in ("", ".", "..") for p in path.split("/"))
                 or "\\" in path or re.search(r"[\x00-\x1f]", path)):
        raise ValueError("Invalid relative path")
    path.encode("utf8")


@contextmanager
def directory(path):
    validate(path)
    fd = os.open("/music", FLAGS | os.O_DIRECTORY)
    try:
        for part in Path(path).parts:
            child = os.open(part, FLAGS | os.O_DIRECTORY, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def relative(path):
    return "" if str(path) == "." else str(path)


def open_track(path, *, writable=False):
    validate(path)
    p = Path(path)
    with directory(relative(p.parent)) as parent:
        fd = os.open(p.name, FLAGS | (os.O_RDWR if writable else 0), dir_fd=parent)
    if not stat.S_ISREG(os.fstat(fd).st_mode):
        os.close(fd)
        raise ValueError("Expected a regular file")
    return os.fdopen(fd, "r+b" if writable else "rb", buffering=0 if writable else -1)


def fingerprint(f):
    st = os.fstat(f.fileno())
    return st.st_size, st.st_mtime_ns, st.st_dev, st.st_ino


def safe(name):
    """Any Unicode name is fine; control characters, undecodable bytes and backslashes are not."""
    return "\\" not in name and not any(unicodedata.category(c) in ("Cc", "Cs") for c in name)


def ignored(path):
    """Non-audio entries, including the "._" metadata files macOS leaves on network shares."""
    p = Path(path)
    return p.name.startswith("._") or p.suffix.lower() not in READERS.keys() | OTHER


def selectable(tracks):
    """Drop the placeholder rows a track selection can contain."""
    result = []
    for path in tracks:
        try:
            validate(path)
        except ValueError:
            continue
        if not ignored(path):
            result.append(path)
    return result


def folders(path):
    with directory(path) as fd, os.scandir(fd) as entries:
        return sorted(str(Path(path) / e.name) for e in entries
                      if e.is_dir(follow_symlinks=False) and safe(e.name))


def scope(paths):
    mount_identity()
    result = []
    for path in sorted(set(paths)):
        with directory(path):
            pass
        if not any(not p or path.startswith(p + "/") for p in result):
            result.append(path)
    return result


def music_mount():
    with open("/proc/self/mountinfo", encoding="utf8", errors="replace") as mounts:
        return next((parts for line in mounts if (parts := line.split())[4] == "/music"), None)


def music_source():
    """Host folder behind /music, relative to its filesystem (/mnt/user/Music gives /Music)."""
    parts = music_mount()
    return parts and parts[3].replace("\\040", " ")


def mount_identity():
    # A Docker bind can be on the same device as its parent.
    parts = music_mount()
    if not parts:
        raise ValueError("Missing music mount")
    with directory("") as fd:
        info = os.fstat(fd)
        return parts[0], info.st_dev, info.st_ino


def contains(folder, path):
    return not folder or path == folder or path.startswith(folder + "/")


def unchanged(row, old):
    return (old and row.get("size") is not None
            and (row["size"], row["mtime_ns"]) == (old.get("size"), old.get("mtime_ns")))


class Unsupported(Exception):
    pass


def read_audio(f, ext):
    head = f.read(64)
    f.seek(0)
    if ext == ".opus" or (head.startswith(b"OggS") and b"OpusHead" in head):
        raise Unsupported("Opus excluded")
    if ext not in READERS:
        raise Unsupported("Unverified audio format")
    if ext == ".ogg":
        serial = None
        while True:
            page = OggPage(f)
            if serial is None:
                serial = page.serial
            if page.serial != serial or (page.last and f.read(1)):
                raise Unsupported("Ambiguous Ogg streams (possible Opus)")
            if page.last:
                break
        f.seek(0)
    if ext in (".mp4", ".m4a"):
        tracks = list(Atoms(f)[b"moov"].findall(b"trak"))
        if len(tracks) != 1:
            raise Unsupported("Ambiguous MP4 streams (possible Opus)")
        ok, data = tracks[0][b"mdia", b"minf", b"stbl", b"stsd"].read(f)
        if data[12:16] == b"Opus":
            raise Unsupported("Opus excluded")
        if not ok or data[4:8] != b"\0\0\0\1" or data[12:16] not in (b"mp4a", b"alac"):
            raise Unsupported("Unsupported MP4 codec (possible Opus)")
        f.seek(0)
    audio = READERS[ext](f)
    info = audio.info
    if isinstance(audio, MP4) and info.codec not in ("mp4a.40.2", "alac"):
        raise Unsupported("Unverified MP4 codec")
    if isinstance(audio, WAVE) and info.audio_format != 1:
        raise Unsupported("Unverified WAV codec")
    if isinstance(audio, AIFF) and head[8:12] != b"AIFF":
        raise Unsupported("Unverified AIFF codec")
    if isinstance(audio, ASF):
        # Mutagen 1.48.1 exposes only the first ASF codec in its public info.
        streams = [o.data for o in audio._header.objects if isinstance(o, StreamPropertiesObject)]
        if (len(streams) != 1 or streams[0][54:56] != b"\x61\x01"
                or not info.codec_type.startswith("Windows Media Audio")):
            raise Unsupported("Unverified or ambiguous ASF stream")
    if isinstance(audio, MP3) and (info.layer != int(ext[-1]) or info.sketchy
                                  or not head.startswith((b"ID3", b"\xff"))):
        raise Unsupported("Ambiguous MPEG stream")
    return audio


def metadata(audio):
    fields = {}
    for key, value in (audio.tags or {}).items():
        key = key.casefold().removeprefix("txxx:").removeprefix("----:com.apple.itunes:")
        if key in ("apic", "covr", "metadata_block_picture") or key.startswith("apic:"):
            continue
        if key.startswith(("replaygain_", "rva2:", "rvad", "rg_radio", "rg_audiophile")):
            values = value if isinstance(value, list) else [value]
            text = " | ".join(v.decode("utf8", "replace") if isinstance(v, bytes) else str(v)
                              for v in values)
            fields[key] = " | ".join(filter(None, (fields.get(key), text)))[:1024]
            continue
        if isinstance(value, list):
            value = value[0] if value else ""
        if isinstance(value, tuple):
            value = "/".join(map(str, value))
        if isinstance(value, bytes):
            value = value.decode("utf8", "replace")
        fields[key] = str(value).strip()[:1024]

    def get(*keys):
        return next((fields[k] for k in keys if fields.get(k)), "")

    return dict(title=get("title", "tit2", "©nam"), artist=get("artist", "tpe1", "©art", "author"),
                album=get("album", "talb", "©alb", "wm/albumtitle"),
                album_artist=get("albumartist", "album artist", "tpe2", "aart", "wm/albumartist"),
                release=get("musicbrainz_albumid", "musicbrainz album id", "musicbrainz/album id"),
                date=get("date", "year", "tdrc", "©day", "wm/year"),
                edition=get("catalognumber", "catalog number", "barcode"),
                disc=get("discnumber", "disc", "tpos", "disk", "wm/partofset"),
                track=get("tracknumber", "track", "trck", "trkn", "wm/tracknumber"),
                discs=get("disctotal", "totaldiscs"), tracks=get("tracktotal", "totaltracks"),
                tags={k: v for k, v in fields.items() if k.startswith(
                    ("replaygain_", "rva2:", "rvad", "rg_radio", "rg_audiophile"))})


def inspect(path, old=None):
    row = dict(path=path, state="ready")
    try:
        with open_track(path) as f:
            before = fingerprint(f)
            row.update(size=before[0], mtime_ns=before[1], identity=before)
            if unchanged(row, old) and old.get("measurement") and not old.get("stale") and old["state"] == "measured":
                for key in ("title", "artist", "album", "album_artist", "release", "date",
                            "edition", "disc", "track", "discs", "tracks", "tags"):
                    row[key] = old[key]
                return row
            try:
                audio = read_audio(f, Path(path).suffix.lower())
            except Unsupported as exc:
                # Read only release metadata so a known excluded member can
                # block album gain even across different directories.
                if str(exc) == "Opus excluded":
                    f.seek(0)
                    reader = MP4 if Path(path).suffix.lower() in (".mp4", ".m4a") else OggOpus
                    try:
                        info = metadata(reader(f))
                        row.update({k: info[k] for k in ("album", "album_artist", "release", "date", "edition")})
                    except Exception:
                        pass  # Still excluded even if the comments cannot be read.
                raise
            row.update(metadata(audio))
            if fingerprint(f) != before:
                raise ValueError("Changed during inspection")
    except Unsupported as exc:
        row.update(state="skipped", reason=str(exc))
    except Exception as exc:
        row.update(state="error", reason=f"Unreadable, corrupt or unsafe file ({type(exc).__name__})")
    return row


def inventory(paths, stop, progress, cache, *, recursive=True):
    pending = list(paths)
    rows = {}
    visited = set()
    while pending and not stop.is_set():
        folder = pending.pop()
        if folder in visited:
            continue
        visited.add(folder)
        progress(folder)
        try:
            with directory(folder) as fd, os.scandir(fd) as entries:
                for e in entries:
                    if stop.is_set():
                        break
                    path = str(Path(folder) / e.name)
                    folder_entry = e.is_dir(follow_symlinks=False)
                    if not folder_entry and ignored(path):
                        continue
                    if e.is_symlink() or not safe(path):
                        path = path.encode("utf8", "backslashreplace").decode()
                        rows[path] = dict(path=path, state="skipped", reason="Unsafe name or link")
                    elif folder_entry:
                        if recursive:
                            pending.append(path)
                    else:
                        rows[path] = inspect(path, cache.get(path))
        except (ValueError, OSError):
            rows[folder] = dict(path=folder, state="error", reason="Incomplete folder listing")
    return rows


def base(path):
    parent = Path(path).parent
    return parent.parent if DISC.fullmatch(parent.name) else parent


def album_key(row):
    if not row.get("album"):
        return None
    if row["release"]:
        return ("release", row["release"].casefold())
    return (relative(base(row["path"])), row["album"], row["album_artist"],
            row["date"], row["edition"])


def number(value):
    return int(value) if value.isdecimal() and len(value) < 6 else 0


def incomplete(group):
    if not group[0]["release"] and not group[0]["album_artist"]:
        if len({r["artist"] for r in group}) > 1:
            return True
    discs = {}
    totals = set()
    for row in group:
        folder = Path(row["path"]).parent
        match = DISC.fullmatch(folder.name)
        d, _, count = row["disc"].partition("/")
        if d and not number(d):
            return True
        disc = number(d) or (int(match[1]) if match else 1)
        if match and int(match[1]) != disc:
            return True
        totals.add(number(count or row["discs"]))
        discs.setdefault(disc, []).append(row)
    if len(totals) > 1 or max(totals) not in (0, len(discs)) or max(discs) != len(discs):
        return True
    for members in discs.values():
        positions = [number(m["track"].partition("/")[0]) for m in members]
        counts = {number(m["track"].partition("/")[2] or m["tracks"]) for m in members}
        if len(counts) > 1 or max(counts) not in (0, len(members)):
            return True
        if any(positions) and sorted(positions) != list(range(1, len(members) + 1)):
            return True
    return False


def track_parents(tracks):
    if not tracks:
        raise ValueError("Empty track selection")
    for path in tracks:
        validate(path)
        if Path(path).suffix.lower() not in READERS.keys() | OTHER:
            raise ValueError("Invalid track")
    return sorted({relative(Path(path).parent) for path in tracks})


def plan(paths, stop, progress, previous, cache, *, recursive=True, tracks=None):
    rows = inventory(paths, stop, progress, cache, recursive=recursive)
    selected = set(rows) if tracks is None else set(tracks)
    if tracks is not None and not stop.is_set() and not selected.issubset(rows):
        raise OSError("Selected files unavailable")
    failures = {p for p, r in rows.items() if r.get("reason") == "Incomplete folder listing"}
    unsafe = {p for p, r in rows.items() if r.get("reason") == "Unsafe name or link"}
    # A track selection is never evidence that other catalog entries disappeared.
    missing = set() if tracks is not None else {
        p for p in previous if p not in selected
        and any(contains(folder, p) for folder in paths)
        and not any(contains(folder, p) for folder in failures | unsafe)
    }
    if "" in paths and not selected and previous:
        # Empty bind sources are indistinguishable from unavailable NAS storage.
        raise OSError("Empty music root; previous catalog retained")
    if stop.is_set():
        return [], {}, set()
    # Expand only adjacent disc directories for a selected disc.
    blocked = set()
    expanded = set()
    for path in paths:
        if not DISC.fullmatch(Path(path).name) or stop.is_set():
            continue
        parent = Path(path).parent
        if parent in expanded:
            continue
        expanded.add(parent)
        try:
            siblings = []
            with directory(relative(parent)) as fd, os.scandir(fd) as entries:
                for entry in entries:
                    sibling = str(parent / entry.name)
                    if DISC.fullmatch(entry.name) and sibling not in paths:
                        if entry.is_dir(follow_symlinks=False):
                            siblings.append(sibling)
                        else:
                            blocked.add(parent)
            rows.update(inventory(siblings, stop, progress, cache))
        except OSError:
            blocked.add(parent)

    # Release IDs may span non-adjacent folders. Only inspect the previously
    # known release directories, never unrelated descendants or a wider tree.
    # A moved or retagged track can be the last selected member of its old
    # release. Reconcile the remaining known members even in that case.
    affected = set()
    for path in missing | (selected & previous.keys()):
        key = album_key(previous[path])
        if key and (path in missing or key != album_key(rows[path])):
            affected.add(key)
    wanted = {album_key(r) for r in rows.values() if r.get("album")} | affected
    known = {}
    extra = set()
    for path, old in previous.items():
        key = album_key(old)
        if not key or key not in wanted or path in selected or path in missing:
            continue
        known.setdefault(key, set()).add(path)
        if path not in rows:
            extra.add(relative(Path(path).parent))
    for path, row in inventory(extra, stop, progress, cache, recursive=False).items():
        rows.setdefault(path, row)

    groups = {}
    identities = {}
    excluded = set()
    for row in rows.values():
        path = row["path"]
        row["selected"] = path in selected
        if row["state"] != "ready":
            blocked.add(base(path))
            excluded.add(album_key(row))
            excluded.add(album_key(previous.get(path, {})))
            if row["reason"] == "Incomplete folder listing":
                blocked.add(Path(path))
                if DISC.fullmatch(Path(path).name):
                    blocked.add(Path(path).parent)
        elif key := album_key(row):
            groups.setdefault(key, []).append(row)
            identities.setdefault((base(path), row["album"]), set()).add(key)

    work = []
    for path in sorted(selected):
        row = rows[path]
        if row["state"] != "ready" or not album_key(row):
            work.append(([row], False))
    for key, group in groups.items():
        chosen = [r for r in group if r["selected"]]
        if not chosen and key not in affected:
            continue
        parents = {base(r["path"]) for r in group}
        nearby = set().union(*(identities.get((parent, group[0]["album"]), set()) for parent in parents))
        # Distinct known editions may share artist, title and directory.
        ambiguous = any(k != key and not distinct(key, k) for k in nearby)
        if known.get(key, set()).difference(r["path"] for r in group):
            ambiguous = True
        if key in excluded or blocked & parents or ambiguous or incomplete(group):
            for row in chosen:
                row["deferred"] = "Incomplete or ambiguous album membership"
                work.append(([row], False))
        else:
            work.append((sorted(group, key=lambda r: r["path"]), True))
    return work, rows, missing


def distinct(left, right):
    if len(left) == 2 or len(right) == 2:
        return len(left) == len(right)
    return any(a and b and a != b for a, b in zip(left[2:], right[2:]))


def confirmed_missing(paths, missing, mount, previous):
    """Recheck absence without following links just before committing removals."""
    if mount_identity() != mount:
        raise OSError("Music mount changed")
    for folder in paths:
        with directory(folder):
            pass
    absent = set()
    for path in missing:
        reason = previous[path].get("reason")
        # The listing no longer reports these, even where the entry is still on disk.
        if reason != "Incomplete folder listing" and (reason == "Unsafe name or link" or ignored(path)):
            absent.add(path)
            continue
        try:
            with directory(relative(Path(path).parent)) as fd:
                st = os.stat(Path(path).name, dir_fd=fd, follow_symlinks=False)
            # A directory-level diagnostic is resolved by a successful
            # listing, even though the directory itself still exists.
            if (previous[path].get("reason") == "Incomplete folder listing"
                    and stat.S_ISDIR(st.st_mode)):
                with directory(path):
                    absent.add(path)
        except FileNotFoundError:
            absent.add(path)
        except (ValueError, OSError):
            continue
    return absent


def invalidations(groups, observed, previous, missing):
    """Track freshness is individual; album freshness is shared by all members."""
    stale = set(missing)
    albums = set()
    for path, current in observed.items():
        if current.get("reason") in ("Incomplete folder listing", "Unsafe name or link"):
            stale.update(p for p in previous if contains(path, p))
        old = previous.get(path)
        if old and (not unchanged(current, old) or current["state"] != "ready"):
            stale.add(path)
    for path in stale:
        albums.update(previous[path].get("members", []))
    for group, complete in groups:
        members = [r["path"] for r in group] if complete else []
        for row in group:
            old_members = previous.get(row["path"], {}).get("members", [])
            if old_members != members:
                albums.update(old_members)
    return stale, albums


def for_profile(groups, profile):
    """Keep disabled members in the inventory, never measure a partial album."""
    for group, album in groups:
        disabled = [r for r in group if r["state"] == "ready"
                    and Path(r["path"]).suffix.lower() not in profile["formats"]]
        if not disabled and (not album or profile["album"]):
            yield group, album
            continue
        for row in group:
            if not row["selected"]:
                continue
            if row in disabled:
                row.update(state="skipped", reason="Format disabled by profile")
            elif album and profile["album"]:
                row["deferred"] = "Album member disabled by profile"
            yield [row], False


def reusable(group, album, cache, profile):
    """Saved results answer this profile, without checking the files again."""
    members = [r["path"] for r in group]
    for row in group:
        old = cache.get(row["path"])
        if not (unchanged(row, old) and old.get("measurement") and not old.get("stale")):
            return False
        if album and (old.get("album_stale") or old.get("members") != members
                      or not old.get("album_measurement")):
            return False
        if not project(old["measurement"], profile)["exact"]:
            return False
        if album and not project(old["album_measurement"], profile)["exact"]:
            return False
    return True


def reuse(group, album, cache, profile):
    if not reusable(group, album, cache, profile):
        return False
    members = [r["path"] for r in group]
    for row in group:
        try:
            with open_track(row["path"]) as current:
                if fingerprint(current) != row["identity"]:
                    return False
        except (ValueError, OSError):
            return False
    for row in group:
        old = cache[row["path"]]
        row.update(state="measured", reused=True, measurement=project(old["measurement"], profile),
                   measured_job=old.get("measured_job", old["job"]))
        if album:
            row.update(members=members, album_measurement=project(old["album_measurement"], profile))
    return True
