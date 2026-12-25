"""Fixed-size metadata edits. No file resizing, audio copying or tag-wide saves."""
import os
from base64 import b64decode, b64encode
from io import BytesIO
from pathlib import PurePosixPath

from mutagen.flac import VCFLACDict
from mutagen.id3 import ID3, TXXX
from mutagen.id3._util import BitPaddedInt

from . import catalog

# Written by other programs, never by Gainflow: kept untouched like any other tag.
INFORMATIVE = {"replaygain_reference_loudness", "replaygain_track_range", "replaygain_album_range"}
FIELDS = {f"replaygain_{scope}_{value}" for scope in ("track", "album") for value in ("gain", "peak")}
LIMIT = 32 * 1024 * 1024
WRITABLE = {".flac", ".mp2", ".mp3", ".wav", ".aiff"}


class Unsafe(ValueError):
    pass


def require(condition, reason):
    if not condition:
        raise Unsafe(reason)


def writable(path, formats):
    ext = PurePosixPath(path).suffix.lower()
    return ext in WRITABLE and ext in formats


def read(f, count):
    require(0 <= count <= LIMIT, "Metadata too large")
    data = f.read(count)
    require(len(data) == count, "Truncated metadata")
    return data


def field(name):
    key = name.casefold()
    if key in FIELDS:
        return key
    if key in INFORMATIVE:
        return None
    require(not key.startswith(("replaygain", "r128_", "rg_radio", "rg_audiophile")),
            "Other gain fields need manual review")


def flac(f):
    start = 0
    head = read(f, 10)
    if head[:3] == b"ID3":
        # Some taggers put an ID3v2 tag before the FLAC stream. Leave it untouched.
        require(BitPaddedInt.has_valid_padding(head[6:]), "Invalid ID3 boundary")
        data = read(f, int(BitPaddedInt(head[6:])))
        require(b"replaygain" not in data.replace(b"\0", b"").lower(), "Conflicting gain fields in leading ID3 tag")
        start = f.tell()
    f.seek(start)
    require(read(f, 4) == b"fLaC", "Not native FLAC")
    blocks = []
    while True:
        header = read(f, 4)
        kind = header[0] & 127
        size = int.from_bytes(header[1:], "big")
        require(f.tell() + size <= LIMIT and len(blocks) < 1024, "Oversized FLAC metadata")
        blocks.append((kind, read(f, size)))
        if header[0] & 128:
            break
    types = [k for k, _ in blocks]
    require(types[0] == 0 and len(blocks[0][1]) == 34 and types.count(0) == 1
            and types.count(4) == 1 and types.count(1) == 1 and types[-1] == 1,
            "Need one FLAC comment and trailing padding block")
    require(not any(blocks[-1][1]) and read(f, 2)[0] == 255, "Unexpected FLAC layout")
    index = types.index(4)
    raw = blocks[index][1]
    tags = VCFLACDict(raw, errors="strict")
    require(tags.write() == raw, "Lossy Vorbis comment conversion")
    entries = [(field(key), [key, value]) for key, value in tags]
    offset = start + 4 + sum(4 + len(data) for _, data in blocks[:index])

    def render(items):
        tags.clear()
        tags.extend(tuple(pair) for pair in items)
        data = tags.write()
        padding = len(blocks[-1][1]) + len(raw) - len(data)
        require(0 <= padding < 2**24 and len(data) < 2**24, "Insufficient FLAC padding")
        middle = b"".join(bytes([k]) + len(v).to_bytes(3, "big") + v for k, v in blocks[index+1:-1])
        return (b"\x04" + len(data).to_bytes(3, "big") + data + middle
                + b"\x81" + padding.to_bytes(3, "big") + bytes(padding))

    return offset, entries, render, lambda k, v: [k.upper(), v]


def id3_offset(f, ext):
    if ext in (".mp2", ".mp3"):
        return 0, None
    header = read(f, 12)
    order = "little" if ext == ".wav" else "big"
    expected = b"RIFFWAVE" if ext == ".wav" else b"FORMAIFF"
    require(header[:4] + header[8:] == expected, "Unsupported audio container")
    end = int.from_bytes(header[4:8], order) + 8
    require(end == os.fstat(f.fileno()).st_size, "Ambiguous container size")
    found = []
    while f.tell() < end:
        name, size = read(f, 4), int.from_bytes(read(f, 4), order)
        if name.lower() == b"id3 ":
            found.append((f.tell(), size))
        f.seek(size + size % 2, 1)
    require(f.tell() == end and len(found) == 1, "Need one existing ID3 chunk")
    return found[0]


def id3(f, ext):
    offset, chunk_size = id3_offset(f, ext)
    f.seek(offset)
    head = read(f, 10)
    version = head[3]
    require(head[:3] == b"ID3" and version in (3, 4) and head[4:6] == b"\0\0"
            and BitPaddedInt.has_valid_padding(head[6:]), "Need plain ID3v2.3 or v2.4")
    size = int(BitPaddedInt(head[6:]))
    require(chunk_size is None or size + 10 <= chunk_size, "Invalid ID3 boundary")
    data = read(f, size)
    if chunk_size is None:
        require(read(f, 1) == b"\xff", "Unclear MPEG audio boundary")
        f.seek(max(0, os.fstat(f.fileno()).st_size - 256))
        require(b"APETAGEX" not in f.read(), "Conflicting trailing APE tag")
    tags = ID3(BytesIO(head + data), translate=False, load_v1=False)
    require(not tags.unknown_frames, "Unknown ID3 frames")
    entries = []
    pos = 0
    while pos < size and data[pos]:
        h = data[pos:pos+10]
        require(len(h) == 10 and h[8:] == b"\0\0" and h[:4] not in (b"RVAD", b"RVA2", b"RVA ", b"RGAD"),
                "Unsupported ID3 flags or legacy volume fields")
        if version == 4:
            require(BitPaddedInt.has_valid_padding(h[4:8]), "Invalid ID3 frame size")
        n = int(BitPaddedInt(h[4:8])) if version == 4 else int.from_bytes(h[4:8], "big")
        require(n > 0 and pos + 10 + n <= size, "Invalid ID3 frame")
        frame = data[pos:pos+10+n]
        key = None
        if h[:4] == b"TXXX":
            single = ID3(BytesIO(head[:6] + BitPaddedInt.to_str(len(frame)) + frame),
                         translate=False, load_v1=False).getall("TXXX")
            require(len(single) == 1, "Ambiguous ID3 text")
            key = field(single[0].desc)
        entries.append((key, b64encode(frame).decode() if key else frame))
        pos += len(frame)
    require(not any(data[pos:]) and len(entries) == len(tags), "Ambiguous ID3 layout")

    def render(items):
        body = b"".join(b64decode(v, validate=True) if isinstance(v, str) else v for v in items)
        require(len(body) <= size, "Insufficient ID3 padding")
        return body.ljust(size, b"\0")

    def encode(key, value):
        out = BytesIO()
        tag = ID3()
        tag.add(TXXX(encoding=0, desc=key.upper(), text=[value]))
        tag.save(out, v2_version=version, padding=lambda _: 0)
        return b64encode(out.getvalue()[10:]).decode()

    return offset + 10, entries, render, encode


def readable(entries):
    """Plain text of a saved field: FLAC [key, value] pairs or base64 ID3 TXXX frames."""
    values = []
    for _, value in entries:
        if isinstance(value, str):
            frame = b64decode(value)
            tag = ID3(BytesIO(b"ID3\4\0\0" + BitPaddedInt.to_str(len(frame)) + frame),
                      translate=False, load_v1=False)
            values.extend(str(text) for item in tag.getall("TXXX") for text in item.text)
        else:
            values.append(value[1])
    return ", ".join(values) or None


def prepare(f, path, changes=None, restore=None):
    """Preserve raw ordering, casing, multiplicity and missing fields."""
    ext = PurePosixPath(path).suffix.lower()
    require(ext in WRITABLE, "Read-only format")
    f.seek(0)
    offset, entries, render, encode = flac(f) if ext == ".flac" else id3(f, ext)
    before = {key: [] for key in FIELDS}
    for pos, (key, value) in enumerate(entries):
        if key:
            before[key].append([pos, value])
    original = render([v for _, v in entries])
    f.seek(offset)
    require(read(f, len(original)) == original, "Metadata would not round trip")
    if restore is not None:
        items = [value for key, value in entries if not key]
        for pos, key, value in sorted((i, k, v) for k, values in restore.items() for i, v in values):
            require(key in FIELDS and pos <= len(items), "Invalid restore record")
            items.insert(pos, value)
        expected = restore
    else:
        changes = changes or {}
        require(changes.keys() <= FIELDS, "Unsupported field")
        updated = [(k, v) for k, v in entries if k not in changes]
        for k, value in changes.items():
            if value is not None:
                updated.append((k, encode(k, value)))
        expected = {key: [] for key in FIELDS}
        for pos, (key, value) in enumerate(updated):
            if key:
                expected[key].append([pos, value])
        items = [v for k, v in updated]
    new = render(items)
    require(len(original) == len(new), "Cannot preserve audio offsets")
    return before, expected, offset, original, new


def observe(f, path):
    f.seek(0)
    audio = catalog.read_audio(f, PurePosixPath(path).suffix.lower())
    size, mtime, dev, ino = catalog.fingerprint(f)
    return dict(size=size, mtime_ns=mtime, identity=[size, mtime, dev, ino],
                tags=catalog.metadata(audio)["tags"])


def write(f, path, offset, original, new, expected):
    # Skip identical prefix and suffix (notably large unused padding).
    start = next(i for i, pair in enumerate(zip(original, new)) if pair[0] != pair[1])
    end = len(new)
    while end > start and original[end-1] == new[end-1]:
        end -= 1
    require(os.pwrite(f.fileno(), new[start:end], offset + start) == end - start, "Short metadata write")
    os.fsync(f.fileno())
    require(os.pread(f.fileno(), len(new), offset) == new, "Metadata readback mismatch")
    require(prepare(f, path)[0] == expected, "ReplayGain readback mismatch")
    return observe(f, path)
