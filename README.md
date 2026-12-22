# Gainflow

Personal project for private use on a trusted LAN. This unreleased foundation provides an English settings screen, a shared dark/light preference and an rsgain version check. Container verification is pending. There is no authentication or public-facing protection. Never expose the port directly to the internet.

## Local installation

Use Docker Compose on Linux x86_64. Start with two existing, separate disposable directories outside the build context. Example .env next to compose.yaml

```dotenv
MUSIC_DIR="/mnt/user/gainflow-test/music"
CONFIG_DIR="/mnt/user/gainflow-test/config"
GAINFLOW_PORT=8472
GAINFLOW_USER=10001:10001
```

Only MUSIC_DIR is required. Any absolute host directory can map to /music. The mount is read/write for future tag operations. This build has no library operations. Keep /config on writable local storage, never SMB/NFS. Its default host path is /mnt/user/appdata/gainflow. Keep both trees disjoint and avoid links between them. The numeric non-root UID:GID must have directory traversal and read access to music and permission to create and update files in config. Choose an existing suitable identity or grant access to the dedicated directories. Avoid recursive permission changes. The port and user above are defaults. On hosts without /etc/localtime remove its read-only bind and check the container timezone before use.

Run `docker compose up --build -d` from the repository. Building needs network access. Open http://localhost:8472 (use the NAS address remotely), choose a theme and save. Run `docker compose restart` and reload to check persistence. Inspect `docker compose logs` for startup failures. Stop with `docker compose down`. Back up the entire config directory while stopped before upgrades and maintain independent music backups.

One Uvicorn worker serves FastAPI and local Tabler CSS. Alembic initializes SQLite through SQLAlchemy before requests are accepted. The theme is shared by all clients. No external runtime service is required.

## Scope and license

ReplayGain uses metadata for playback adjustment. Measurement, tag editing, scheduling and rollback are planned and unavailable here. No formats are certified. Opus in any container is unsupported and never modified in v0.1.0. Optional future FFmpeg audio processing or normalization is outside this version.

GPL-3.0-only. See LICENSE and THIRD_PARTY_NOTICES.md. No updates, maintenance or support are planned or promised. Provided AS IS without warranties, at your own risk. Liability is excluded to the maximum extent permitted by applicable law, including for data loss, corrupted audio or metadata and downtime. Mandatory rights remain unaffected.
