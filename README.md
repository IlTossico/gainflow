<p align="center">
  <img src="gainflow/static/gainflow.svg" width="128" alt="Gainflow logo">
</p>

# Gainflow

Self-hosted web interface for [rsgain](https://github.com/complexlogic/rsgain). Gainflow measures the loudness of your local music library and manages ReplayGain tags, so compatible players keep a consistent volume. It never re-encodes, moves or renames your files.

> [!WARNING]
> The sign-in page is basic protection for your local network. Use Gainflow only on a trusted network and never expose it to the internet. Back up your music before writing tags.


![Gainflow pages: Dashboard, Library, Profiles, Automations, History and Settings](docs/images/tour.gif)

## Features

- Track and album gain, with clipping prevention
- Incremental and full scans, folder or track selection, CSV export
- Editable loudness profiles (ReplayGain 2.0, Spotify, Apple Music and more)
- Tag preview before writing, restore from history
- Daily, weekly or monthly automations
- Dashboard with loudness, coverage and library health

## How to install

Requires Docker Compose on Linux x86_64. You only need this file; it downloads a ready-made image.

```yaml
services:
  gainflow:
    image: ghcr.io/iltossico/gainflow:latest
    container_name: Gainflow
    # Starts as root only to set up appdata, then runs as PUID:PGID.
    user: "0:0"
    restart: unless-stopped
    labels:
      net.unraid.docker.icon: https://raw.githubusercontent.com/IlTossico/gainflow/main/docs/images/icon.png
      net.unraid.docker.webui: http://[IP]:[PORT:8472]/
    environment:
      PUID: 99
      PGID: 100
      TZ: Europe/Rome
      LOGIN_USER: admin
      LOGIN_PASSWORD: "change-me" # required: replace with your own
    ports:
      - "8472:8472"
    volumes:
      - type: bind
        source: /mnt/user/music # your music folder
        target: /music
        bind:
          create_host_path: false
      - /mnt/user/appdata/gainflow:/config
      - /etc/localtime:/etc/localtime:ro
```

Adjust these values if needed:

- **Music folder:** change only `source`, with the exact name (capital letters matter). Leave `target: /music` unchanged. The folder must already exist, otherwise the stack does not start.
- **Sign in:** `LOGIN_USER` and `LOGIN_PASSWORD`. The web interface stays locked until you replace `change-me`. Keep the quotes and write `$` as `$$`. Without HTTPS the password crosses your network unencrypted, so do not reuse an important one.
- **Time zone:** `TZ`, used by automations.
- **User:** `PUID` and `PGID`; `99:100` is the Unraid default. Elsewhere, use your own UID and GID.
- **Port:** `8472:8472` listens on all interfaces; `127.0.0.1:8472:8472` limits access to this computer.

> [!IMPORTANT]
> The application user (`99:100`, `nobody:users` on Unraid) needs **read and write** permission on the music folder and on the settings folder in appdata.

> [!WARNING]
> Keep the settings folder on a local disk: the database is not supported on NFS or SMB. Music on a network share has not been tested.

### Unraid

1. From **Apps**, install **Compose Manager Plus**.
2. Open **Docker → Compose** and click **Add New Stack** at the bottom.
3. Name the stack `Gainflow`. Under **Compose Source**, keep **Project folder** (the default). Leave the other settings unchanged and create the stack.
4. In the editor, open the **Compose** tab. If the editor is not open, click the stack icon and choose **Edit Files**.
5. Replace its content with the file above, adjust the values and save (**Ctrl+S**). The `.env` and **Labels** tabs need no changes.
6. Close the editor, click the stack icon and choose **Compose Up**. Wait for the download to finish.
7. Open `http://<server-ip>:8472`.

Optionally, in the stack editor open **Settings** and set **Icon URL / Path** to the icon address above and **WebUI URL** to `http://[IP]:[PORT:8472]/`.

To start Gainflow with the server, turn on the stack's **Autostart** switch.

To update, back up the appdata folder, then choose **Update Stack** from the stack menu.

## How to use

![Library](docs/images/library.png)

1. In **Library**, select folders or tracks and pick a profile.
2. **Analyze** measures without writing. Use **Tag preview** to compare values.
3. **Apply gain** or **Analyze & Apply** writes the tags after confirmation. For folders, **Analyze & Apply** lists and reads the files only after you confirm. **Remove gain** deletes them.
4. Check **History** for results and restore.

**Automations** repeat scans on a schedule and write tags only if you enable it. **Settings** controls formats and analysis threads.

## Supported formats

| Format | Analyze | Write tags |
|---|:---:|:---:|
| FLAC ¹ | ✅ | ✅ |
| MP2, MP3, WAV (PCM), AIFF ² | ✅ | ✅ |
| Ogg Vorbis, WavPack, WMA v2, M4A/MP4 (AAC-LC, ALAC) | ✅ | ❌ |
| Opus (in any container) | ❌ | ❌ |

¹ With enough tag padding. A leading ID3 tag is left untouched. ² Existing ID3v2.3/2.4 tag with enough padding.

Reference loudness and range tags written by other programs are left untouched, so they may no longer match the new gain values.

Non-audio files and macOS `._*` files are ignored. Links are never followed; a link named like an audio file prevents album gain for that folder.

Changes are detected by file size and modification date. A file edited without changing either is not noticed; use **Full scan** to measure it again.

Some files or layouts may be skipped for safety. Check the job results.

## Recovery

- **History** restores previous tag values, newest change first. Deleting history removes this option.
- Cancelling a job keeps the writes already completed. After an interruption, check the results and rescan.
- Album tags are restored together. Tracks added or deleted later do not prevent it, but an external edit to one track blocks the whole album; **History** names the file.
- Restore is not a backup.
- To switch to another music collection, use **Settings → Replace library**. Earlier jobs can no longer be restored.

## Possible future features

- Audio processing and normalization with FFmpeg
- Lower RAM use of the running container, especially after large scans
- Manual gain for single tracks, remembered so that later scans and automations keep it

## Disclaimer

Gainflow is a tool for managing files you already have. It provides no music, downloads or streaming. You are solely responsible for your library, including having the legal right to use every file in it. The author does not check, endorse or accept any liability for users' content, including unlicensed or infringing material.

## License

[GPL-3.0-only](LICENSE). Third-party components are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Personal project, created with the assistance of AI. I do not plan to update it, except in case of particular problems.

It is provided as is, without warranty, support or promised updates. Use at your own risk: to the extent permitted by law, no liability is accepted for data loss, corrupted audio or metadata, or downtime.
