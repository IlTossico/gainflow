# Gainflow

Gainflow measures track and album loudness and manages ReplayGain tags for a local music library. Compatible players use these tags to adjust playback volume. Gainflow does not normalize audio samples, convert files, move them or rename them.

**v0.1.0 is unreleased.** This is a personal project for private use on a trusted network. There is no authentication or public-facing security. Anyone who can reach the app can change tags and delete rollback history. Never expose it directly to the internet.

## Local installation

Use Docker Compose on Linux x86_64. Start with two existing, separate disposable directories outside the build context. Example .env next to compose.yaml

```dotenv
MUSIC_DIR="/mnt/user/gainflow-test/music"
CONFIG_DIR="/mnt/user/gainflow-test/config"
GAINFLOW_PORT=127.0.0.1:8472
GAINFLOW_USER=10001:10001
TZ=Europe/Rome
```

Only `MUSIC_DIR` is required. Verify both host paths **before starting**. Docker Desktop may create a missing source directory even with automatic creation disabled. The app cannot reliably identify a different collection mounted at the same path.

- Use separate, non-overlapping directories without links between them. Music mounts read/write at `/music`. Keep `/config` on writable local storage, never SMB/NFS. Its default host path is `/mnt/user/appdata/gainflow` on Unraid.
- The default non-root UID:GID is `10001:10001`. It needs directory traversal, music read access, write access to files being tagged and permission to create and update files in config. Choose a suitable numeric identity. Avoid recursive permission changes.
- The default host port is 8472 on all interfaces. The example limits access to this computer. For a trusted LAN, bind the NAS's private IP and chosen port instead. Restrict access at the firewall.
- Compose mounts `/etc/localtime` read-only. Optional `TZ` overrides it. Substitute your IANA zone for the example, especially when Docker runs in a VM. Remove the localtime bind if unavailable. Check the displayed server time in Automations before enabling schedules.

Run `docker compose config` to check resolved paths and ports, then `docker compose up --build -d` from the repository. Building needs network access. Open http://127.0.0.1:8472 for the example. Save a theme in Settings, run `docker compose restart` and reload to check persistence. Inspect `docker compose logs` for startup failures. Stop with `docker compose down`. Back up the entire config directory while stopped before upgrades and maintain independent music backups.

One container runs one Uvicorn worker with FastAPI, SQLAlchemy, SQLite, Alembic and APScheduler. Startup migrates the database before serving requests. A patched rsgain 3.8 measures files in read-only Custom Mode. Mutagen and format-specific checks support selective metadata changes. Vanilla JavaScript, Tabler, Tabulator, Wunderbaum, Chart.js, Lucide and JetBrains Mono are served locally. No external runtime service is required.

## Using Gainflow

1. In **Library**, check folders or the entire library. **Scan** measures new, changed and unmeasured tracks. **Full scan** forces fresh measurements after confirmation. Neither writes music. Recheck files after changes by another editor.
2. Select or duplicate a **Profile**. The initial targets are ReplayGain 2.0 (−18 LUFS), Spotify Normal (−14), Quiet (−19), Loud (−11) and Apple Music (approximately −16). These are illustrative targets, not platform emulations or endorsements. Choose an integer from −30 to −5 LUFS. Editing a profile starts no work.
3. Use **Preview tags** to compare proposed and existing values. Checked tracks take precedence over folders, then saved scan selections. Gain is in dB and sample peaks are linear. Rounded measurements can make a new target approximate (≈). Scan with that profile to obtain exact proposals. **Dashboard** reports the arithmetic mean of finite track measurements, range, distribution, clipping and latest operation.
4. Back up your music. **Analyze and Apply** scans checked folders and writes eligible tags in one confirmed job. Alternatively, filter and sort results, check tracks and confirm **Apply selected** or **Remove selected tags**. Checked tracks hidden by filters remain selected. Apply replaces conflicting values and adds missing ones. CSV includes all matches, even off screen. Risky text gets an apostrophe prefix that spreadsheet software may strip on re-save.
5. In **Settings**, choose the shared theme, enabled formats and analysis concurrency (1–32, default 1). Higher values run more independent measurement groups and use more CPU, memory and file descriptors. Both the profile and global settings must enable a format. A running job keeps its original options.

Track Gain adjusts songs independently. Album Gain preserves relative loudness across a release. Both are enabled by default. Album grouping uses MusicBrainz release IDs where available, metadata and directory structure including disc folders. Tracks without an album remain independent. Known related members can be measured outside the selection. Incomplete, ambiguous or partly selected groups can defer album changes. Select the complete album explicitly to update it. Distant members outside known or inspected folders may go undetected.

Clipping prevention limits gain at a 0 dB sample peak. Allow retains the target gain despite risk. Exclude skips at-risk tracks and defers affected album tags. Actual playback depends on the player.

## Formats and recovery

| Files | Analysis | Tag operations |
|---|---|---|
| Native FLAC | Yes | Compatible Vorbis comments with sufficient padding |
| MP2, MP3, PCM WAV, AIFF | Yes | Existing plain ID3v2.3 or v2.4 with sufficient padding |
| Ogg Vorbis, WavPack, WMA v2, AAC-LC or ALAC in M4A/MP4 | Supported layouts only | Read-only |
| Opus, including Opus inside other containers | Unsupported | Never modified in v0.1.0 |

Unverified codecs, ambiguous streams, conflicting legacy tags or insufficient space can prevent operations. Only eligible ReplayGain track/album gain and peak fields are changed. Inspect skips and errors. The app checks paths, fingerprints and tags, records prior values or absence before writing, and reads back changes. Same-size replacements preserving modification time may escape detection. Avoid concurrent external edits.

One job runs at a time. Progress reconnects across pages and browser sessions. Cancel stops further work at a safe point. Completed writes remain. Album writes are not atomic. After interruption, inspect uncertain files and rescan. Destructive work is never replayed automatically.

**Automations** run daily, weekly or monthly at server local time using the current profile and incremental scans. Automatic writes require explicit opt-in. Missing dates and clock times are skipped. A repeated hour runs only at its earlier occurrence. Overlaps, downtime and dispatch delays over one second are not caught up. Reassign or delete all referencing schedules, including disabled ones, before deleting a profile.

**History** retains job snapshots, per-file outcomes and rollback records until explicitly deleted. Restore all eligible changes or selected files, newest first per track. Album changes can require all affected members. External changes or a different library identity can block restoration. Deleting all history permanently removes rollback across all libraries while keeping current analysis. Rollback cannot replace backups.

**Clear analysis database** resets the catalog separately. When changing collections, disable schedules before stopping, mount the new collection, then use **Replace library** before scanning. This starts a new identity, preserves history and isolates previous rollback records. Recreate schedules for the new collection.

## Scope and license

The browser retains the full catalog even though the results table renders a limited viewport. Very large libraries may use substantial memory. Optional FFmpeg-based audio processing or normalization is a future possibility outside this version.

GPL-3.0-only. See LICENSE and THIRD_PARTY_NOTICES.md. No updates, maintenance or support are planned or promised. Provided AS IS without warranties, at your own risk. Liability is excluded to the maximum extent permitted by applicable law, including for data loss, corrupted audio or metadata and downtime. Mandatory rights remain unaffected.
