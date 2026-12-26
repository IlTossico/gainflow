"""Strict rsgain Custom Mode boundary."""
import os
import re
import subprocess
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path

from .catalog import fingerprint, open_track

HEADER = "Filename\tLoudness (LUFS)\tGain (dB)\tPeak\t Peak (dB)\tPeak Type\tClipping Adjustment?"
COMMAND = ["rsgain", "custom", "-s", "s", "-m", "0", "-O"]


class Cancelled(Exception):
    pass


def parse(output, names, album):
    lines = output.decode().removesuffix("\n").split("\n")
    expected = names + (["Album"] if album else [])
    if lines[0] != HEADER or len(lines) != len(expected) + 1:
        raise ValueError("Incomplete rsgain output")
    results = []
    for i, name in enumerate(expected):
        label, loudness, gain, peak, db, method, limited = lines[i+1].split("\t")
        if label != name or method != "Sample" or limited not in ("Y", "N"):
            raise ValueError("Unexpected rsgain row")
        if not re.fullmatch(r"\d+\.\d{6}", peak):
            raise ValueError("Invalid peak")
        silent = loudness in ("-∞", "-inf")
        if db in ("-∞", "-inf") and float(peak) != 0:
            raise ValueError("Inconsistent peak")
        if silent and i == len(names) and gain == "inf":
            results.append(None)
            continue
        for value in [gain] + ([] if silent else [loudness]) + ([] if db in ("-∞", "-inf") else [db]):
            if not re.fullmatch(r"-?\d{1,5}\.\d{2}", value):
                raise ValueError("Invalid measurement")
        results.append(dict(lufs=None if silent else float(loudness), gain=float(gain),
                            peak=float(peak), peak_db=None if db in ("-∞", "-inf") else float(db),
                            limited=limited == "Y"))
    return results


def reported(err):
    """First rsgain message, without colours, symbols and temporary paths."""
    text = re.sub(r"\x1b\[[0-9;]*m", "", err.decode("utf8", "replace"))
    lines = [re.sub(r"^\[.\]\s*", "", line.strip()) for line in text.splitlines()]
    message = next((line for line in lines if line), "decoding error or warning")
    return re.sub(r"/\S*/", "", message)[:200]


EXPLAINED = {
    "Audio decode failed": "Part of this file could not be decoded: it may be damaged or contain data that is not audio",
    "Corrupt audio packet": "This file contains damaged audio data",
    "Incomplete audio stream": "The audio ends early or its declared length is wrong: the file may be incomplete",
}


def explain(path, message):
    """Say what the user can check, keeping the rsgain message at the end."""
    message = message.removeprefix("rsgain: ")
    if message not in EXPLAINED:
        return message
    text = EXPLAINED[message]
    if message == "Audio decode failed" and Path(path).suffix.lower() in (".mp2", ".mp3"):
        try:
            with open_track(path) as f:
                f.seek(max(0, os.fstat(f.fileno()).st_size - 160))
                end = f.read()
        except (OSError, ValueError):
            end = b""
        # The decoder reads these trailing tags as audio.
        extra = ("an APE tag" if end[-32:-24] == b"APETAGEX" else
                 "a Lyrics3 tag" if b"LYRICS200" in (end[-9:], end[-137:-128]) else None)
        if extra:
            text = f"This file has {extra} after the audio, which cannot be read. The music itself may be fine"
    return f"{text} (rsgain: {message})"


def scan(paths, files, names, album, stop, target, clipping):
    args = COMMAND + ["-l", str(target), "-c", clipping] + (["-a"] if album else []) + ["--", *paths]
    with subprocess.Popen(args, pass_fds=[f.fileno() for f in files],
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE) as proc:
        deadline = time.monotonic() + 1800
        try:
            while True:
                if stop.is_set():
                    raise Cancelled
                if time.monotonic() > deadline:
                    raise ValueError("rsgain timeout")
                try:
                    out, err = proc.communicate(timeout=0.25)
                    break
                except subprocess.TimeoutExpired:
                    continue
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.communicate()
    if proc.returncode or err.strip():
        raise ValueError(f"rsgain: {reported(err)}")
    return parse(out, names, album)


def measure(group, album, stop, profile):
    names = [Path(row["path"]).name for row in group]
    with ExitStack() as stack:
        # Keep each verified inode open. The CLI needs a suffix and the original
        # basename for its format detection and positional TSV validation.
        root = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        files, paths = [], []
        for i, row in enumerate(group):
            if stop.is_set():
                raise Cancelled
            f = stack.enter_context(open_track(row["path"]))
            if fingerprint(f) != row["identity"]:
                raise ValueError("Changed before measurement")
            files.append(f)
            alias = root / str(i) / names[i]
            alias.parent.mkdir()
            alias.symlink_to(f"/proc/self/fd/{f.fileno()}")
            paths.append(str(alias))
        target = profile["target"]
        results = scan(paths, files, names, album, stop, target, "a")
        # Native adjustment flags remain authoritative even when the displayed
        # gain rounds to the same number on both sides of the clipping limit.
        raw = results
        prevent = profile["clipping"] == "prevent"
        if not prevent and any(m and m["limited"] for m in results):
            raw = scan(paths, files, names, album, stop, target, "n")
        for item, original in zip(results, raw):
            if item is None and original is None:
                continue
            if not item or not original or any(item[k] != original[k] for k in ("peak", "lufs")):
                raise ValueError("Inconsistent rsgain measurements")
            risk = item["limited"]
            item.update(target=target, risk=risk, protected_gain=item["gain"],
                        raw_gain=None if risk and prevent else original["gain"],
                        limited=risk and prevent, gain=original["gain"])
        for row in group:
            with open_track(row["path"]) as current:
                if fingerprint(current) != row["identity"]:
                    raise ValueError("Changed during measurement")
        for row, track in zip(group, results):
            row.update(state="measured", measurement=track)
            if album:
                if results[-1] is None:
                    row["deferred"] = "No finite album gain"
                else:
                    row.update(album_measurement=results[-1], members=[r["path"] for r in group])


def analyze(group, album, stop, profile):
    try:
        measure(group, album, stop, profile)
    except (OSError, ValueError) as exc:
        if album:
            for row in group:
                if row["selected"]:
                    row["deferred"] = "Album analysis failed"
                    yield from analyze([row], False, stop, profile)
            return
        group[0].update(state="error", reason=explain(group[0]["path"], str(exc)) if isinstance(exc, ValueError)
                        else "File or engine unavailable")
    yield group
