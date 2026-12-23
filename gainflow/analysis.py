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
COMMAND = ["rsgain", "custom", "-s", "s", "-l", "-18", "-c", "a", "-m", "0", "-O"]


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


def measure(group, album, stop):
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
        args = COMMAND + (["-a"] if album else []) + ["--", *paths]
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
            raise ValueError("rsgain reported a decoding error or warning")
        results = parse(out, names, album)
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


def analyze(group, album, stop):
    try:
        measure(group, album, stop)
    except (OSError, ValueError) as exc:
        if album:
            for row in group:
                if row["selected"]:
                    row["deferred"] = "Album analysis failed"
                    yield from analyze([row], False, stop)
            return
        group[0].update(state="error", reason=str(exc) if isinstance(exc, ValueError)
                        else "File or engine unavailable")
    yield group
