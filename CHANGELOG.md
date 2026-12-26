# Changelog

## v0.1.0 (2026-12-26)

First release.

### Analysis

- Track and album loudness (LUFS), sample peak and gain, measured with rsgain 3.8.
- Analysis of FLAC, MP2, MP3, WAV, AIFF, Ogg Vorbis, WavPack, WMA and M4A/MP4 (AAC-LC, ALAC). Opus is excluded.
- Incremental scans that reuse valid results, and full scans that measure everything again.
- Album grouping by MusicBrainz release ID or by tags and folders, including multidisc albums.
- Parallel analysis with a configurable number of threads, live progress, estimated time left and cancellation.
- Errors that explain the likely cause, and a plain reason when album gain is skipped.

### Library

- Folder tree and track selection, search, status filters, configurable columns and CSV export.
- Tag preview comparing current and proposed values before writing.

### Profiles

- Built-in ReplayGain 2.0, Spotify (Normal, Quiet, Loud) and Apple Music profiles; create, edit, duplicate and delete your own.
- Target loudness, track and album gain, enabled formats and clipping handling (prevent, allow or exclude) for each profile.

### ReplayGain tags

- Apply gain from saved results, analyze and apply in one step, or remove gain, always after confirmation.
- Tag writing for FLAC, MP2, MP3, WAV and AIFF on verified file layouts. Audio, artwork and other tags are left untouched.
- Every write is read back and verified. Files changed outside Gainflow after the review are not overwritten.

### History and restore

- Job history with per-file results, previous and new tag values, and file search.
- Restore of previous tag values, newest change first, with album tags restored together.
- Interrupted writes are detected and reported after a restart.

### Automations

- Daily, weekly or monthly incremental scans in local time, with optional tag writing.
- Event log that includes skipped and overlapping runs.

### Dashboard

- Loudness and gain distribution, library health, analysis and tag coverage, audio formats, next automation and latest operations.

### Settings and interface

- Global formats and analysis threads, clearing of saved analysis and library replacement, with a prompt when the music folder changes.
- Light and dark themes, collapsible sidebar and in-page help.
- Sign-in page with one user and a required password, and a 30-day session renewed on use.

### Installation

- Ready-made Docker image for Linux x86_64 on GitHub Container Registry, with a companion source image.
- Compose file and instructions for Unraid, with configurable user, group, port and time zone.
