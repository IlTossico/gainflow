# Gainflow — implementation brief for Codex

Implement Gainflow v0.1.0 in the current local repository (initialize the project structure if empty). Gainflow is a personal, self-hosted web GUI for rsgain, designed for Unraid and local network use. Deliver a working application, not a mockup. Do not commit, push, deploy, publish an image or create a remote repository without explicit authorization. Communicate with the owner in Italian; application UI and project documentation are English only.

## Current state — read first (2026-12-24)

v0.1.0 tickets T01–T09 are complete (§15). Current work is the UI redesign, one page per session; decisions and checks per page are in the `### UI phase` entries before §16. For UI work read this block, the `AGENTS.md` rules, the entries for the pages involved and §16.

**Pages:** Dashboard and Library are final: ask the owner before changing them. Profiles, Automations and History are done and committed. Settings is committed; its startup dialog and checkboxes have no browser test.

**Owner's UI rules**
- Grill first (`mattpocock-skills:grilling`), implement after confirmation.
- Match Library: action buttons with outline and icon; extra notes in "?" popovers.
- No top job banner on redesigned pages.
- Two columns: list left, editor/detail right, tops aligned.
- The owner does the visual checks. Run functional tests when asked, on synthetic data.

**Run** (PowerShell: Git Bash drops `TZ`):

```
$base="$env:LOCALAPPDATA\Temp\gainflow-t01-23dec-8a3c"; $env:MUSIC_DIR="$base\music"; $env:CONFIG_DIR="$base\config"; $env:TZ="Europe/Rome"; $env:LOGIN_PASSWORD="gainflow-dev"; $env:GAINFLOW_PORT="127.0.0.1:8472"; docker compose up -d --build
docker update --restart unless-stopped gainflow-gainflow-1
```

The app is at http://127.0.0.1:8472. That data folder is synthetic and sits in Windows temp, so cleanup may remove it.

**Not verified:** recurring execution of an automation from the new UI; in History, Cancel, tabs, job selection, search and the value display (no browser test). History restore was confirmed working by the owner (2026-12-25).

## Execution contract — start here

This is the single authoritative specification and ticket tracker for v0.1.0. Keep it in the repository as `gainflow-codex-complete.md`, with one working copy. Follow §9 for permissions throughout. No routine approval is required between approved tickets; stop only for a material ambiguity, required permission, unapproved dependency or safety blocker.

1. **Orient.** Read this document's execution contract and binding requirements (§§1–11), architecture (§13), testing policy (§14), ticket tracker (§15) and checkpoint instructions (§16). Inspect the actual repository, its AGENTS.md if present, Git status/diff and recorded evidence. §12 is technical reference: always read its decision summary and remaining gates, then consult the relevant subsection before the work it informs. On resume or context compaction, reread this contract, §9, the active ticket and §16; review its linked requirements and technical references. Reconcile with actual files, not remembered chat context. Completion: identify the first uncompleted unblocked ticket (or the explicitly requested unblocked ticket) and exact resume point.
2. **Implement one vertical slice.** Mark the ticket In Progress in §15. Use its acceptance criteria, referenced requirements and §14 to drive development. Consult existing solutions and verified interfaces before changing architecture or adding dependencies. Completion: the slice has observable behavior, with evidence recorded; unresolved gates keep the associated capability disabled.
3. **Verify and checkpoint.** Apply §14 on disposable fixtures, respect §9 approvals and record actual results in the ticket as required by §16. Tick only demonstrated criteria. Completion: the ticket status, evidence, limitations and next action are persisted before moving on or stopping.
4. **Continue.** Execute unblocked tickets T01–T09 in order if time/resources permit. Respect blocking edges; preserve work on interruption. When all tickets are complete, deliver the local application and Italian summary of verified outcomes and remaining limitations. Release readiness requires all critical gates (§§12, 14–16). Leave changes uncommitted; publication/deployment require explicit permission.

### Technical reference routing

| When working on | Read §12 subsection(s) |
|---|---|
| T01 — Docker, engine, dependency pins | Existing solutions and deployment; Engine and metadata research; Web, persistence and scheduling; Local frontend assets (for bundled versions/licenses) |
| T02–T03 — analysis, codec eligibility, cache, album groups | Engine and metadata research; Existing solutions and deployment (root and subprocess handling) |
| T04 — targets, clipping and profiles | Profile references; Engine and metadata research (measurement/cache/clipping) |
| T05 — apply, remove, restore | Engine and metadata research (exact writes, field semantics, format matrix, licensing and gates) |
| T06 — scheduler and time | Web, persistence and scheduling |
| T07 — interface, progress and CSV | Local frontend assets; Web, persistence and scheduling (SSE) |
| T08 — restart, history and recovery | Web, persistence and scheduling; Engine and metadata research (mutation/recovery) |
| T09 — final assessment | All remaining gates, actual resolved versions, license baselines and applicable dependency/build sources |

Use §11's vocabulary and approved rules consistently. Ticket acceptance checkboxes are the operational checklist; §14's stable user stories are traceability, not extra features. §12's candidate versions are historical research, not guaranteed compatibility: use the actual pinned dependencies and verified behavior as evidence. Avoid repeating the source audit unless a gate or dependency changes.

## Planning checkpoint — 2026-12-22

Planning complete. Approved scope and decisions: Grill Me (§§1–10); Domain Modeling (§11, 14 rules); Research (§12, including the owner's Opus exclusion and read-only rsgain + Mutagen decision); Codebase Design (§13); To Spec (§14, 34 stories); To Tickets (§15, nine approved vertical slices); TDD (§14, three approved verification seams); Writing for Agents (this execution contract and reference routing). Planning did not install dependencies, implement code or execute tests. All tickets remain Pending. Start at T01 unless the actual repository and tracker prove otherwise.

Implementation: GPT-6.2 Medium recommended for routine ticket work; use High for difficult tag-integrity/recovery or complex debugging if necessary. Test scripts/tooling and other changes requiring approval remain subject to §9. Do not equate approval of the TDD plan with approval to install extra test packages or tools.

## 1. Architecture and dependencies

- Docker only: one container, no separate database or service, no Windows executable or PyInstaller. Provide Dockerfile and compose.yaml. No Unraid Community Apps publication.
- Approved stack: Python, FastAPI, Uvicorn, SQLAlchemy, Alembic, SQLite, Mutagen, APScheduler; vanilla HTML/CSS/JavaScript, Tabler, Tabulator, Chart.js, Wunderbaum, Lucide, JetBrains Mono. Use these where useful, not gratuitously. Serve all assets locally, no CDN or required external services. Use SSE for live progress (verify the selected FastAPI version supports the chosen implementation; StreamingResponse is acceptable).
- Use rsgain as the loudness analysis and ReplayGain engine. Consult its official documentation and actual CLI/version: https://github.com/complexlogic/rsgain. Pin compatible versions and verify supported formats, output fields, gain targets, clipping options, album grouping, tag semantics and exit codes. Do not invent flags or output. Use Mutagen to read metadata and perform exact selective tag writes, removes and restores where fixture-proven safe. Keep rsgain read-only in Custom Mode for analysis; see the verified source findings and format gates in §12. No FFmpeg normalization, transcoding or separate FFmpeg processing in v0.1.0; internal dependencies of rsgain are acceptable.
- Prefer native capabilities and maintained open-source components over custom implementations. Before adding any dependency beyond the approved stack or making a structural change, explain alternatives, compatibility, license, maintenance, security, performance and asset weight, and obtain approval. Do not add a frontend framework.

## 2. Docker and persistence

- Default host port **8472**, configurable in Compose. One configurable host music directory mounted at `/music` (read/write for tag operations); support arbitrary host paths. Default Unraid appdata mapping `/mnt/user/appdata/gainflow:/config`. Persist database, settings, profiles, schedules, history and rollback records there. No application data in the music tree.
- Use host timezone through `/etc/localtime` read-only where supported; scheduling and displayed dates must use the correct local timezone. No mandatory PUID/PGID variables. Run non-root; document required host ownership/permissions and how to configure the runtime user if necessary. Do not recursively change host permissions. Music is expected to reside on SSD, but do not assume storage type in code.
- One user signs in with `LOGIN_USER` (default `admin`) and `LOGIN_PASSWORD` (required, no default) from the compose file; no registration or roles (owner decision 2026-12-25, supersedes the original no-login rule). Intended for trusted LAN only. Do not expose directly to the internet. Despite the absence of public-facing security features, enforce filesystem containment, safe argument handling and basic input validation to prevent accidental damage. No shell interpolation of filenames. Do not follow symlinks outside the music root.

## 3. Library and incremental scanning

- Browse the configured root using a folder tree. Select one or multiple folders or the entire library. No access outside the root. Deduplicate overlapping selections. Enable all verified rsgain-supported audio formats by default except Opus; configurable extension selection. Opus is permanently excluded from v0.1.0, including Opus inside other containers; detect the actual codec where applicable, skip ambiguous files safely, and report unsupported files without modifying them. A known Opus member prevents a complete album measurement/write; eligible independent Track Gain remains available. Ignore non-audio files, report corrupt/unsupported files without aborting the job. No conversion.
- Persist file path, size, mtime, analysis state, relevant metadata, analysis results and existing tags. Incremental scan is the default for manual and scheduled jobs: analyze new/modified/unanalysed files; skip unchanged valid results. Remove deleted entries only within successfully enumerated scan scopes. Never purge because a mount is missing, inaccessible or a scan was interrupted. Recalculate affected albums when membership or content changes.
- Provide `Scan` (incremental) and `Full scan` (force reanalysis, confirmation required). Preserve valid previous results when cancelled or when a new analysis fails. Distinguish stale results from current ones.
- Recognize albums by MusicBrainz release ID (not release-group ID) where available; otherwise use album metadata and directory structure together, including multidisc grouping. Tracks without an Album tag remain independent. Apply the approved identity, completeness and partial-selection rules in §11. Album measurement includes the complete album even when only some tracks are selected; album tag writes require explicit confirmation of the expanded scope or must be deferred.
- Settings: `Clear analysis database` with confirmation, removing cached library/analysis results only, not files, tags, profiles, schedules or rollback history. History deletion is separate.

## 4. Analysis, profiles and tag application

- Two modes: `Analyze` (strictly read-only for music files; summary followed by optional manual selective application) and `Analyze and apply` (choose profile before running, then apply/overwrite ReplayGain tags as appropriate). Manual apply requires explicit confirmation with scope, profile and counts. Existing ReplayGain tags do not take precedence over the selected target.
- Profiles: reusable, editable, duplicable and custom profiles. Seed ReplayGain 2.0 (-18 LUFS), Spotify Normal (-14), Quiet (-19), Loud (-11), Apple Music (-16). Platform names are indicative target references, not exact emulations or endorsements. The Apple -16 preset is an approximate/custom target, not a fixed value verified in Apple documentation. Profile includes target loudness (integer LUFS, initially constrained to the verified rsgain range -30 to -5), track/album mode, clipping handling, enabled formats and tag overwrite behavior (selected target replaces conflicting tags in apply mode; never silently preserve stale tags). Default application writes both Track Gain and Album Gain; briefly explain that track gain adjusts each track independently while album gain preserves relative loudness between album tracks. Link to official rsgain documentation in UI.
- Clipping policies: prevent (default, limit gain), allow (retain target gain), exclude at-risk tracks (skip writes and report). Report tracks that cannot reach target because of clipping protection. Use actual engine semantics and peak units; do not imply ReplayGain changes the audio waveform or guarantees playback behavior. Playback requires compatible player.
- Show measured LUFS, peaks, calculated Track/Album Gain and existing tags separately. Distinguish absent tags, stale results and errors. Respect format-specific ReplayGain conventions; Opus/R128 implementation is out of scope for v0.1.0. Do not compute album integrated loudness by averaging track LUFS. Verify what rsgain can export and reuse; if a profile change requires fresh analysis, do it rather than fabricating results. Incremental apply must still process unchanged analyzed files with missing/stale/conflicting tags or a changed profile. Update fingerprints after own tag writes without treating them as external changes. Editing a profile saves its configuration only; it never triggers a scan or mutation by itself. Use the revised profile for the next explicitly initiated or scheduled operation that selects it, as specified in §11.
- Allow applying/overwriting/removing ReplayGain tags selectively from Library, with confirmation. Never touch unrelated tags or artwork. Verify actual writes. No deletion, renaming, moving, re-encoding or normalization of audio data. Do not claim atomicity or bit-perfect preservation beyond what has been verified.

## 5. Safety and rollback

- Before each tag mutation persist the previous ReplayGain-related values, including absence, per file and operation in SQLite. Retain sufficient format-specific information to restore them. No full audio-file backups or copies as a rollback mechanism. Verify restore operations and report per-file outcomes.
- Refuse to write when the file changed externally since analysis; require rescan. Also guard rollback against external changes or newer conflicting tag operations; never silently overwrite them. Restore in reverse mutation order for each track and preserve album coherence as specified in §11. Record write intent before mutation and reconcile interrupted writes conservatively. If a format cannot be safely handled, skip and report rather than risk damage.
- File errors must not terminate unrelated work. Record meaningful errors and partial success. Warn that rollback is not a substitute for backups. Recommend a backup of music before using write operations.

## 6. Jobs, progress and automations

- One scan/write/restore operation at a time; no overlapping scheduled jobs. Default one analysis thread, configurable. Jobs run server-side and continue when browser closes. Persistent progress indicator across sections: percent, processed/total, current activity, ETA when estimable, error count and cancel control. Cancellation stops further work safely and preserves completed results; never imply already-written tags are undone automatically.
- Persist job status and history. Capture an immutable snapshot of the profile, scope and execution settings at job start; changes in the UI affect future jobs only. On restart mark interrupted work accurately, reconcile pending writes and retain completed results; do not silently resume destructive operations. This is a conservative implementation default, not a requirement for automatic recovery.
- Automations: multiple independent schedules, selected folders, profile, daily/weekly/monthly frequency and time, enable/disable, next execution display. No manual cron expressions. Default analyze-only; automatic tag writes require explicit enablement. Always incremental. Prevent overlaps; record a conflicting scheduled run as `Skipped — another job is running`. Do not queue or catch up on that run; continue at the next normal scheduled time. Persist schedules across restarts. Validate dates and timezone behavior.

## 7. Interface

- English only; no translation framework. Responsive UI, dark default with optional light theme. Developer-tool/terminal-inspired visual language: near-black background, thin borders, restrained purple accent for titles/navigation/active elements, green success, amber warning, red errors, distinct chart colors, monospace technical/numeric values, no heavy shadows, gradients or decorative animations. Customize Tabler rather than creating a parallel design system. Use accessible semantic controls, keyboard navigation and readable contrast.
- Navigation: Dashboard, Library, Profiles, Automations, History, Settings (gear). Keep job progress visible across pages.
- Dashboard: compact overview rather than huge track table. Counts of tracks/albums, new/analyzed/skipped, loudness average/min/max (clearly label statistics), distribution chart, clipping-risk count, tags needing update, latest job summary, actions to apply and open detailed results. Do not present an arithmetic average as integrated library loudness.
- Library: folder tree and cached results, virtualized Tabulator table with sorting, filtering, multi-selection, relevant track metadata, LUFS, peaks, calculated and existing Track/Album Gain, analysis/tag state and errors. CSV export respecting current filters, using existing Tabulator capability where suitable; ensure export covers the filtered dataset, not just visible rows. Provide selective apply/remove actions and scan scope controls.
- Profiles: create/edit/duplicate/select profiles and explain settings. Prevent deletion of a profile referenced by an automation until the automation is removed or reassigned. Automations: schedule management. History: date, duration, profile, scope, operation type, results, errors and restore actions for tag modifications. Keep history indefinitely unless manually deleted. Confirm deletion and explicitly warn that deleting tag-change history removes rollback capability. Separate history deletion from analysis reset.
- Settings: formats, worker thread count, theme, analysis reset and other necessary operational configuration. Avoid adding unrelated features.

## 8. Documentation and licensing

Create concise English documentation suitable for a software repository:

- `README.md`: purpose, status, all implemented features, architecture/stack, Docker installation and configuration (port 8472, mounts, timezone, permissions), usage, ReplayGain behavior, limitations, backups, license and future possibilities. Clearly distinguish implemented functionality from planned functionality. Explicitly list Opus (including Opus in other containers) as unsupported and never modified in v0.1.0. Future possibilities include optional FFmpeg-based audio processing/normalization, not part of this release; do not promise implementation or maintenance. State this is a personal project for private/local use, basic sign-in only and no public-facing security, never expose directly to the internet, no updates, maintenance or support are planned or promised. Software provided AS IS, without warranties, at user's own risk. Exclude liability to the maximum extent permitted by applicable law, including data loss, corrupted audio/metadata and downtime; do not claim legally absolute immunity or override mandatory law. Use GPL-compatible wording.
- `CHANGELOG.md`: version-based feature/change/fix record starting with v0.1.0. List the actual implemented features; keep future ideas in README rather than claiming they are released. Keep subsequent versions distinct.
- `LICENSE`: complete unmodified official GNU GPL v3 text; project licensed GPL-3.0 (use GPL-3.0-only unless owner specifies otherwise). Verify dependency license compatibility, including bundled rsgain, assets and fonts. Do not invent copyright holder or year; use confirmed repository owner information or ask if needed.
- `THIRD_PARTY_NOTICES.md`: accurate dependency/asset attribution, versions and license notices, including required full license texts or source availability obligations as applicable. Comply with GPL distribution obligations if distributing binaries/images; a notice alone is not necessarily sufficient.
- `.gitignore`: local config, database, caches, virtual environments, generated artifacts and secrets. Do not ignore source or required lockfiles/migrations.
- `AGENTS.md`: create using the adapted rules below, not the Astro/Directus-specific rules from Polesine Fantasma. Keep documentation minimal; no extra documents unless genuinely required.

## 9. AGENTS.md — adapted project rules

Use the following as the basis for the actual AGENTS.md. Adapted from Polesine Fantasma's AGENTS.md (main, blob 792df6e358b1bbb6978b1eaffd2d53bc7d801b4c); do not modify that repository.

### Communication
- Reply directly in Italian; ordinarily 50–150 words when sufficient. Avoid generic introductions, repeated summaries, obvious explanations and unsolicited proposals. Communicate only meaningful progress, blockers and decisions. Plans/audits distinguish required and optional actions, findings and open decisions. Use tables only when helpful.
- At completion report actual changes, relevant checks performed and outstanding risks/limitations. Do not claim full verification from partial local checks. Distinguish facts, assumptions and pending checks. Keep technical analysis and evidence complete despite concise communication. For saved plans/audits report path and key findings, not the whole document.

### Documentation
- README is the project overview, installation, limitations and future possibilities. After initial creation, do not modify it without explicit request; preserve structure and unrelated content. Update CHANGELOG for releases, not routine development noise. Document only information useful for maintenance or decisions; avoid duplicate documents and routine verification logs. Date retained audits/plans.

- **Gainflow specification and tracker:** read `gainflow-codex-complete.md` before implementing, resuming, verifying or changing a requirement. Follow its execution contract, ticket dependencies (§15) and checkpoint procedure (§16); persist progress in the same file automatically.

### Project changes
- Prefer the simplest solution that meets the request. No unrelated refactoring, layout/text/behavior changes, speculative abstractions or features. Report unrelated problems separately. No commit, push, deploy or publication without permission. Work directly in local source with standard Codex tools, not automatic site generation tools.
- Use temporary directories with cleanup even on error. Do not leave unused builds, screenshots, browser profiles or copies. Keep reusable dependencies separately.
- No automated browser tests, test dependency installation or new verification scripts without approval. No automated tests for cosmetic/text/simple config changes. Perform only necessary syntax/build and targeted functional checks; ordinary visual/functional review is manual by owner. For tag writes, rollback, migrations and data integrity, use disposable synthetic or copied fixtures, never the owner's actual library; obtain approval for new test scripts or additional tooling. Do not skip essential safety verification or claim untested functionality works.

### Existing solutions and architecture
- Before implementing features or replacing components, check existing project code, native framework capabilities and maintained open-source libraries. Prefer existing solutions when they reduce complexity; do not reject useful dependencies merely to minimize count. Assess compatibility, license, maintenance, security, performance and asset weight. Prefer local/self-hosted solutions. Before structural changes or new dependencies, present viable alternatives, recommendation and limitations, then await approval. Reuse existing styles/components/logic. Keep research proportional.
- Single Docker container, FastAPI/SQLite and vanilla frontend with approved targeted libraries. No external runtime services, no CDN, no unnecessary framework. Preserve responsive accessible UI, stable layout, local icons/fonts and restrained styling. No decorative animations without request.
- Music integrity is the highest priority: only approved ReplayGain tag operations, no audio rewriting, file deletion/moving/renaming, unrelated metadata or artwork changes. Confine operations to configured root, preserve rollback records and persistent state, guard against external changes, report partial failures. Never run real library mutations without explicit owner authorization. Verify rsgain and format-specific capabilities rather than guessing.

## 10. Product specification and acceptance

### Problem and solution

The owner wants consistent playback loudness on a local Unraid music library without repeated CLI commands, unnecessary rescans or unintended file changes. The primary workflow is select folders → choose profile → Analyze and Apply. Read-only Analyze supports preview and optional selective application. Gainflow writes ReplayGain metadata, not audio samples. Binding decisions are in §§1–9 and 11; architecture in §13.

### Out of scope

- Opus, including Opus inside other containers; R128/Opus header-gain implementation.
- Re-encoding, audio waveform normalization, FFmpeg processing as an app feature, media editing, deleting/moving/renaming music, unrelated tag or artwork editing.
- Music playback, streaming, discovery or integration with other media servers; external online metadata lookup.
- Native desktop app, app-store publication, cloud or public-facing deployment, registration/roles, multi-user access management, extra containers and background services.
- Automatic rollback after cancellation, destructive job resume/catch-up, full-file backup storage, move detection via hashing, and unrelated features. Some format-specific writes may remain disabled when safety cannot be established; list actual limitations honestly.

### Release acceptance

Follow the execution contract, the acceptance stories and verification policy (§14), all ticket criteria (§15), and the release gate (§16). Observable behavior and actual evidence determine completion, not the number of implemented modules or screens.

## 11. Domain glossary and persistence model

### Domain glossary

Use one bounded context and consistent terms throughout code, UI and documentation. This glossary is domain vocabulary, not a database schema. Keep it in this authoritative document; extract a root GLOSSARY.md only if explicitly needed later.

| Term | Meaning |
|---|---|
| Music library | The collection of music managed as one persistent identity, regardless of its mount path. |
| Track | One audio file identified within a music library by its root-relative path; not a recording shared by several files. |
| Fingerprint | The observed file size and modification time used to detect changes. |
| Album | Tracks belonging to one release for shared gain calculation, potentially spanning multiple discs and directories. |
| Independent track | A track without an Album tag; it has no album gain calculation. |
| Scan scope | The deduplicated folders selected for a scan. |
| Measurement | Loudness and peak observations for a particular file or album membership and measurement configuration. |
| Profile | A reusable target and tagging policy; not a measurement. |
| Profile snapshot | The fixed profile settings associated with an operation or historical result. |
| Analysis result | Proposed gains and risk status derived from valid measurements and a specific profile snapshot. |
| Existing tags | Actual values read from the file, distinct from proposed values. |
| Tag operation | An explicit apply, remove or restore action with per-track outcomes. |
| Rollback record | Durable pre-write state plus expected post-write state, used to restore tags safely. |
| Job | A running or historical scan or tag operation with scope, progress and outcome. |
| Automation | A persistent schedule that starts an incremental job. |

### Approved domain rules

These decisions are binding for v0.1.0; do not reopen them during implementation unless a verified technical limitation makes a decision infeasible.

1. **Track identity.** A track is identified by its library identity and root-relative file path. A rename or move is treated as a new track to analyze; keep the old history and do not recognize moves through content hashing.
2. **Album identity.** Distinguish different releases (including remasters) even when artist and title are identical. Prefer the MusicBrainz release ID, not the release-group ID. Otherwise combine relevant metadata (album artist, album and available release discriminators) with directory structure. Group multidisc releases correctly; never merge ambiguous unrelated releases.
3. **Independent tracks.** A missing Album tag means track-only measurement/application. Do not invent an album from its folder or create an artificial Album Gain.
4. **Partial album selection.** If three tracks of a twelve-track album are selected, the Album Gain must be measured using all twelve. Track Gain may be written to the three selected tracks. Write Album Gain only after explicit confirmation to extend the album-tag write to the complete album; otherwise defer Album Gain and leave existing album tags unchanged. Never silently write unselected files. If complete membership cannot be established, defer album tagging and report why.
5. **Profile edits.** Saving a profile changes configuration only. It never automatically scans, recalculates the entire library or writes tags. The next explicitly initiated or scheduled scan/apply using that profile uses its new settings for the requested scope. Reuse valid measurements where technically sufficient, recompute proposed values as needed, and reanalyze only where required. Preserve historical snapshots.
6. **Profile deletion.** Block deletion of profiles referenced by any automation, including disabled schedules, until references are removed or reassigned. Historical jobs retain their immutable profile snapshots and must not prevent deletion on their own.
7. **Rollback order.** Restore tag mutations newest-first per track; a newer outstanding mutation blocks restoration of an older one. Record each restore in history, while treating a successfully undone mutation as no longer outstanding so earlier mutations can subsequently be restored in order. Never bypass conflicting changes.
8. **Selective rollback.** Restore an entire operation or selected tracks. Preserve album coherence: when restoring an album-tag change requires restoring the whole affected album, require explicit expanded scope or defer those album changes. Skip and report missing, moved, externally changed or conflicting files; proceed with unrelated eligible files.
9. **External changes.** Any detected external modification, including ordinary metadata-only edits, invalidates the track's previous measurement and affected album result at the next scan. Do not attempt to distinguish audio-payload changes from external metadata changes. Own verified writes refresh the tracked fingerprint.
10. **Job snapshot.** Freeze profile, selected scope, thread count, enabled formats and other relevant settings at job start. Editing settings or profiles during a job does not change it; later jobs use the new configuration.
11. **Scheduled overlap.** When a scheduled run conflicts with any active operation, record it as `Skipped — another job is running`. No queue, delayed catch-up or concurrent execution; the next normal schedule remains in effect.
12. **Library identity.** Persist a library identity separately from the container mount path. Replacing the mounted music library requires explicit owner confirmation and a new identity, invalidating the old library's current analysis and blocking its rollback records from acting on the replacement. Preserve history. A missing or inaccessible mount fails safely rather than implying files were deleted. Do not claim automatic detection of every possible replacement at the same path.
13. **Clipping exclusion and albums.** If two tracks of a twelve-track album are excluded by clipping policy, the ten otherwise eligible tracks may receive Track Gain within the approved scope, but no Album Gain tags may be changed anywhere in that album. Report why album-tag application was deferred. Respect independent track-only mode.
14. **Replacement at the same path.** Detect changes using file size and mtime in v0.1.0, not systematic audio hashing. On detected replacement/change, invalidate previous analyses and block rollback based on the prior file state; keep history. A replacement preserving both size and mtime may not be detected; document this limitation honestly.

### Persistence guidance

Use the simplest relational model that supports these invariants: Library identity; Track (internal ID, library ID, unique root-relative path within that library, fingerprint, metadata, availability); Album and membership; Measurement (engine/version/settings, input fingerprint or membership signature); Profile; AnalysisResult (measurement reference, immutable profile snapshot, proposed values and status); Job and per-file outcomes; TagMutation (job, library/track/path identity snapshot, before/expected-after/observed-after state, fingerprints, status and restoration relationship); Automation; Settings. Use foreign keys, uniqueness and transactions where appropriate. History and rollback survive current-catalog removal, library replacement and analysis reset: retain independent identity snapshots, not cascading deletes. Store explicit numeric units and null for unavailable data. Keep one current valid result per relevant input/configuration or an equally simple indexed representation; avoid redundant measurement caches. The model describes necessary concepts, not a mandate for separate tables or abstractions.

### Design decisions and trade-offs

- Path identity plus size/mtime is intentionally inexpensive for large NAS libraries. It sacrifices move recognition and detection of replacements with identical stat values; no full-library hashing is planned.
- Album-wide measurement is distinct from authorization to write the entire album. Preserve relative loudness without silently expanding write scope.
- Historical profile snapshots and rollback ordering protect previously recorded actions from future configuration edits and conflicting changes.

## 12. Research findings and implementation gates

Research skill completed on 2026-12-22 using primary sources (official documentation, versioned source code and release records). This is a document/source audit, not a local execution or compatibility test. The candidate versions below are recommendations, not mandatory pins or proof of a working combination. Keep all existing product requirements and the 14 approved domain rules. Resolve and lock compatible dependencies in T01, without adding unapproved libraries.

**Decision summary:** retain the approved stack and one-container architecture. Use rsgain in strictly read-only Custom Mode for measurement, and the already approved Mutagen for exact, selective metadata operations on verified formats. Do not use native rsgain write/delete as a general mutation mechanism. Prefer native FastAPI SSE, SQLite with a single operation coordinator, APScheduler for triggering schedules, and local frontend assets. No extra service or new direct dependency is proposed.

### Existing solutions and deployment

- Considered [volume-normalizer](https://github.com/pjmeca/volume-normalizer) (rsgain in Docker with periodic scans), [normalizeusz](https://github.com/matiziompl/normalizeusz) (rsgain sidecar with file watching), and the [official rsgain CLI/Docker image and Picard integration](https://github.com/complexlogic/rsgain). Their documented feature sets do not establish the full Gainflow requirements (read-only preview, persistent measurements, selected writes, per-file rollback and UI history). Recommendation: keep the one-container GUI and reuse the engine instead of adopting another complete app. No exhaustive assertion that no alternative exists.
- Use Compose long bind syntax for `/music`, with `bind.create_host_path: false`; otherwise a missing host path can be silently created as an empty directory. This is a useful safeguard, not complete mount-identity detection. Keep `/config` persistent. Source: [Docker Compose volume specification](https://docs.docker.com/reference/compose-file/services/#volumes).
- Launch rsgain with an argument list and `shell=False`. Capture/drain both outputs without blocking, use bounded album/track calls, and clean up terminated child processes. Do not abruptly terminate an in-progress metadata mutation as ordinary cancellation; finish/reconcile the active file operation before stopping. Source: [Python subprocess documentation](https://docs.python.org/3/library/subprocess.html).

### Profile references

- ReplayGain's revised specification uses -18 LUFS as its reference; Spotify publishes Normal -14, Quiet -19 and Loud -11 LUFS. The Loud mode also uses a playback limiter; Gainflow does not reproduce this. A different target is a policy choice and the actual player may use its own adjustments. Sources: [ReplayGain specification](https://wiki.hydrogenaudio.org/index.php?title=Revised_ReplayGain_specification), [Spotify normalization](https://support.spotify.com/ua-en/artists/article/loudness-normalization/).
- Apple describes Sound Check as normalizing playback loudness, but its reviewed primary documentation does not establish a fixed -16 LUFS target. Retain the owner's approved -16 LUFS preset as an indicative/custom target, explicitly not a verified Apple specification or simulation. Sources: [Apple Sound Check](https://support.apple.com/en-gb/109331), [Apple Digital Masters](https://www.apple.com/apple-music/apple-digital-masters/).

- For an existing Navidrome installation, its official configuration currently documents `EnableReplayGain` (`ND_ENABLEREPLAYGAIN`) with default `true`. Gainflow does not need a Navidrome integration; validate actual tag recognition and playback using the owner’s installed version and player, which may have its own gain/preamp options. Source: [Navidrome configuration](https://www.navidrome.org/docs/usage/configuration-options/).

### Engine and metadata research (upstream source audit)

**Status:** source/documentation verified, not executable or fixture verified. Candidate pins: rsgain **3.8** (upstream release 2026-09-02, commit `5d5e418`) and Mutagen **1.48.1** (Python >=3.10, GPL-2.0-or-later). [rsgain release](https://github.com/complexlogic/rsgain/releases/tag/v3.8), [Mutagen release](https://github.com/quodlibet/mutagen/releases/tag/release-1.48.1), [Mutagen package metadata](https://github.com/quodlibet/mutagen/blob/release-1.48.1/pyproject.toml). Debian 13 Trixie currently packages rsgain 3.6-1, not 3.8; 3.8 adds DSF and optional Matroska/WebM. Prefer a pinned Debian-based dynamic build of 3.8 from the official release archive (SHA256 `0c590fa8ecd084e181dca6d4776f29d532d36c53cb8fde56f87f1270ce45a3cd`) using compatible FFmpeg/TagLib packages; do not assume all builds have the same capabilities. The upstream README describes an x86-64 Bookworm .deb and a portable static build, but the README's .deb filename differs from the actual [release asset list](https://api.github.com/repos/complexlogic/rsgain/releases/tags/v3.8); don't guess download names. Verify selected artifacts, actual build/link/runtime versions, codec support and capability list in T01. [Debian packages](https://packages.debian.org/en/trixie/rsgain), [rsgain install/codec notes](https://github.com/complexlogic/rsgain/blob/v3.8/README.md#installation), [build configuration](https://github.com/complexlogic/rsgain/blob/v3.8/CMakeLists.txt).

**CLI contract.** Source confirms `rsgain --version`, `rsgain custom -h` and an explicit file-list syntax, e.g. argument vector equivalent to `rsgain custom -s s -a -l -18 -c n -m 0 -O -- /music/track1.flac /music/disc2/track2.flac`. Pass absolute contained paths as individual argv elements, no shell. Omit `-a` for independent tracks; never use `-e` (AES77 loudest track, not integrated album loudness). `-s s` scans without writes, `-s i` scans and writes, `-s d` deletes gain information; `-O` emits stdout TSV and suppresses progress output, with no sidecar in Custom Mode; Easy Mode can write `replaygain.csv`. No `-S` (tag presence shortcut), `-Oa` (sort), `-Os` (Excel header) or `-p` (preserve mtimes). `-l` is integer -30 to -5 LUFS; validate actual integer inputs instead of relying on engine's permissive atoi conversion. Default sample peak, optional `-t` true peak; `-d` treats mono as dual mono. Custom mode's `-m` means maximum peak dB, not threads; use bounded concurrent independent Custom Mode jobs/processes within one coordinator operation (one by default). [CLI implementation and help](https://github.com/complexlogic/rsgain/blob/v3.8/src/rsgain.cpp#L178-L338), [help options](https://github.com/complexlogic/rsgain/blob/v3.8/src/rsgain.cpp#L440-L500), [limits](https://github.com/complexlogic/rsgain/blob/v3.8/src/rsgain.hpp), [TSV and write branch](https://github.com/complexlogic/rsgain/blob/v3.8/src/scan.cpp#L543-L624).

**TSV data and failure handling.** Seven fields by position: basename, integrated LUFS (2 decimal places), gain dB (2), normalized linear peak (6), peak dB (2), Sample/True, clipping-adjusted Y/N. Last row for album mode is labeled Album, with the same fields for the complete group; silence can use negative infinity and track zero gain/peak. The code writes unescaped basenames (not full paths), no quoting, in input order unless sorted; a file with no audio stream is dropped, an unsupported/missing path fails the entire input list, and a hard scan error returns before TSV generation. Exit status alone is not proof of success. Prevalidate names/path/size, reject tabs/newlines/CR as unsupported for this TSV contract, and map rows by validated sequential position (expected basename, row count, order, final album row, exact header and numeric values), never basename-only; duplicate basenames across discs are valid only when validated order/count makes assignment unambiguous. Treat incomplete/unexpected output, nonzero exit, warnings indicating omissions and changed fingerprints as invalid/incomplete; never assign ambiguously, silently discard files, or publish incomplete album measurements. For failing groups isolate valid tracks with single-file read-only scans, keep album deferred and continue unrelated groups. Run complete album as one invocation (handle argv length limits with an explicit unsupported/error result, not separate partial album integrations). [Source: file eligibility and errors](https://github.com/complexlogic/rsgain/blob/v3.8/src/scan.cpp#L129-L205), [TSV](https://github.com/complexlogic/rsgain/blob/v3.8/src/scan.cpp#L543-L624), [exit code](https://github.com/complexlogic/rsgain/blob/v3.8/src/rsgain.cpp#L324-L338).

**Measurement/cache/clipping.** rsgain computes track gain as target minus integrated LUFS (silent tracks special-case zero), and integrated album loudness with libebur128's multiple-track state, excluding silent tracks; album peak is the maximum track peak. Raw libebur128 measurement states are not exported by the CLI. Measure full album again when membership/content or measurement settings change; cannot reconstruct integrated album loudness from cached per-track LUFS or arbitrary batches. Store engine/build, peak method, mono policy, fingerprint/group signature, actual LUFS and peaks plus current profile results. Use the existing exact same-profile result on unchanged inputs for missing/stale tags, including selective apply without fresh scanning. Changed target or clipping policy can calculate a provisional preview from unchanged complete measurements, but rounded TSV values cannot guarantee exact engine rounding or exact near-threshold clipping for a new profile (particularly Q7.8 values). Reuse cached result if settings match or validated precision proves the requested result is unambiguous; otherwise reanalyze only affected tracks/groups with the new profile. No profile edit starts work. Native clip modes `-c n` off, `-c a` unconditional, `-c p` positive gain only (and the latter never lowers applied gain below zero); recommend `a` for the specified prevent policy, `n` for allow and exclusion assessment. Calculated normalized playback peak is linear peak × 10^(gain_dB/20), limit 10^(max_peak_dB/20), normally 1.0; displayed rounded output makes boundary decisions uncertain, so use the native `a` Y/N flag and adjusted gain for exact risk/prevention, and an unclamped `n` run when exact original gain is necessary (or reuse a matching valid cached one). Exclude at-risk tracks as an application policy, not an engine flag; defer every Album Gain/Peak change if any member is excluded, permit eligible Track-only scope as §11. Album protection uses a common gain adjusted by the maximum album peak, preserving relative track levels. Gain/peak tags are metadata; no guarantee of player clipping behavior. [Gain and clipping code](https://github.com/complexlogic/rsgain/blob/v3.8/src/scan.cpp#L492-L541), [loudness calculations](https://github.com/complexlogic/rsgain/blob/v3.8/src/scan.cpp#L654-L722), [upstream clipping rationale](https://github.com/complexlogic/rsgain/blob/v3.8/README.md#clipping-protection).

**Supported format vs safe writer.** v3.8's actual extension map is case-insensitive: .mp2, .mp3, .flac, .ogg, .oga, .spx, .opus, .m4a, .mp4, .wma, .wav, .aiff, .aif, .snd, .wv, .ape, .tak, .mpc, .dsf, plus .mka/.mkv/.webm only if TagLib is built with Matroska support. README notes Musepack SV8 only; HE-AAC/xHE-AAC availability depends on FDK AAC in the FFmpeg build. Actual decoding/tag safety must be fixture-tested per format, and audio-stream selection matters in multi-stream files. Include verified supported analysis extensions by default except the owner-approved Opus exclusion; separately expose supported/unsupported metadata and write capabilities. [Extension detection](https://github.com/complexlogic/rsgain/blob/v3.8/src/scan.cpp#L70-L103), [Matroska conditional](https://github.com/complexlogic/rsgain/blob/v3.8/src/rsgain.hpp), [codec notes](https://github.com/complexlogic/rsgain/blob/v3.8/README.md#supported-file-formats).

**Exact writes and rollback.** Do not use native `-s i` or `-s d` as a general mutation API: rsgain clears all known ReplayGain fields before applying new ones even in track-only mode (range/reference tags and legacy ID3 volume-adjustment frames may also be removed), cannot write precomputed arbitrary values, can modify Musepack RG packets, and can clear Opus header gain even before scanning succeeds. It does not expose a restore primitive. Prefer rsgain read-only plus format-specific Mutagen adapters to apply the selected, exact proposed decimal gain/linear peak values; rsgain formats these at 2 and 6 decimal places, respectively. Snapshot and restore individual related values/types/casing/multiplicity/absence, never generic delete-all, preserve album values when deferred, handle conflicting legacy gain fields explicitly and fail closed on ambiguous or unsupported values. Do not equate lossless tag edit with byte-identical entire files. [Write dispatch and ID3/APE/Opus behavior](https://github.com/complexlogic/rsgain/blob/v3.8/src/tag.cpp#L201-L289), [tag formats/clearing](https://github.com/complexlogic/rsgain/blob/v3.8/src/tag.cpp#L454-L825), [Opus scan-time header mutation](https://github.com/complexlogic/rsgain/blob/v3.8/src/scan.cpp#L232-L241).

| Format family | Candidate adapter and limitation |
|---|---|
| FLAC and Ogg Vorbis/FLAC/Speex | Vorbis-style comments with uppercase RG keys, list values; preserve picture blocks and unrelated fields. [Mutagen comments](https://mutagen.readthedocs.io/en/latest/user/vcomment.html). |
| MP2/MP3, WAV, AIFF, DSF | ID3 user-text (TXXX) keys; compare case variants and relevant legacy RVAD/RVA2. Mutagen defaults to ID3v2.4 and may translate existing frames; explicitly preserve v2.3/v2.4 using documented load/save strategy, skip unsupported versions/unknown or unpreservable frames unless tested. [ID3](https://mutagen.readthedocs.io/en/latest/user/id3.html), [WAV](https://mutagen.readthedocs.io/en/latest/api/wave.html), [DSF](https://mutagen.readthedocs.io/en/latest/api/dsf.html). |
| MP4/M4A | iTunes freeform keys `----:com.apple.iTunes:REPLAYGAIN_...`; preserve MP4FreeForm byte values/dataformat including lowercase variants and covers, guard ambiguous streams. [Mutagen MP4 API](https://mutagen.readthedocs.io/en/latest/api/mp4.html), [rsgain MP4 atoms](https://github.com/complexlogic/rsgain/blob/v3.8/src/tag.cpp#L734-L756). |
| WMA / APE / WavPack / TAK / MPC | ASF attributes for WMA; APEv2 for others; Mutagen documents APEv2 editing regardless of format, but detection and actual codec/container round trips differ. For MPC, rsgain additionally updates bitstream RG packets; defer writes unless conflicts and restoration can safely be handled. [Mutagen supported formats](https://mutagen.readthedocs.io/en/latest/), [ASF](https://mutagen.readthedocs.io/en/latest/api/asf.html), [rsgain writer](https://github.com/complexlogic/rsgain/blob/v3.8/src/tag.cpp#L540-L570). |
| Matroska/WebM | rsgain 3.8 uses target-scoped track/album REPLAYGAIN_GAIN/PEAK without a formal standard; no corresponding Mutagen support established. Analysis only until a safe writer exists; no new dependencies without owner approval. [rsgain release and writer](https://github.com/complexlogic/rsgain/blob/v3.8/src/tag.cpp#L798-L825), [Mutagen supported formats](https://mutagen.readthedocs.io/en/latest/). |

**Opus — excluded by owner decision, not an open gate.** RFC 7845 defines a decoder header gain and R128 comment gains. rsgain's native write modes can clear or change that header, and Mutagen's public OggOpus interface edits comments rather than header gain. To avoid format-specific complexity, do not implement Opus analysis, apply, remove, restore, R128 conversion or header editing in this release. Skip .opus and Opus streams in Ogg or other containers; confirm codec identity using approved metadata/engine capabilities before processing a container that may hold Opus, and fail closed if ambiguous. Do not silently include unsupported members in a partial album result. [RFC 7845](https://datatracker.ietf.org/doc/html/rfc7845#section-5.2.1), [rsgain Opus documentation](https://github.com/complexlogic/rsgain/blob/v3.8/README.md#opus-files), [Mutagen OggOpus API](https://mutagen.readthedocs.io/en/latest/api/oggopus.html).

**Licensing and gates.** rsgain BSD-2-Clause and bundled CRCpp notice; Mutagen GPL-2.0-or-later compatible with GPL-3.0-only project. FFmpeg licensing depends on actual build flags/dependencies, so do not assume the portable static build is distributable merely because it exists; its documented FDK AAC support needs specific license review. Prefer distro dynamic libraries, record exact sources/licenses and corresponding-source obligations for shipped image, including transitive components. [rsgain LICENSE](https://github.com/complexlogic/rsgain/blob/v3.8/LICENSE), [CRCpp](https://github.com/complexlogic/rsgain/blob/v3.8/LICENSE-CRCpp), [Mutagen metadata](https://github.com/quodlibet/mutagen/blob/release-1.48.1/pyproject.toml), [FFmpeg compliance](https://ffmpeg.org/legal.html). T01 must actually run version/help/fixture scan inside chosen container; T02–T04 verify stdout integrity, read-only bytes, clipping and profile-cache semantics including silence, corrupt/no streams and duplicate/unsafe names; T05 proves safe exact writes/restores, unrelated tags/artwork and audio payload preservation, ID3 versions, Opus exclusion (without touching its tags or header) and errors using disposable fixtures only. Unsupported/unsafe writes remain disabled and reported; no broad claim of format write support until verified.

### Web, persistence and scheduling — verified documentation, proposed implementation

- **Version candidates (2026-12-22).** FastAPI 0.168.3 ([release notes](https://fastapi.tiangolo.com/release-notes/)), Uvicorn 0.58.0 ([package metadata](https://pypi.org/project/uvicorn/)), SQLAlchemy 2.1.10 ([package metadata](https://pypi.org/project/SQLAlchemy/)), Alembic 1.20.1 ([package metadata](https://pypi.org/project/alembic/)) and APScheduler 3.11.4 ([package metadata](https://pypi.org/project/APScheduler/), [3.x history](https://apscheduler.readthedocs.io/en/3.x/versionhistory.html)). These are candidate pins, not an installed or proven combination. Their published Python requirements overlap on Python 3.12/3.13; choose the interpreter with the compatible pinned container/rsgain build, resolve and lock transitive dependencies in T01. Prefer minimal FastAPI and Uvicorn packages rather than optional standard/cloud extras. SQLAlchemy uses Python's built-in SQLite driver; no additional async DB driver is needed for this architecture.
- **SSE:** FastAPI's native `fastapi.sse.EventSourceResponse` and `ServerSentEvent` have been available since 0.135.0, with named events/IDs, JSON data, 15-second idle ping comments and no-cache/no-proxy-buffering headers ([SSE guide](https://fastapi.tiangolo.com/tutorial/server-sent-events/)). Prefer that native API; `StreamingResponse` is the fallback if a different compatible pin is needed. A single browser EventSource subscribes to progress across navigation. On connection/reconnection deliver the latest persisted job snapshot before live updates; do not imply replay of an event history that is not stored. Client closure disconnects only the subscription; work and cancellation belong to the server coordinator. Use short DB reads (offload synchronous DB/engine work rather than blocking the event loop) and release the session before yielding/waiting. Gate T01/T02/T08: verify headers/heartbeats, two clients, browser close/reconnect, restart reconciliation and cancellation using disposable data.
- **SQLite and workers:** one Uvicorn worker process ([worker guide](https://fastapi.tiangolo.com/deployment/server-workers/)), one in-process job coordinator and scheduler; all entry points acquire the same nonblocking operation lock before starting. Use synchronous SQLAlchemy sessions local to each thread/function, never a shared live session; file DB pooling is supported and foreign key checking needs `PRAGMA foreign_keys=ON` on every connection ([session concurrency](https://docs.sqlalchemy.org/en/21/orm/session_basics.html), [SQLite dialect](https://docs.sqlalchemy.org/en/21/dialects/sqlite.html)). Run migrations before enabling API operations/scheduling; Alembic batch operations implement SQLite table-rebuild migrations when needed, with special care for referencing foreign keys and data conservation ([batch documentation](https://alembic.sqlalchemy.org/en/latest/batch.html)). Keep transactions short, configure a bounded busy timeout, do not hold transaction/session across rsgain execution, music-file writes or SSE sleeps. Persist the DB on local, writable /config, not SMB/NFS. WAL allows concurrent readers and one writer but has checkpoint constraints and a rare concurrent write/checkpoint corruption race that upstream fixed in SQLite 3.51.3 or backports 3.50.7/3.44.6 ([SQLite WAL and fix](https://www.sqlite.org/wal.html#the_wal_reset_bug)). **Do not enable WAL on an unverified runtime**; use rollback journaling initially, or enable WAL only with confirmed patched SQLite and local storage. In T01 record runtime `sqlite3.sqlite_version` and distro patch evidence, prove migration/FK checks and data persistence; no filesystem+DB transaction atomicity.
- **Schedules:** use the explicitly versioned 3.x APScheduler API, not 4.x examples. 3.11.0 added ZoneInfo and CalendarIntervalTrigger; 3.11.1–3.11.4 contain DST and scheduler wake-up fixes ([history](https://apscheduler.readthedocs.io/en/3.x/versionhistory.html)). APScheduler supports persistent SQLAlchemy job stores, but serializes jobs; job stores must not be shared among schedulers. Its `max_instances` is per scheduler job, not global; misfire grace and coalescing can still cause delayed/catch-up execution ([user guide](https://apscheduler.readthedocs.io/en/3.x/userguide.html)). Proposed simpler implementation: make application Automation rows in SQLite the authoritative persistent schedule definitions; rebuild ephemeral scheduler registrations at startup using only future occurrences, not missed ones. Use stable IDs/replacement when updating enabled schedules. Callback should atomically claim the same coordinator as manual requests and immediately dispatch accepted work, or promptly persist `Skipped — another job is running` when busy; never put the expensive job itself in a scheduler queue. Do not rely solely on per-job `max_instances=1` or coalescing. Define how late/misfire occurrences are discarded; no catch-up on restart or after overlap. Test simultaneous schedules, scheduling during manual work, disable/edit/restart, downtime and scheduler failure. Persist local recurrence configuration; store actual execution timestamps separately in UTC.
- **Wall clock:** APScheduler CronTrigger follows local wall-clock time, so DST gaps and folds can cause missed/repeated occurrences ([CronTrigger](https://apscheduler.readthedocs.io/en/3.x/modules/triggers/cron.html#daylight-saving-time-behavior)). CalendarIntervalTrigger supports day/week/month calendar increments, skips invalid dates and missing DST instants, and uses the earlier instant of a repeated hour ([CalendarIntervalTrigger](https://apscheduler.readthedocs.io/en/3.x/modules/triggers/calendarinterval.html)). Proposed conservative policy: an absent day (e.g. February 31) or nonexistent spring-forward time is skipped; repeated fall-back time executes at most once (earlier instant); no catch-up. CalendarIntervalTrigger with properly selected anchor dates is a candidate, but verify next-occurrence computation strictly after current time at startup and after edit. Recommend using an IANA zone with complete local tz database; a bind-mounted /etc/localtime may not identify the zone name, so verify effective zone and offset and document optional `TZ=Europe/Rome` (example only; no assumed owner timezone) when automatic detection fails ([Python ZoneInfo](https://docs.python.org/3/library/zoneinfo.html), [tzlocal Docker notes](https://github.com/regebro/tzlocal#notes-on-docker)). Never silently schedule writes with an unverified timezone. T06 must validate selected weekday/day/time, short months, both DST transitions, restart and displayed next execution. Document the recurrence policy; these are design recommendations for explicit approval if treated as a material behavior decision.

### Local frontend assets — verified library APIs and proposed pins

- **Tabulator 6.7.1** ([releases](https://github.com/tabulator-tables/tabulator/releases), [MIT license](https://github.com/tabulator-tables/tabulator/blob/master/LICENSE)). Set a bounded table height and use its virtual renderer; virtual DOM limits rendered rows, not transferred or retained data ([virtual renderer](https://www.tabulator.info/docs/6.x/virtual-dom/)). For a fully loaded dataset, `table.download("csv","results.csv",{},"active")` exports filtered loaded rows, not only visible rows; the CSV exporter needs no spreadsheet library ([download row range](https://www.tabulator.info/docs/6.x/download/)). Remote pagination instead retrieves pages from the server ([pagination](https://www.tabulator.info/docs/6.x/page/)); built-in downloads cannot include unloaded data. Start with local virtualization if measured catalog size allows; if using remote pagination/filtering, provide CSV from an API using the identical server-side filter/sort definition across all matches, not just the current page; define selection scope explicitly. Escape untrusted metadata as text in UI. CSV quoting alone is insufficient against spreadsheet formula injection; sanitize textual cells using a documented policy, including dangerous leading control characters and full-width variants, with proper standard CSV field quoting; keep genuine numeric fields numeric and verify in disposable fixtures. See [OWASP CSV Injection](https://community.owasp.org/attacks/CSV_Injection), which also documents limitations of escaping when spreadsheet apps resave files.
- **Wunderbaum 0.14.1** is a candidate corresponding to its explicitly versioned [API reference](https://mar10.github.io/wunderbaum/api/index.html); [changelog](https://github.com/mar10/wunderbaum/blob/main/CHANGELOG.md) shows newer work; reconcile version and docs when pinning. Upstream calls it beta; it is MIT, framework-agnostic, ES6 ESM/UMD, supports multiple selections and keyboard use ([repo](https://github.com/mar10/wunderbaum), [quick start](https://mar10.github.io/wunderbaum/tutorial/quick_start/)). Return child nodes from validated folder-list endpoints via `lazyLoad` on expansion and use the explicit multi-select mode ([initialization](https://mar10.github.io/wunderbaum/tutorial/tutorial_initialize/), [events](https://mar10.github.io/wunderbaum/tutorial/tutorial_events/), [selection](https://mar10.github.io/wunderbaum/tutorial/tutorial_select/)). The browser never has the complete tree; the backend must resolve selected root-relative folder scopes, deduplicate overlaps and enumerate descendants safely ([concepts](https://mar10.github.io/wunderbaum/tutorial/concepts/)). Default quick-start icons rely on Bootstrap Icons, a separate package not approved. Avoid it: customize `iconMap` with trusted local Lucide icons (HTML markup or CSS classes supported); use no untrusted node markup ([custom rendering](https://mar10.github.io/wunderbaum/tutorial/tutorial_render/)). Verify exact icon markup, folder-selection semantics, keyboard behavior and lazy errors in the pinned version.
- **Tabler 1.8.5** ([releases](https://github.com/tabler/tabler/releases), [MIT](https://github.com/tabler/tabler/blob/dev/LICENSE)): use the compiled core CSS/JS and existing responsive/dark components, customize tokens; Bootstrap ships within the approved Tabler package. Vendor only used core artifacts, any referenced local fonts/images and their notices, not demo extras/plugins such as ApexCharts ([core README](https://github.com/tabler/tabler/blob/dev/core/README.md), [package contents](https://github.com/tabler/tabler/blob/dev/README.md)). No frontend build framework required. **Chart.js 4.6.3** ([releases](https://github.com/chartjs/Chart.js/releases), [MIT](https://www.chartjs.org/docs/latest/)): use local `chart.umd.min.js` and numerical/category axes for distribution bins, no additional time adapter ([script integration](https://www.chartjs.org/docs/latest/getting-started/integration.html)). **Lucide 1.92.0** ([releases](https://github.com/lucide-icons/lucide/releases)): use selected local SVG assets (smallest footprint) or vanilla JS if needed; retain ISC plus MIT notices for Feather-derived icons ([license](https://lucide.dev/license/)). **JetBrains Mono 2.304** ([release](https://github.com/JetBrains/JetBrainsMono/releases), [font license](https://github.com/JetBrains/JetBrainsMono/blob/master/OFL.txt)): bundle needed WOFF2 font weights with local @font-face and preserve OFL 1.1/copyright text; fonts remain OFL, not relicensed GPL.
- License baseline: FastAPI, SQLAlchemy, Alembic and APScheduler MIT; Uvicorn BSD-3-Clause (see the above package metadata); SQLite [public domain](https://sqlite.org/copyright.html). Frontend MIT/ISC and separate unmodified OFL fonts compatible with distribution alongside GPL-3.0 app, retaining their original licenses. T01/T09 must inspect exact version assets and actual resolved transitives, OS/engine packages and bundled JS code (including embedded Bootstrap dependencies), inventory versions/checksums/licenses/required notices and verify no runtime CDN/network requests. The proposed static assets avoid a frontend package toolchain and unnecessary dependencies. Record actual asset weights, browser compatibility, measured large catalog performance and license review from pinned artifacts; none have been downloaded, built or runtime-tested by this research.

### Remaining implementation verification gates

- Opus is excluded entirely as decided by the owner. No further owner decision or special tag convention required.
- Other formats: enabled for analysis as supported by the actual engine build, not automatically certified for writes. Enable write/remove/restore for each format only after safe fixture validation. An album with deferred members must not receive inconsistent album tag updates.
- Runtime verification remains in T01–T09. Do not rerun this entire documentation research unless an actual implementation gate, dependency change or inconsistency requires it. Confirm engine CLI/TSV, codec/build support, exact package versions, local assets, database behavior, schedule recurrence, round-trip tagging and restore with safe disposable fixtures. Record outcomes in tickets. No real library writes, deployment or installation were performed during planning.

## 13. Codebase design — modules, interfaces and data flow

Design completed 2026-12-22 using the Codebase Design skill. Prefer depth: a small interface (including invariants and error behavior) hides substantial implementation; a seam exists where behavior actually varies. Seek leverage and locality, not more classes or layers.

### Architecture and scope

One modular Python application, one Uvicorn worker, one container, one SQLite database. Considered splitting scanner, writer and scheduler into processes/services versus keeping them in-process. Use the latter: a single coordinator naturally prevents overlap, reuses workflow and progress, and avoids an extra queue, IPC, worker service or another database. rsgain itself is an external local subprocess, not a server. Keep one package with ordinary Python modules/subpackages, no generic repository layer, plugin system, message bus, distributed lock or task framework. The outline below names responsibilities, not mandatory directories or classes; combine related helpers until real separation earns its cost.

| Module | Small interface (illustrative Python names) | Responsibility hidden from callers |
|---|---|---|
| Catalog | `browse(folder)`, `reconcile(scope, options)`, `resolve_tracks(selection)` | Safe root-relative identities; live enumeration, metadata/codec eligibility, exclusions, stat fingerprints, incremental reconciliation, album identity/completeness and affected-result invalidation. Returns validated tracks, album groups and explicit errors; does not launch rsgain or write music. |
| Analysis | `analyze(group, profile, force=False)` | Select or reuse a valid measurement/result; run read-only rsgain with bounded work, validate output and compute/verify gains, peaks and clipping outcomes per track and album. Cancel between groups; no tag mutation. |
| Tag operations | `plan(selection, action, result_or_history)`, `execute(plan)` | Calculate exact field-level changes under approved profile/scope or rollback target; fresh stat/tag validation; album coherence; persist write intent; use Mutagen for format-specific snapshot/write/remove/restore and read-back; return per-file outcome. One shared path for manual and automated writes. |
| Jobs | `start(request)`, `status(job_id)`, `cancel(job_id)`, `events(job_id)` | Validate snapshot/scope and acquire one global operation lock; orchestrate Catalog, Analysis and Tag operations; preserve progress, cancellation, errors/history and restart reconciliation. Manual and scheduled work use the same interface. |
| Settings and automations | Settings/profile/schedule CRUD and `start_due(automation_id)` | Persist configuration, profile reference guards and calendar rules; schedule future runs with APScheduler and dispatch requests to Jobs; never run analysis/writes itself. |
| Persistence | SQLAlchemy models, migrations, explicit transaction/session helpers; no generic CRUD repository wrappers | Database schema, indexes, foreign keys, short transactions, catalog/analysis retention vs durable job history and mutation records; each operation owns its transaction scope. |
| Web | FastAPI routes and local static frontend, thin request/response mappings | Input mapping, status/errors, folder browsing and view queries; server-controlled scope and confirmation; SSE progress and shared UI state; no business decisions in JS or routes. |

### Workflow and contracts

- The normal user workflow is **choose folder(s) → choose profile → Analyze and Apply**. One job performs analysis followed by eligible tag writes, with the previously approved confirmation and explicit scope; it is not two manual steps. Analyze-only follows the same pathway up to saved results. Applying a prior analysis, removing tags and restoring from History use the same Jobs/Tag operations interfaces; no duplicated writer or scheduler implementation.
- A job request identifies an operation (analyze, analyze-and-apply, apply, remove, restore), root-relative folder scope or explicit track selection, selected profile and applicable confirmed scope/operation parameters. A full scan is a flag on analysis rather than another engine. At start, Jobs snapshots immutable effective options and library identity and returns a job ID; an active job rejects competing manual requests, while a scheduled conflict is recorded as skipped without queuing.
- Catalog supplies a deduplicated write scope and full candidate analysis groups. Inspect applicable directory/disc structure and cached release membership to find other known album members without decoding unrelated songs. Explicitly distinguish verified complete, incomplete, ambiguous and independent tracks. No silent whole-library scan, no network lookup, and no fabricated complete album. When a group cannot be established confidently, analyze/apply eligible tracks only and report deferred album gain. Opus or other known unsupported members cannot simply be excluded from a supposedly complete album. Validate selected paths and file identity again at I/O; no outside-root paths, untrusted symlink traversal or shell interpolation.
- Analysis returns real typed measurements and profile-specific results (current, stale, unavailable, or error). Cached measurement validity includes library identity, path/fingerprint, engine/config and album membership. Use cached exact same-profile results for missing or stale tags without another decode. If a changed setting cannot be derived safely from stored precision, reanalyze only affected tracks/groups. Keep previous valid records when an attempted scan fails. Do not apply a stale result.
- Tag operations plans use exact values and field presence, not a second hidden analysis or native rsgain writer. Keep measured album scope separate from confirmed write scope; the plan records any deferred album fields and reasons. A manual confirmation identifies the intended snapshot/selection, not arbitrary gain values from the browser. At execution recheck current tags/stat and the entire intended album group before changing album fields; only explicitly permitted files/fields may change. If an album write fails midway, stop further album-field writes in that group, report partial results, preserve durable per-file rollback information, and continue unrelated eligible work. Multi-file atomicity is not promised.
- A verified mutation record stores prior state (including absent keys), expected post-state, identity/fingerprint and observed outcome before/after actual write. Persist intent in a committed DB transaction before touching audio; after mutation, reread, reconcile and update cached own-write fingerprint. Do not hold a DB write transaction across disk writes or engine work. On restart, mark interrupted job; compare pending intent with observed tag state/fingerprint and record conservative conflict/uncertain status if not provable. Do not automatically replay writes or claim success solely from expected tag values after a process crash. User cancellation stops new work and lets an active metadata mutation complete/read-back (unless external failure). No automatic rollback of committed files.
- Rollback checks current library identity, path, latest tracked fingerprint and outstanding mutation order; a successful undo marks that specific original mutation as undone, retains the restore event, and advances the current fingerprint. Earlier outstanding entries may then be undone only if the expected tag state matches and all intervening changes are known verified operations. Never reset history protection after a detected external change or library replacement. All restore operations use the same safe writer, not a second special-case implementation.
- Jobs persists progress and terminal result independent of client connection. Use a single SSE connection for current snapshot and subsequent updates; reconnect obtains latest persisted state. Background work runs outside the async request/event stream; progress is throttled rather than one DB update per tiny event. Close/reload UI without killing operations. History reports actual counts/status including individual failures and exclusions; independent reads remain available during work.
- Automations persist definitions in app SQLite, rebuild future-only APScheduler registrations after restart, use approved local recurrence semantics, and invoke Jobs with a fresh immutable snapshot. No queue/catch-up after conflicts. Profile edits do not start jobs.
- Keep the UI as shared layout + vanilla JS page modules; reuse Tabler for layout/theme, Wunderbaum for folder selection, Tabulator for the Library table, Chart.js for Dashboard distribution, local Lucide icons/fonts. A small shared request/progress helper is useful; no frontend framework/store or duplicated logic. One catalog query definition for filtering and complete export if server-side paging is necessary.

### Persistence minimum and seams

Use §11 as the conceptual model. Prefer ordinary SQLAlchemy tables with indexes for track identity (library + normalized relative path), album membership, job history and outstanding mutations. Keep current cached results separate from historical snapshots/rollback records; delete only analysis/catalog data on reset, never cascade-delete history. Store operation snapshots and format-specific structured tag values as JSON when appropriate, not a new domain abstraction for every field. Avoid a migration plan beyond the schema needed for current tickets. Keep dependency creation centrally in app lifespan/startup so tests can create the same modules with temporary roots, SQLite files and engine executable. Use standard connections/sessions per thread and short transactions.

- In-process dependencies: scope deduplication, profile rules, eligibility, album completeness and rollback ordering remain internal implementation; no injected port solely for pure code.
- Local-substitutable dependencies: real SQLite temporary database and disposable filesystem roots are test stand-ins for persistent appdata and music; no remote database adapter or mock filesystem required.
- Actual local subprocess seam: rsgain executable is configurable for the test environment; the Analysis interface hides argv, output parsing and engine lifecycle. Exercise the real pinned executable for its contract; use a small controlled subprocess/test substitute only to induce failures that cannot be reliably reproduced. Do not add a generic engine plugin interface.
- Actual format variation: Mutagen format-specific handlers are internal to Tag operations. Select by detected verified format. All handlers follow the same field-level snapshot/write/read-back contract; callers never choose the handler or manipulate raw tags. Unsupported format returns a clear outcome. Do not create a speculative second implementation of each handler.
- No remote-owned services or true external runtime dependencies. No remote ports/adapters required.

### Verification surfaces and design trade-offs

Keep tests on the observable interfaces: Jobs with temporary library/database (scan, incremental cache, apply, overlap/cancel/restart); Tag operations with real disposable audio files (field-level changes, album scope, rollback, unrelated metadata/artwork/audio integrity); Analysis with pinned rsgain (TSV, clipping and failures). Test deeper implementations through these surfaces rather than duplicating internal helper tests. Follow §§9/14 for permission and actual verification evidence. These design choices are intentionally simple and do not require new user-facing options, changes to the agreed workflow or additional dependencies.

## 14. Acceptance stories and test policy

### User stories (v0.1.0)

The actor in these stories is the local music-library owner. All requirements remain defined in §§1–13; these stable IDs are for traceability into tickets, not additional product scope.

1. **US01** — As the owner, I want to run Gainflow in one Docker container on Unraid with configurable port 8472 and mounted music/appdata, so that installation fits my existing NAS.
2. **US02** — As the owner, I want a local English UI with no registration or external services, so that I can use it directly on my trusted network.
3. **US03** — As the owner, I want a lazy folder tree with single/multiple folder or whole-library selection, so that I can scan exactly the music I choose without duplicates or access outside the music root.
4. **US04** — As the owner, I want Analyze to measure loudness without writing music files, so that I can review results safely.
5. **US05** — As the owner, I want Analyze and Apply to analyze and tag eligible music in one job, so that routine normalization requires no extra manual step.
6. **US06** — As the owner, I want incremental analysis to skip unchanged valid tracks and analyze new/modified ones, so that adding music does not require decoding the entire library again.
7. **US07** — As the owner, I want a confirmed Full scan to force fresh measurement, so that I can refresh analysis when necessary.
8. **US08** — As the owner, I want deleted, moved, replaced and inaccessible tracks handled according to the actual observed library state, so that stale results do not silently become valid or disappear on an unavailable mount.
9. **US09** — As the owner, I want an explicitly confirmed library replacement to isolate the old catalog and rollback history, so that a different mount cannot inherit old tag operations.
10. **US10** — As the owner, I want correct album grouping (including multidisc and different releases), so that relative track loudness is preserved within the actual release.
11. **US11** — As the owner, I want tracks without an Album tag to be treated independently and partial/incomplete album groups to defer album writes unless the approved scope permits them, so that an individual selection never changes unselected tracks silently.
12. **US12** — As the owner, I want common ReplayGain/streaming-inspired preset targets and editable, duplicable custom profiles, so that I can choose a reusable loudness policy without typing engine flags.
13. **US13** — As the owner, I want profile and settings edits to affect future jobs only and referenced profiles protected from deletion, so that active jobs, schedules and historical records remain consistent.
14. **US14** — As the owner, I want separate Track and Album Gain choices, both enabled by default where eligible, so that my player can normalize singles or whole albums appropriately.
15. **US15** — As the owner, I want prevent/allow/exclude clipping policies and clear risk results, so that I can choose how to handle loudness targets and retain album consistency.
16. **US16** — As the owner, I want measured LUFS, peaks, proposed and existing tags shown separately, including stale, missing and error states, so that I know what will change.
17. **US17** — As the owner, I want reusable current measurements to support a fresh profile or missing tags where technically possible, so that unnecessary repeated scans are avoided.
18. **US18** — As the owner, I want confirmed selective apply, overwrite and remove from Library, so that I can correct chosen tracks without altering unrelated fields or files.
19. **US19** — As the owner, I want old ReplayGain values and their absence saved before each mutation and the written values checked, so that I have accurate restore information.
20. **US20** — As the owner, I want to restore a whole operation or selected eligible tracks newest-first, so that I can undo changes without overwriting newer or external changes or breaking album consistency.
21. **US21** — As the owner, I want corrupt/unsupported files, Opus, clipping exclusions and partial failures reported while other eligible tracks continue, so that one problematic file does not ruin the job.
22. **US22** — As the owner, I want a compact Dashboard with counts, measured statistics, distribution, clipping and latest results, so that I can understand the library without opening a massive table.
23. **US23** — As the owner, I want sortable, filterable, virtualized detailed results and multi-selection, so that I can locate and operate on the required tracks.
24. **US24** — As the owner, I want CSV export of all matching filtered results (not just visible rows), so that I can inspect the data externally.
25. **US25** — As the owner, I want progress, current activity, counts, estimated time when available and errors across pages, so that I can follow long scans even after navigating elsewhere.
26. **US26** — As the owner, I want to cancel safely, close/reopen the browser and reconnect, so that completed results and server-side work are not lost or undone unexpectedly.
27. **US27** — As the owner, I want persisted jobs and conservative restart reconciliation, so that interruptions are accurately reported without automatically repeating writes.
28. **US28** — As the owner, I want independent enable/disable schedules for selected folders and profiles, with daily/weekly/monthly local times and next-run display, so that I can automate routine incremental analysis.
29. **US29** — As the owner, I want scheduled tag writing to require explicit opt-in and overlapping jobs to be skipped without backlog, so that automation remains predictable.
30. **US30** — As the owner, I want History with date, duration, profile/scope, status, outcomes, errors and restores, so that I can audit earlier work.
31. **US31** — As the owner, I want history retained until confirmed deletion with an explicit rollback-loss warning, so that recovery is not removed accidentally.
32. **US32** — As the owner, I want a confirmed analysis reset independent of history, tags, profiles and schedules, so that I can rebuild only the disposable analysis/catalog data.
33. **US33** — As the owner, I want configurable audio formats (excluding Opus), analysis thread count (one by default), dark/light themes and a compact responsive UI with keyboard access, so that Gainflow fits my NAS and my preferences.
34. **US34** — As the owner, I want an accurate README, version changelog, license and third-party notices, so that installation, supported formats, limitations, backups, local-only exposure and maintenance status are clear.

### Testing decisions

Use the three highest practical verification seams established in §13: Jobs for end-to-end workflows with a disposable library/DB, Tag operations for real metadata round trips, and Analysis for the pinned rsgain CLI contract. Do not design additional seams purely for tests. There is no existing Gainflow code or test suite verified at this planning stage; inspect the actual repository before implementation and reuse any applicable existing checks. Good tests assert user-observable behavior or persisted outcomes and verify actual files where required. No test on the owner's library.

TDD plan (2026-12-22). The following three existing public seams are approved for verification. No new interface, service or runtime dependency is needed.

| Seam | What it verifies | What it does not prove |
|---|---|---|
| Jobs and public application responses | Actual job lifecycle, catalog/results, scope, profile snapshots, persistence, scheduling, History and export using disposable music and SQLite | Browser appearance or every engine/format detail |
| Tag operations | Exact apply/remove/restore outcomes, preserved audio payload, unrelated metadata and artwork, stale guards and interrupted writes using actual files | Playback normalization by every third-party player |
| Analysis | Pinned real rsgain read-only CLI contract, supported codecs, TSV, measured values and clipping behavior | Correct tag writes or browser interactions |

Use the smallest real behavioral test at an approved seam for each vertical slice. Observe the expected failure first, implement just enough to pass, rerun it and proceed. Never write the whole test suite before implementing. Test names describe observable behavior; expected values come from the approved specification, fixed examples or independent fixture reads, not the same implementation formula. Avoid private-helper tests, internal call-count mocks and direct DB assertions that bypass public outcomes. Handle refactoring in a separate review step. Use real temporary SQLite and files; only substitute system boundaries (e.g. time or subprocess failure) when necessary. Do not mock a successful integration to certify a real format. Reuse existing test facilities or, if approved, Python's standard-library unittest and focused reusable scripts. No added test packages, browser automation, FFmpeg runtime dependency or dedicated test infrastructure. Seam approval does not override §9 permission requirements for new scripts/tooling. Request consolidated approval when needed.

#### First behavioral checkpoints by ticket

| Ticket | First observable case (extend one case at a time using ticket acceptance) |
|---|---|
| T01 | Disposable container exposes the app, preserves settings after restart and obtains a valid measurement from real rsgain without changing the input. |
| T02 | Selected folders yield results once per eligible track; corrupt and Opus inputs are reported without stopping valid tracks or writing bytes. |
| T03 | Repeating a scan reuses valid results; a modified file and changed album membership invalidate only affected results; Full scan remeasures. |
| T04 | A profile edit starts no job; preview changes correctly with target and clipping policy, without mutating files or a running snapshot. |
| T05 | A known fixture starts with an existing or absent ReplayGain field; approved apply records prior state, changes allowed fields, verifies the result, and restore returns the exact prior field presence/value. Extend to album scope, failure and stale/history guards before enabling each format. |
| T06 | A due schedule dispatches the same job path; a concurrent job is skipped rather than queued. Control the clock for recurrence and restart scenarios. |
| T07 | Filtered public results and CSV contain the expected complete selection; visually check actual UI separately, including keyboard, theme and responsive layout. |
| T08 | On interruption/restart the persisted public state is truthful, no mutation is replayed, and completed history survives analysis reset. |
| T09 | A clean disposable installation follows README and the finished workflow; verify the declared supported formats and limitations against earlier evidence. |

For T05 use synthetic or explicitly disposable copied fixtures for each enabled format, with known tags (including absence), artwork and unrelated metadata. Compare decoded or encoded audio payload using a reliable format-appropriate independent method; whole-file byte equality is suitable for read-only analysis, not for successful tag writes. Test read-back, failure and restore on those copies only; never use the live music share. If a necessary fixture, engine feature or verification method is unavailable, disable the affected write capability and record the gate rather than adding a dependency or pretending it passed. Test cancellation/crash at controlled boundaries; never force interruption on real music. Remove temporary artifacts after checks.

Record the test/check and outcome inside its ticket under §16, including an observed red/green result where automated TDD is approved, verified formats and remaining gaps. Manual or temporary checks permitted by §9 remain valid evidence but are not claimed as automated TDD. At the end of planning, all implementation tickets and verification gates were pending.

Critical verification: cover all approved domain rules (§11), all stories above and ticket acceptance criteria (§15). In addition to the first checkpoints, check traversal, symlinks, unusual filenames and duplicate selections; partial/unavailable enumeration; Opus in other containers; independent and incomplete albums; profile changes and missing tags with valid measurements; exact field absence on restore; external edits and newer mutations blocking stale restore; restart/overlap/cancel; cache reset preserving history; and filtered CSV with formula-like metadata. Verify actual supported formats using disposable fixtures. Multi-file writes are not atomic.

## 15. Implementation tickets — local tracker

To Tickets breakdown (2026-12-22). Retain the nine previously established stable ticket IDs and the single-document tracker. Each ticket is a vertical slice with a demonstrable user outcome, not a separate database/backend/frontend phase. Keep implementation checkpoints within a ticket if its work needs several sessions. The acceptance checkboxes below are initially unchecked: tick only after observing the required behavior, and persist evidence/limitations with the ticket. All implementation tickets are Pending, not completed by planning. Use the existing approval rules in §§9/14; no remote issues, separate ticket files or automatic commits.

Only immediate blocking edges are listed (transitive blockers apply automatically). Work the first unblocked incomplete ticket by ID unless a real blocker makes another independent ticket preferable. T01 is the initial frontier; T06 and T07 become independently available after T05. Do not start a later write capability before the identified safety prerequisites are verified. No new dependencies or product requirements are implied.

### T01 — Runnable foundation and verified engine contract
Blocked by: none. Status: Completed.
Stories: US01, US02, US33 (foundation), US34 (foundation).

Checkpoint 2026-12-22 — Empty application tree. Added AGENTS.md and GPLv3, resolved §12 Python pins with uv for CPython 3.13 Linux x86_64 (21 packages, requirements.in → requirements.txt with hashes). Verified rsgain source archive SHA256 and Tabler npm integrity. Docker CLI absent even outside sandbox, WSL absent. Next implement startup, migration and shell, then check what is possible without Linux containers.

Checkpoint 2026-12-22 — Dockerfile, compose.yaml, gainflow/main.py, database.py and Alembic revision 0001 added. Binary-only resolution confirms the same Python pins. No runtime evidence yet. Next finish local assets, installation notes and syntax checks.

What to build: the owner can start Gainflow on the NAS or a disposable local environment, see the English app shell and persistent settings, and know the bundled engine is available. Resolve and lock compatible approved dependencies, complete the applicable engine/format contract checks (§12), create AGENTS.md as specified in §9, and document the local install parameters. No real library access.

Acceptance:
- [x] A single container starts on default host port 8472 (configurable); music/appdata mounts and permissions are documented and safe.
- [x] The web shell loads local assets without an external runtime service or login.
- [x] Database migrations initialize persistent settings; a restart preserves them.
- [x] Pinned engine version, actual codec/format capability and read-only TSV/clipping contract verified against disposable fixtures; candidate pins, dependency licenses and observed limitations recorded.

Checkpoint 2026-12-22 — English theme form, local Tabler CSS, README, THIRD_PARTY_NOTICES.md and ignore rules added. CPython 3.13 compileall and node --check passed. Static CSS inspection found no external imports or non-data URL references. No browser or application runtime check. PyPI license metadata reviewed. Debian runtime packages, actual wheel notices, SQLite version/patch status and linked codecs remain unverified. WAL disabled. No music accessed.

Blocked on access to a Linux Docker Engine with Compose. Next resume T01 with separate disposable bind directories. Validate Compose, build and start on 8472 and an alternate port, check non-root identity, mount failures, local assets, settings validation, initial migration/FKs and saved theme after restart. Inspect image inventory, SQLite and rsgain --version/custom -h and linked libraries. Run §12 Custom Mode on disposable codec and clipping fixtures, checking exit status, stderr, exact TSV, album/peak results, unchanged hashes and no sidecars. Record actual outcomes here before marking any criterion complete. T02 untouched.

Checkpoint 2026-12-23 — Docker Desktop reachable, Compose v5.8.1. Local build started for isolated T01 checks.

Checkpoint 2026-12-23 — Fixed build by guarding rsgain's optional taglib_config.h include (absent on Debian TagLib 2.0.2, no Matroska). Fresh config initialized dark, PUT light on loopback 18472 persisted through Compose recreation on 8472 and restart. Invalid theme rejected (422). UID:GID 10001:10001. GET / and all three local CSS/JS resources returned 200 without authentication. Browser review left to owner. Next check mounts and synthetic measurements.

Checkpoint 2026-12-23 — T01 completed for the documented setup with existing, separate directories. Compose config validated. Inspected both RW binds and read-only /etc/localtime (Docker VM UTC, not Windows local time). Windows limitation: even with create_host_path: false in resolved config, Docker Desktop created deliberately missing Windows source directories on both run and up. Check both host paths exist and point at intended data BEFORE Compose. The container cannot distinguish newly created from intentionally empty directories. Never infer library identity from mount success. No NAS verification.

Image ebe5eb524e84 passed pip check, startup migration and foreign_key_check. SQLite 3.46.1 (Debian 3.46.1-7+deb13u2), DELETE journal, WAL backport unconfirmed. rsgain --version and custom -h passed. Dynamic libebur128 1.2.6, libavcodec 61.19.101, libavformat 61.7.103, TagLib 2.0.2. Package inventory in /usr/local/share/packages.tsv, both rsgain licenses present. See THIRD_PARTY_NOTICES.md for license groups. Full redistribution review remains open for T09.

Real Custom Mode -s s -O at -18 LUFS, 0 dB ceiling, 13 synthetic files generated by disposable Debian FFmpeg. Exit 0, no scan diagnostics, seven TSV fields (leading space in fifth header " Peak (dB)"), ordered rows plus Album. WAV, AIFF, FLAC, WavPack, MP2, MP3, Vorbis OGG, WMA, AAC M4A/MP4 and ALAC M4A measured. Speex SPX returned -11.55 LUFS but native FFmpeg and libspeex sample peaks diverged (+14.1 vs -17.3 dBFS), keep unverified. No claims for other formats or writes. Opus excluded.

Burst WAV -21.05 LUFS, peak 0.999756, gain +3.05 N with -c n, 0.00 Y with -c a. FLAC -21.07 LUFS, +3.07 N. Pair Album -21.06 LUFS, +3.06 N → 0.00 Y. Burst -t -d True peak 1.000595, -0.01 Y (a), 0.00 Y (p). All SHA256 unchanged, no sidecars. Removed synthetic files and temporary helpers. Left gainflow-gainflow-1 running on 127.0.0.1:8472 with empty music and persistent config under %TEMP%\gainflow-t01-23dec-8a3c for manual review. Stop here per owner. T02 untouched.

### T02 — Browse and analyze a selected library
Blocked by: T01. Status: Completed.
Stories: US03, US04, US10–US11 (initial grouping), US16 (initial display), US21–US23 (initial results), US25–US26 (basic progress/cancel).

What to build: the owner browses a folder tree, selects one or more folders or the whole music root and runs a real read-only Analyze job with the default profile. See its progress and results in Library and a compact Dashboard; no write actions enabled. Follow §§3–7, 11–14.

Acceptance:
- [x] Root containment, deduplicated selections and supported codec checks prevent unsafe or duplicate processing; Opus skipped and reported.
- [x] Discrete/album measurements are returned from the real engine; no falsely complete album result.
- [x] Measured values, proposed and existing tags (absent where appropriate), corrupt/unsupported/error states and counts are visible and persisted.
- [x] Analysis leaves fixture music content and metadata unchanged; errors do not stop unrelated eligible tracks.
- [x] Progress visible across navigation, cancellation preserves completed valid results, and browser disconnect does not cancel the job.

Checkpoint 2026-12-23 — Resumed from T01. Implement only read-only Analyze, initial grouping, persistent job/results, Library and compact Dashboard. Use approved stack and disposable Docker data.

Checkpoint 2026-12-23 — Baseline GET /api/folders returned 404. Added catalog.py and analysis.py. With disposable FFmpeg fixtures in Docker, verified rsgain reads descriptor-backed aliases, FLAC -21.76 LUFS/+3.76 dB vs existing +1.50. Silent album engine output has infinite gain, defer it. Next migration, jobs, API and UI.

Checkpoint 2026-12-23 — Added revision 0002, jobs.py and API routes. Docker disposable config, POST overlapping Demo scopes yielded 17 unique rows (13 measured, 3 skipped Opus including Ogg and MP4, 1 corrupt, 1 album deferred); /api/events served JSON snapshot with no-cache and buffering disabled. Next UI, safety and cancellation checks.

Checkpoint 2026-12-23 — Library, Dashboard and shared SSE controls added; node --check passed. Docker API rejected traversal, absolute paths and symlink escape (400), overlapping jobs (409). Cancelled at 35/120 with 35 saved, subsequent job completed 120/120 after client disconnect. Two SSE readers, fresh snapshots and idle ping observed. CD1 alone expanded to CD2, duplicate song.flac basenames mapped in order, Album -24.50 LUFS/+6.50 dB. Demo aggregate SHA256 unchanged. Next tighten ambiguous groups and confirm final image.

Checkpoint 2026-12-23 — Additional disposable checks: unsafe link, renamed Opus, chained Vorbis/Opus Ogg, unavailable folder and missing CD2 deferred or rejected; leading hyphen and space accepted. Found truncated FLAC with valid header reported as silence by stock rsgain despite no usable decode. Next guard decoded sample count/errors in pinned source and rerun.

Checkpoint 2026-12-23 — T02 completed. Dockerfile applies rsgain-read.patch to pinned 3.8 (gainflow-read-1). Rejects ambiguous/Opus streams, decoder errors, empty decode and FLAC declared sample count mismatch. Reproduced and fixed both 10,000 and 30,000 byte truncations while genuine silent FLAC retained zero gain. No claim to detect every malformed bitstream. Docker Compose migration from 0001, job and 17 outcomes survived restart. Final build reanalyzed overlapping Demo selections as one scope: 13 measured, 3 Opus skipped (.opus, .ogg, .mp4), 1 intentional corrupt FLAC error, 1 deferred album member, burst peak 0.999756 limited to 0 dB. Aggregate SHA256 4c13cbe214f5058416a2a926785b84c7d97f88443b560d81149031fad1d13a03 identical before/after, no sidecars. No owner music accessed.

Verification scope: actual HTTP responses, SSE disconnection/reconnection, served markup and JS review (shared progress outside all views, single EventSource), JS syntax and Docker checks; visual/keyboard review in browser remains manual. Initial native tree, table/filter and distribution for T02 only. Analysis uses verified T01 codec subset, conservative deferrals for ambiguous membership, declared missing tracks/discs or known members outside inspected scope. No automatic discovery of unknown distant releases. No incremental scan or writes. Left one local container at http://127.0.0.1:8472 with the approved synthetic Demo tree and results in the T01 temporary mounts. Stop here for owner review. T03 remains pending.

### T03 — Incremental scans and album consistency
Blocked by: T02. Status: Completed.
Stories: US06–US11, US17 (cache), US32.

What to build: the owner can rescan or force a Full scan, get correct changed/stale/missing results and album groupings, explicitly replace the configured library identity, and reset analysis data without losing history or settings.

Acceptance:
- [x] Unchanged valid tracks skip measurement; modified/new/unanalysed tracks and affected albums are appropriately analyzed. Full scan confirmation forces remeasurement.
- [x] Different releases, multidisc, independent tracks, incomplete/partial selections and unsupported members follow §11, with complete album measurement or explicit deferral.
- [x] Renamed/moved files are new tracks; changed/replaced files invalidate their old results. Missing/inaccessible/interrupted scopes do not cause erroneous purge.
- [x] Explicit library replacement isolates the old identity and historical operations; cache reset is separate from history, tags, profiles and schedules.
- [x] Valid earlier measurements survive failed attempts; stale results are visibly distinguished.

Checkpoint 2026-12-23 — Starting T03 only. T02 reads latest historical outcomes as current and always decodes. Separate the disposable catalog from jobs, scope reconciliation and confirmed maintenance. Verify with synthetic Docker copies.

Checkpoint 2026-12-23 — Red: T02 measured all four test tracks twice. Added revision 0003 (active identity and disposable pointers to immutable outcomes), scope planning, cache checks and guarded maintenance API. Docker fresh DB: second scan reused 4/4; mtime-only CD1 edit measured both discs and reused two singles; independent edit measured just one. Unconfirmed full scan HTTP 400, confirmed remeasured 4/4. Next UI and migration, failure, deletion, identity checks.

Checkpoint 2026-12-23 — Docker: distinct MusicBrainz release IDs with identical title and release group stayed separate. A scan expanded a known release across A and B, remeasured after adding/removing a member. Out-of-scope missing single retained. Rename treated as new, corrupt replacement retained previous values marked stale. Cancellation at 7/107 removed nothing. Clear retained identity and job #11; replacement changed identity, retained old #12 and remeasured both tracks. Stale identity rejected (409). Found recovered folder error persisted; next fix and recheck with migration.

Checkpoint 2026-12-23 — Copied 0002 demo DB migration kept 17 results and reused all 13 valid measurements. With rsgain deliberately unavailable in disposable container, failed Full scan on unchanged singles preserved both as current and next scan reused both. Confirmed clear kept light theme and pre-migration job #1. Empty root with prior rows failed closed. Fixed recovered directory diagnostics: CD2 unreadable retained track and album flagged stale, recovery removed error and remeasured both. Added known-release expansion, excluded Opus release handling, Scan/confirmed Full scan and identity-bound maintenance controls. Next final Docker checks.

Checkpoint 2026-12-23 — T03 complete. A known Opus member in a third folder deferred both eligible tracks, including on partial selection. Removing that synthetic member and scanning its directory remeasured the remaining pair. Maintenance during a job returned 409. Final Compose build 9690aa1e1234 running on 127.0.0.1:8472. Demo job #3 retained 17 paths, 13 reused, zero newly measured, three excluded, one intentionally corrupt, one album deferred; same aggregate SHA256 as T02. Temporary test container, FFmpeg and test databases removed. JS syntax, served controls and HTTP checks passed. Browser review left to owner.

Limits: size + mtime cannot detect a change preserving both. Explicit replacement is required for another collection at the same path. A completely empty root with prior rows fails closed to avoid deleting an unavailable library. Group discovery uses inspected folders, adjacent discs and previously known release paths. Cache reset clears only catalog pointers. Job history stays persisted. Profiles, schedules and rollback records do not yet exist to test. No T04 work.

### T04 — Profiles and gain preview
Blocked by: T03. Status: Completed.
Stories: US12–US17, US21 (exclusion/risk), US33 (format options).

What to build: the owner selects, creates, edits and duplicates profiles, previews proposed tag values for real measurements, chooses Track/Album Gain and clipping policy, and sees exactly which tags need changes before any writes are enabled.

Acceptance:
- [x] Seeded targets, custom profiles, track/album modes, enabled formats (never Opus), overwrite behavior and clipping policy match §§4, 11–12.
- [x] Prevent/allow/exclude results use verified engine semantics; the UI differentiates existing, measured, proposed, absent or stale values, and reports risk/target-limiting counts.
- [x] Profile edits and configuration changes never start work; active jobs retain immutable snapshots. Valid cached measurements are reused when safe, otherwise only affected groups are analyzed.
- [x] Preview is read-only and respects incomplete albums, clipping exclusions and confirmed write scope; write actions remain unavailable until T05.
- [x] Profile deletion exists only when unreferenced; integration with actual schedule references is demonstrated in T06 once automations exist.

Checkpoint 2026-12-23 — Resuming T04 only. T03 hardcodes ReplayGain 2.0 and stores rounded TSV. Verify native clipping and cache behavior, profile CRUD, immutable jobs and read-only previews with isolated fixtures.

Checkpoint 2026-12-23 — Baseline /api/profiles returned 404. Added 0004 seed migration, profiles.py, preview.py and snapshot-aware analysis/catalog routes. Migrated copied T03 database in Docker. Native a/n reference Risk album gains 0.00/+3.56 dB, burst 0.00/+3.38, safe +3.76. Prevent API matched native values and correctly distinguished matching existing gain/peak from absent fields. Next UI and policy/cache checks.

Checkpoint 2026-12-23 — Added local Profiles editor, selector and saved-data preview. API checks: invalid target types/range, neither gain, empty/Opus formats and non-replace overwrite rejected (422), duplicate name 409. Edit left job #8 unchanged. Job #9 ran 80/80 at -14 allow (+7.76 dB each) despite edit to -12 exclude and deletion while running. Allow matched raw reference, then exclude reused 2/2, suppressed burst and both album proposals, retained safe Track fields. CD1-only preview deferred album fields. Next refine counts and verify final image.

Checkpoint 2026-12-23 — Final disposable runs: exclude job #14 reported one track and one album at risk, one excluded, both album fields deferred on both members. Prevent reused both and reported two limited. Stored native target pairs reused 2/2 on switches back to -18, -14 and -18 exclude (#17–19). Album-only omitted independent tags, track-only skipped disabled WAV, stale replacement produced no proposal. Created/deleted copy via POST of existing settings. Both Risk hashes and Demo aggregate unchanged. Next build, remove disposable mounts and leave local app running.

Checkpoint 2026-12-23 — T04 completed. Final Docker image 3766d8fbd858 on 127.0.0.1:8472. Migration preserved Demo job #3. Five seeded targets and served Profiles form verified, exact -18 and estimated -16 previews on Orbit left #3 unchanged. Rounded TSV cannot establish every new target or unclamped gain. Estimates are marked ≈ and withheld from exact field proposals until an explicit scan. No album scope expansion for tag proposals. No writes. JS syntax and git diff --check passed. Temporary FFmpeg, copies and test containers removed. Browser interaction remains manual. Schedule references do not exist yet; T06 must use restrictive foreign keys for enabled and disabled automations and exercise deletion conflicts. Stop before T05.

### T05 — Safe apply, remove and restore
Blocked by: T04. Status: Completed.
Stories: US05, US09/US11/US14–US15/US17 (write behavior), US18–US21, US27 (write recovery), US30 (restore).

What to build: the owner uses Analyze and Apply as one operation, or applies/removes tags from selected saved results, and restores eligible changes from History. All use one safe Mutagen-backed mutation path and durable records; rsgain remains read-only. This is the highest-risk slice: carry out the following internal milestones in order and checkpoint each, keeping unfinished functionality disabled. The ticket stays T05 until all acceptance criteria are met; do not generate separate tickets or expose an unverified writer.

Milestones: (a) verified selective apply and pre-write snapshot on disposable fixtures; (b) Analyze and Apply, overwrite/remove and album scope/partial failure behavior; (c) restore, newest-first/history and external-change guards; (d) interrupted-write reconciliation and per-format support checks.

Acceptance:
- [x] Applying selected/missing/conflicting tags and the single Analyze and Apply workflow respect profile, clipping and approved folder/track/album write scope, without unnecessary decoding.
- [x] Every mutation persists original values/absence and intent before writing, verifies the observed result, updates the own-write fingerprint and reports partial failures or unsupported formats.
- [x] Disposable fixtures round-trip exact supported tag values and absence; unrelated metadata, artwork and audio payload integrity verified for enabled write formats. Opus never modified.
- [x] Selective apply/remove/restore protects deferred Album Gain fields; whole-group preflight and partial failure handling never claim multi-file atomicity.
- [x] Stale results, external file changes, newer outstanding mutations, missing/moved files or a different library identity block unsafe actions; restore order and prior-history protection match §11.
- [x] Interrupted write events are reconciled conservatively and never automatically replayed; cancel stops new work and preserves verified completed mutations.

Checkpoint 2026-12-23 — Start milestone (a), isolated fixtures only. No enabled formats until safety gates pass. Pending §9 authorization for temporary tooling and verification scripts.

Checkpoint 2026-12-23 — (a) Approved temporary FFmpeg and Python checks in disposable Docker. Baseline /api/tag-plan 404. Migration 0005 and fixed-size Mutagen FLAC adapter, ledger and one-use profile/scope confirmation. Apply #5 verified two synthetic tracks, prior mixed-case +1.23 and absence preserved in public history after restart, FFmpeg packet hashes, embedded PNG and title unchanged. Scan #6 reused both. Only isolated development container running new code. Next (b) combined job, removal and album safeguards.

Checkpoint 2026-12-23 — (b) Docker API #7 combined analysis and apply verified 2/2; #8 reused both without decoding. Selective remove/apply retained album tags. Changed sibling blocked album preflight. Whole removal preserved audio packet hashes. Exclude #14 updated only eligible Track fields. Injected failure at member B (#16) left A verified, B uncertain, C stopped and unrelated track verified. Next (c) restore and external-change guards.

Checkpoint 2026-12-23 — (c) Docker #17–18 restored mixed-case prior values and exact absence, PNG intact. #19–25 newer removal blocked older restore, partial album restore deferred; undoing whole removal then whole apply succeeded, second restore rejected. #26–31 rejected renamed and externally touched paths, earlier rollback remained blocked after rescan and a later write/undo. One-use confirmation replay rejected HTTP 409. Next (d) restart, cancellation, format matrix, UI and final verification.

Checkpoint 2026-12-23 — (d) Format matrix #33–37 passed on nine writable fixtures (FLAC including mixed-case/multiple comments, MP2/MP3/WAV/AIFF each ID3v2.3 and v2.4 with padding). After apply, remove and both restores compared FFmpeg compressed stream hashes, PNG artwork, title/artist, custom ID3 text and version. Final full-file hashes exactly matched originals. M4A, MP4, Ogg Vorbis, WMA, WavPack and Opus stayed byte-identical and read-only. Next interruption, UI and additional safety gates.

Checkpoint 2026-12-23 — (d) Injected cancellation inside write #38 completed only the active track. Crashes just before and just after mutation #40/41 yielded interrupted jobs and uncertain records with observed original/intended states; no replay. Added Library selection, profile/scope/count confirmation and History. Locked full-group tests #42–44 across nine format/version cases verified all 18 tracks, deferred partial selections and restored identical full hashes. #45–48 rejected insufficient padding, legacy RVA2, renamed Opus, unconfirmed new/changed paths and old-library restore; clear kept rollback usable. Next final safety review and image verification.

Checkpoint 2026-12-23 — Completed T05. Migration 0005, tag_fields.py, mutations.py, tag_api.py, job/catalog/preview integration and Library/History controls. Final matrix #49–56 confirmed nine individual cases and 18 album tracks. Mixed folder #60–61 changed only eligible FLAC Track fields, preserved corrupt and Opus files (.ogg, .mp4, .opus) and returned to original hashes after removal. Unconfirmed request rejected.

Final Docker image matched all 12 changed application files. Fresh isolated in-memory test on two FLAC and one MP3 copies verified 3/3 at each step of Analyze and Apply, Remove and two newest-first restores, history links and identical whole-file SHA-256. JavaScript syntax and diff checks passed. Writes require verified native FLAC or plain ID3 layouts with sufficient padding. Other layouts stay read-only. Album updates are non-atomic, interrupted writes require inspection and rollback cannot substitute for backups. Same-size replacements preserving mtime can evade detection. Local UI and History endpoint returned HTTP 200 after restart. Next manual check in Library using the three pre-analyzed synthetic files in Tag-check at http://127.0.0.1:8472. Browser review left to owner. Stop at T05.

### T06 — Persistent automations
Blocked by: T05. Status: Completed.
Stories: US13 (reference guard), US28–US29.

What to build: the owner manages independent daily/weekly/monthly local-time schedules for folder scopes and profiles, sees next execution and enables optional automatic writes explicitly. Schedules use the same job path as manual actions.

Acceptance:
- [x] Schedule create/edit/disable/delete and next-run display work across application restart. Profile deletion is blocked while any schedule references it, including disabled schedules.
- [x] Scheduled work is incremental; default analyze-only, explicit automatic-write opt-in and current profile snapshot; changes never trigger implicit processing.
- [x] One active operation at most; overlaps produce a history skip event with no queue/catch-up; other future schedules remain intact.
- [x] Tested local timezone, supported recurrences/calendar edge cases, DST and downtime behavior match the documented conservative §12/13 policy; no destructive catch-up.

Checkpoint 2026-12-23 — T06 backend. No automation routes initially. Migration 0006, automations.py, main.py and jobs.py in isolated Docker with tmpfs SQLite and synthetic padded WAV. Manual console, controlled UTC clock, Europe/Rome. Daily 02:30 skipped March 29, Sunday moved to April 5, April 31 to May 31. October 25 used +02 only, still job #5 after restart at +01. Simultaneous and manual overlaps recorded skips. Missing folder failed with next date preserved. Enabled and disabled profile deletion returned 409, removal released profile. #1 measured without tags, profile edit started nothing, #2 applied -17 with ReplayGain read back, #3 reused one unchanged. Next UI, real wake-up, HTTP restart and final checks.

Checkpoint 2026-12-23 — Automations form, Library folder selection, History events and next-run display wired. Real APScheduler wake-up 16:37:00.002554 Europe/Rome started #6. Invalid TZ disabled scheduling. Isolated Uvicorn read /etc/localtime +00:00 and served JS (200). HTTP POST/PUT #5 survived process restart disabled at 20:15, no next execution, latest job still #6. DELETE returned #5. Invalid 24:00 and weekday 8 returned 422. Next review delayed wake-up and library identity, finish verification.

Checkpoint 2026-12-23 — T06 completed. Single UTC APScheduler minute trigger, future-only local dates rebuilt from SQLite at startup or edit. TZ (IANA) overrides /etc/localtime. Skip absent dates, gaps, second fold and dispatch delays over one second. Three seconds late left #6 unchanged, next normal occurrence ran #7. February 31 advanced to March 31. Replacing library blocked automatic writes, recorded skip and returned no next date after process restart. HTTP confirmed deleted #5 absent and Automations markup served. Node syntax checks on changed JS and git diff --check passed. Disposable container exited. Browser interaction and actual host timezone remain owner checks. Stop before T07.

### T07 — Complete Library, Dashboard and Settings
Blocked by: T05. Status: Completed.
Stories: US02 (UI), US16, US22–US25, US33.

What to build: the owner uses the finished responsive frontend, efficient detail table, filter/export actions, meaningful dashboard charts and settings, consistent with the previously delivered real workflow. No dependence on completed schedule implementation.

Acceptance:
- [x] Library table supports virtualized detail, sorting, filtering, multi-selection and confirmed tag actions across correctly selected scope.
- [x] Filtered CSV includes every matching row, not just the visible rows/page; formula-like metadata handled safely; no unrelated spreadsheet dependency.
- [x] Dashboard counts/statistics, distribution, clipping and latest results reflect actual persisted data; average LUFS labeled as such.
- [x] Theme, one-thread default/configurable worker count and format settings persist; excluded Opus cannot be enabled. Existing Analyze/Apply/Restore controls remain functional.
- [x] Shared navigation, keyboard access, responsive layout, restrained purple accent, dark/light theme and cross-page progress match §7; no CDN. Manual visual review by owner remains distinct from developer checks.

Checkpoint 2026-12-23 — T07 baseline. Native results rendered all rows, filtered selection relied on DOM checkboxes, no CSV, theme-only settings and fixed workers=1. Retrieved §12 local assets, npm SHA512 matched registry metadata. Next settings migration, bounded workers and UI integration.

Checkpoint 2026-12-23 — 0007, database/main/jobs. Isolated Docker tmpfs HTTP, migrated 0006 light theme to one worker and ten formats. Dark, WAV-only and two workers persisted across Uvicorn restart. Opus rejected 422. Job #1 measured two new synthetic padded WAVs, verified 2/2 and read back gain/peak. Restore #2 verified 2/2 and both original SHA256 hashes matched. Next Library and Settings UI, Dashboard and CSV.

Checkpoint 2026-12-23 — Wired Wunderbaum, Tabulator active filtered data, safe CSV, Chart.js, settings and shared job actions. #3 FLAC-only skipped both WAVs, zero workers rejected 422. #4 measured two at −14.91 LUFS with no risk, two tag changes. #5 selective Apply changed only a.wav, proposals dropped to one. #6 selective Remove restored original SHA256. Served HTML and all 14 referenced local resources HTTP 200. Manual Node filter/CSV check on 20,000 synthetic rows returned 10,000 matches including last row, no unrelated paths. Control, full-width and ASCII formula prefixes protected, negative numbers numeric, quotes doubled. Next final code, asset and job review.

Checkpoint 2026-12-23 — T07 completed at developer verification scope. One worker reused 2/2 (#7). Changed settings invalidated pending confirmation (409). Fresh combined #8 verified both, no outstanding tag differences. Restore #9 verified both, a.wav hash and formula-like title preserved. Disposable container exited. Effective formats intersect global and profile choices. Worker bound 1–32, independent groups only. JS syntax, git diff --check and static UI review passed. Reviewed pinned Tabulator active vs visible row paths, text-only rendering, keyboard handlers, shared progress, local dependencies and themes. Font and four tree icons served 200. Notices, weights and SHA256 in THIRD_PARTY_NOTICES.md. CSV quotes text and prefixes risky cells with an apostrophe; spreadsheet re-saving can remove protection. Full catalog retained client-side. Owner browser checks pending for lazy folders, keyboard, scrolling, sorting, filtered selection and download, chart rendering, navigation during jobs and responsive dark/light layouts. No browser automation or production rebuild. Stop before T08.

### T08 — History and operational resilience
Blocked by: T06, T07. Status: Completed.
Stories: US09 (history isolation), US20 (history restore), US25–US27, US29–US32.

What to build: the owner examines complete persistent job history and per-file outcomes, restores from earlier operations, and deletes history only with explicit rollback-loss warning. Verify integrated manual/scheduled behavior during interruption/reconnect and reset.

Acceptance:
- [x] History includes date, duration, profile/scope, status, counts, errors and appropriate restore actions; never silently edits a past profile snapshot.
- [x] History retained indefinitely unless explicitly confirmed for deletion; warn about loss of rollback capability. Analysis reset and library replacement never remove historical operations.
- [x] Reconnect/restart retrieves actual persisted job state; abandoned running jobs are marked accurately, pending writes reconciled; completed results remain and destructive work does not resume automatically.
- [x] Manual/scheduled overlap, cancellation, partial failure, restore and reset work end-to-end on disposable data; no orphan active job or automatic rollback.
- [x] Any retained history deletion leaves subsequent restore guards conservative and does not permit unsafe writes from older history.

Checkpoint 2026-12-23 — T08 baseline in Docker with isolated tmpfs SQLite and synthetic WAV files. Job #1 completed, /api/tag-history returned [] and /api/history returned 404. Catalog references outcomes and jobs. Next extend History, retain only current cache dependencies on explicit full history deletion and verify rollback isolation.

Checkpoint 2026-12-23 — GET /api/history now included prior scan #1 with both measured paths, local start and snapshot. Two SSE readers received #1, text/event-stream, no-cache, X-Accel-Buffering no and ping. Paused fsync at the OS boundary on synthetic Apply #2, observed pending intent and actual new tags, disconnected SSE while job stayed running. Manual conflict and delete during job both 409. Next scheduler overlap, kill and restart.

Checkpoint 2026-12-23 — Real APScheduler 18:07 occurrence during #2 recorded a single skip. Killed isolated Uvicorn after pwrite while fsync was paused. After restart SSE returned interrupted, #2 first path uncertain with intended fields observed, second untouched, two catalog rows retained. #3 rescan completed. #4 cancellation during removal completed just a.wav, verified and persisted cancelled without undo. History UI integrated. Next reset, partial failure, newest-first restore and deletion.

Checkpoint 2026-12-23 — Reset emptied catalog and retained #1–4. Restore #5 restored the completed portion of cancelled #4. #6 combined, #7 selective failure after external touch (a.wav error, b.wav verified), #6 restore candidates zero while #7 outstanding. Edited target to −17, seven snapshots remained −18. Unconfirmed deletion 400. Confirmed full purge returned empty jobs and events with identical public catalog, earlier restore confirmation token and fresh request both 409. Next verify post-purge scheduled job, library replacement and final checks.

Checkpoint 2026-12-23 — Power loss recovery. HEAD 3c6dd8a, nine unstaged T08 files intact, diff check passed. Docker Desktop restarted, original gainflow-gainflow-1 exited 255 and left stopped. Previous tmpfs container absent. Earlier scheduled #8 verified 2/2 after deletion, stale purge returned 409. No result for the interrupted selective restore. Repeat that sequence with fresh disposable data, then test replacement and restart.

Checkpoint 2026-12-23 — Fresh isolated Docker run with SQLite and two padded WAVs in RAM. #1 scan produced two entries. Confirmed purge preserved both entries exactly, GET /history/1 returned 404 and SSE idle. Served History control and explicit rollback warning confirmed. Next scheduled 18:17 execution and selective restore.

Checkpoint 2026-12-23 — T08 completed. Real 18:17 scheduled #2 reused 2/2 and verified both writes after purge. Stale deletion returned 409. Selective restore #3 returned b.wav to its original SHA256 and left a.wav byte-identical to its tagged state. Replacement retained #2–3 as previous-library jobs and blocked the pending restore token (409). First restart request preceded readiness. Repeated on fresh tmpfs after Uvicorn startup completed. Prior job and verified outcome retained, new library idle, old schedule had no next run, fresh cross-library restore denied 409 with identical file hash. JS syntax and git diff --check passed. Temporary containers removed. History clears all libraries together, preserving current catalog dependencies and job ID continuity. Browser review remains manual. Original container left stopped (255). Stop before T09.

### T09 — Release readiness and documentation
Blocked by: T08. Status: Completed.
Stories: US01, US02, US34; final audit of US01–US34 and all requirements.

What to build: the owner receives the complete working local Docker application and concise English repository documentation. Verify all stories and critical gates against actual code; finish license/notices, README, CHANGELOG, AGENTS.md and gitignore as specified. Do not deploy, commit or push.

Acceptance:
- [x] Docker build/install parameters, port, mounts, timezone, persistence/migrations and restart verified with disposable data where environment permits; actual unverified steps clearly identified.
- [x] Documentation accurately covers supported analysis/write formats and limitations (explicit Opus exclusion), usage, backup/rollback limitations, trusted local use and no promised support/maintenance; third-party notices and exact version/license records correct.
- [x] All US01–US34, approved domain rules, §12/14 critical gates and earlier ticket checkboxes reviewed; implemented behavior distinguished from limitations, failures or pending work.
- [x] Final Italian summary reports real checks/evidence, outstanding risks and manual review steps; local changes remain uncommitted.

Checkpoint 2026-12-23 — T09. Docker Desktop restarted. Stopped b3f4bf5decd4 used T05 image 92ea7dc23c7e, loopback 8472 and T01 temp config/music with Demo and Tag-check only. Exit 255, no OOM or recorded Docker error, no application crash in tail. Read-only SQLite integrity OK, no FK failures, 0005 and four jobs. Reviewed earlier checkboxes, stories, §11, gates and evidence. Next verify isolated upgrade and clean workflow, finish docs, rebuild primary local test environment.

Checkpoint 2026-12-23 — Build and copy upgrade 0005→0007 passed integrity/FKs, four jobs and 20 catalog entries preserved. Main recreated loopback-only, UID 10001, Europe/Rome. Fresh tmpfs API #1 deduplicated root + two descendants, 16 measured, 3 Opus exclusions, corrupt FLAC isolated, multidisc grouped, concurrent 409. #2 reused 16. #3–6 combined, remove, two newest-first restores verified 3/3 each, all 21 SHA256 matched. Traversal 400. Edge authorized, all six views fit 390px, arrow/Space selected Demo. Two Orbit matches, Dashboard and History loaded. Found blocked inline style in Wunderbaum header initialization and optional favicon 404. Next retest CSP fix, actual CSV and persistence.

Checkpoint 2026-12-23 — Final local validation. Image f967f59d2b10, container d29c6bd4564d on 127.0.0.1:8472 restarted and retained four jobs and 20 results. SQLite 0007 integrity OK, FK check empty, DELETE journal. Separate Compose install with README variables on 127.0.0.1:18472 using the built image retained 3/3 after restart. Europe/Rome verified on both. Temporary containers, network and browser profiles removed. Only main synthetic test environment left running. No real library access.

Audit 2026-12-23 — US01–09 and §11 rules 1, 9, 12, 14 covered by T01–03/08 and fresh T09 scans. US10–21 and rules 2–8, 13 reviewed against T03–05, T08, rsgain read patch, catalog, preview, Jobs, selective writer and mutation ledger. Two-worker full CD1 scan measured both discs, deferred album tags. T05 matrix and T08 failure injection retained as evidence, not repeated in full. US22–25 and 33 checked in authorized Edge headless. CSP fix verified without relaxing policy. All views fit 390 CSS pixels in tested state, keyboard tree and header sorting, preview, Dashboard, History and schedule defaults worked. Synthetic in-browser 4,000 rows, 20 rendered, 2,000 filtered selections and actual CSV matches including last, none outside filter. US26–32 and rules 10–11 reviewed against T06/08 overlap, DST, cancellation, SSE, interruption, rollback and identity tests. No automated destructive operation on the primary instance.

US34 — Updated README, unreleased CHANGELOG, THIRD_PARTY_NOTICES, Compose TZ passthrough and asset byte preservation. AGENTS.md and ignore rules reviewed. LICENSE byte-identical to Debian GPL-3, 21 installed pins and license files checked, rsgain and CRC++ notices, linked Debian versions, FFmpeg license and vendor asset hashes reviewed. JS syntax, pip check and git diff --check passed. No identified critical regression in tested paths. Nonblocking favicon 404. Limitations include full catalog client memory, non-atomic album writes, same-size/mtime blind spot, conservative format gates and temporary local mounts. Manual checks remain on actual Unraid permissions/timezone, large library performance, playback and cross-browser accessibility. Before any binary distribution review the final transitive inventory and assemble corresponding sources. No release or publication. Stop at T09.

### UI phase 1 — Shared layout and Dashboard (Done)

Checkpoint 2026-12-23 — Post-T09 owner-approved presentation update in gainflow/static and THIRD_PARTY_NOTICES.md. Shared sidebar, local Inter and IBM Plex Mono, logo/favicon, semantic job states and read-only Dashboard supersede earlier navigation, font and Dashboard action requirements. Gainflow version follows CHANGELOG manually. Desktop sidebar preference is browser-local. Small screens start collapsed. Albums count measured groups. Comparable tracks with any required field absent count as missing before outdated. Clipping risk is independent.

Rebuilt Compose on 127.0.0.1:8472 using existing synthetic volumes. Owner-authorized temporary Edge DevTools review covered six routes at 320/375/800/1366 px, sidebar toggle and desktop reload, local fonts and SVG, settings Light/Dark saves and reloads (Dark restored), chart colors and Dashboard screenshots. No observed console errors or page overflow. 20 entries, 16 analyzed, 2 measured albums, -22.59 average LUFS. No write workflows or full regression suite exercised. Next step is owner visual review. Stop before page-specific work elsewhere.

### Dashboard startup regression — Completed

Checkpoint 2026-12-23 — Reproduced the exact disabled error and blank panels in isolated Edge by serving pre-redesign tags.js at its original URL against current HTML. Old dashboard-apply bindings also abort initTagActions before EventSource setup. No stale DOM references found in current scripts. Dockerfile now keys local JS/CSS URLs by SHA-256 at build time. Rebuilt on 127.0.0.1:8472. With the same interception enabled, direct Dashboard and navigation from all five pages rendered stats (20 entries, 16 analyzed, 2 albums, -22.59 average over 15 finite values), visible histogram, health (16 missing or incomplete, 1 risk) and completed Analyze #4 (3/3). No console errors observed. Owner browser cache was not inspected. Reload open tabs to obtain updated HTML.

### UI phase 1.1 — Completed

Checkpoint 2026-12-23 — Sidebar sizing and informational Dashboard in static/index.html, app.css, library.js and settings.js. main.py adds read-only dashboard and activity summaries. Aggregate saved results once per refresh on the server using existing catalog observations and comparisons. Full rows load on Library access. Charts use finite saved track LUFS and calculated track gains, independent of written tags. Health follows the active preview when available. Coverage includes partial recorded tags, with unknown observations separate. Missing size yields N/A. No persisted audio duration. Schedules use IDs because names are not stored. Full scans use the explicit full flag and display scope.

Edge and Compose on 127.0.0.1:8472 verified six widths (320–1440), navigation, sidebar persistence, both themes, charts, current completed job and isolated empty catalog. No console errors, catalog download on direct Dashboard, or extra jobs observed. Compared with 20 synthetic entries, 1,682,958 bytes, 16 analyzed, 15 finite LUFS, 14 positive and two zero gains, four partial tag sets and four unknown. Dark restored. No scheduled tasks or full scans in retained history, so only their empty states were exercised. No real library or write workflows tested. Next step is owner review.

### UI phase 1.1 final sizing — Completed

2026-12-23 — Removed duration and its tooltip in library.js. Updated app.css for five equal desktop columns and expanded navigation only. Rebuilt local Compose on 8472. Edge computed styles at 320, 375, 768, 1024 and 1440 px confirmed 260 px expanded, 15 px text and gap, 20 px icons, 44 px rows, 15 px versions. Compact geometry unchanged at 56/40/18 px. Existing responsive grid breakpoints retained with no page overflow. Ready for owner review.

### UI phase 2 — Library (Completed)

Checkpoint 2026-12-24 — Library workspace and operating controls in static/index.html, app.css, library.js, results.js and tags.js, plus profile/settings context invalidation and local Lucide icons (THIRD_PARTY_NOTICES.md). Reused Tabulator virtual rows, Wunderbaum lazy discovery and existing SSE. Explicit recursive folder roots avoid promoting all checked children to implicit authorization of parent files. Search, filter and folder changes clear checked tracks. Apply and Remove use catalog paths. Saved-result review is under Tag preview. Skipped is separate from Unsupported for exclusions and other non-format skips. Applied requires a verified current catalog observation. Refreshing measurements can replace that observation.

main.py, catalog.py, jobs.py and tag_api.py add optional exact tracks for analysis, individual combined confirmation, analysis_id binding and verified application provenance. Track jobs inspect parent directories nonrecursively with existing album discovery, retain unrelated catalog entries and authorize only selected paths. History records parent scope and track count, per-file outcomes distinguish selected and related measurements in Library. No migration or changes to audio engine, writer or restore implementation.

Edge checks covered folder recursion/partial parents, selection priority, filtering/sort, optional columns and folder sizing across reloads, keyboard/pointing, single inline detail, full-field CSV in memory, both themes, desktop sizes, six routes and asset versions. With 4,000 and 40,000 in-memory records, 30 scroll jumps per set reached the last row with at most 60 mounted rows and no sampled overlaps or gaps. Bulk checked all records. This does not benchmark network/catalog loading or real-world frame rates.

Isolated tmpfs Docker WAV fixtures exercised Analyze, Apply, Full scan, combined, Remove, restore, declined consent, changed profile/scope, missing target failure, corrupt input and partial album outcomes. Individual combined analyzed a pair and verified only one write, sibling file unchanged. Confirmed safe cancellation of analysis and Apply (54/160 verified and retained), PCM hashes unchanged. Forced isolated restart disconnected SSE as expected and reconnected automatically. Fixed empty-catalog initialization and late cancellation handling. No unexpected console/CSP failures in final review. Main synthetic Compose left running Dark at 127.0.0.1:8472, latest job #4. No owner library access. Next: manual review. Other formats and production-scale writes were not retested.

### UI phase 2.1 — Library refinement (Completed)

2026-12-24 — Updated static/index.html, app.css, library.js and results.js. Three panels separated by 12 px, 280 px default folder width, inline profile summary, 39 px controls, 6 px live progress and 28 px rows. Album gain defaults on for new preferences. Native Tabulator column resizing persists proportional shares of free width. Temporary space constraints hide columns without updating preferences, with full values in details. No backend changes in this phase.

Edge / Docker verification covered 320–1920 px, desktop down to 980×600, manual drag/reload, saved preferences, refusal of excess columns, sidebar/folder resizing, expanded details, both themes, versioned assets and Dashboard. No horizontal table overflow or unexpected JS, HTTP or CSP errors observed. Isolated analysis of 85 synthetic WAV files completed. Missing track exercised failure feedback. In-memory 4k/40k UI checks sampled at most 60 DOM rows and no gaps/overlaps, including selection, filtering, CSV and sorting. No production throughput or write tests in this visual phase. Local synthetic Compose left running in Dark at 127.0.0.1:8472 for owner review.

### UI phase 2.2 — Library refinement (Completed)

2026-12-24 — Library-only updates to static/index.html, app.css, library.js and results.js. Folders defaults to 360 px, saved widths and column lists take precedence. Album gain had been suppressed by previous preferences or minimum-width priority. Default technical columns now use compact two-line headers and content-aware widths, with extra space going to text or manually resized columns. Terminal progress uses actual processed/total and retains status, including a red outline for failure without a known total. Updated help placement, copy and separators.

Focused Edge checks on rebuilt Compose confirmed all twelve default columns at 1440 px, aligned separators, full panel height, no horizontal overflow in tested widths, persistence of a manually resized Album gain and replay of previous 305 px and custom column preferences in an isolated profile. At 1280 px Album gain remains while lower-priority measurements move to details. Separate temporary Docker verified running, 45/45 completed, missing-track failure and both themes. Main synthetic instance left running Dark on port 8472. No owner music or backend changes. Next: manual review.

### Library column balance — Completed

2026-12-24 — results.js and app.css only. Distributed extra width among metadata, measurements and status. Single-line headers with reserved sorting and cell space. Edge checks on rebuilt synthetic Docker at 1024–1920 px showed no visible header clipping or horizontal overflow. All twelve columns fit at 1920 px. Narrower layouts retain the existing adaptive hiding and details. A manual Album gain resize from 142 to 187 px survived reload. No full regression run.

### Library content widths — Completed

2026-12-24 — results.js and app.css size columns by measured text, sorting affordance and 8 px side padding. Manual widths now persist in pixels, replacing relative weights. Focused Edge check on rebuilt Compose: same 1092 px total at 1920 and 2200 px, no horizontal overflow or clipped headers at 1440/1920/2200. Album gain retained 167 px after reload. Local review ready.

### Library full-width metadata — Completed

2026-12-24 — results.js prioritizes Title, Artist and Album and assigns them all remaining table width. Manual widths take precedence, with Title filling any remainder when all visible metadata columns are fixed. Docker rebuilt and running. No browser or regression tests per owner request.

### UI phase 3 — Profiles (implemented, owner review pending)

2026-12-24, Claude Code. Owner rules: Dashboard and Library are final (ask before changing them); keep these entries short.

- Decisions: two panels (profile list, titled editor blocks), left-aligned, max 1300 px (owner uses 1440p); Library "?" popover for extra notes; editor selection independent from the active Library profile; confirm before discarding edits, Save enabled only after a change; job banner removed here and from later redesigned pages, superseding §§6–7 cross-page progress (Cancel stays on Library; History restore feedback undecided).
- Changes: static/index.html, app.css, profiles.js. No backend change.
- Checks: node --check, git diff --check, Compose rebuild, HTTP 200. No browser or functional test.
- Environment: 127.0.0.1:8472, synthetic mounts in %TEMP%\gainflow-t01-23dec-8a3c, container restart=unless-stopped (reapply after recreation).

### UI follow-up — Folders toggle and theme switch (implemented, owner review pending)

- Owner requested, including the Library change: `#folder-toggle` now matches the action buttons and turns grey when the folder pane is hidden.
- New sidebar theme button above the footer line; persists through `PUT /api/settings` (theme only) and stays in sync with the Settings select.
- Files: `index.html`, `app.css`, `settings.js`, new `sun.svg`/`moon.svg` (Lucide).
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200. No browser test.

### UI follow-up — Dashboard subtitle and Profiles buttons (implemented, owner review pending)

- Owner requested: Dashboard subtitle removed entirely, health preview included.
- Profiles New/Save/Duplicate/Delete now match the Library action buttons (size, outline, icons; new Lucide `plus`, `save`, `copy`, `trash-2`).
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200. No browser test.

### UI phase 4 — Automations (implemented, owner review pending)

- Owner decisions: Profiles layout (list left, block editor right); folder tree in the editor, independent from Library checks; server time beside the title, rules in "?"; no toggles in the list; automatic tag writes highlighted, confirmation kept; job banner removed.
- Owner review: editor title and green/red `Enabled` button in a header bar matching and aligned with "Saved automations"; write checkbox replaced by "Scan only" / "Scan and apply" radios.
- Behavior: Delete and unsaved-changes warning in the editor; "Use checked folders" removed. Events stay in History. API unchanged.
- Files: `index.html`, `automations.js`, `app.css`, `library.js` (tree code moved into shared `createFolderTree`; Library behavior intended unchanged).
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200. Owner-requested headless Edge test on synthetic data (temporary CDP script, removed): save, reopen with restored folder checks, enable toggle, discard warning, write confirmation, delete, Library folder checks; no page errors. Recurring execution not exercised. Start Compose from PowerShell: Git Bash drops `TZ`.

### UI phase 5 — History (implemented, owner review pending)

- Owner decisions: job list left with the newest selected, detail right in "Summary", "Settings used" and "Files" blocks (zero counts hidden); full-width progress panel above the tabs, independent from the selected job, always visible with the last operation and Cancel; a single "Restore" button with the selected count beside it, file search, before → after tag values (decoded server-side in `GET /api/history/{job}`) with the gain difference highlighted, file-name search beside the "Files" title; files shown in a virtualized Tabulator table styled like Library (LUFS, track/album gain before → after and difference, header checkbox for listed files; peaks not shown); test applies on the synthetic `Tag-check` files created jobs #5 (-18 LUFS) and #6 (-14 LUFS) (eligible files checked by default, locked checks for jobs without writes) in its own "Restore" block below "Files", disabled with a reason when nothing is eligible; "Jobs" / "Automation events" tabs; Refresh and Delete all beside the title, restore rules in "?"; job banner removed.
- Files: `index.html`, `tags.js`, `app.css`, `main.py`, `tag_fields.py`, `library.js` (`showFeedback` now also renders the History panel; Library behavior intended unchanged).
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200. No browser or functional test; restore not exercised. Visual review is the owner's.

### UI phase 6 — Settings (committed)

- Owner decisions: left-aligned, max 1300 px, no job banner; two columns ("Scanning" with threads and format tiles; "Music library" and "Replace library" blocks); explicit Save enabled only on changes, unsaved-changes warning on reload/close as in Profiles; notes and Library ID in "?" popovers; theme only from the sidebar; busy note while a job runs; no new settings or backend changes.
- Files: `index.html`, `settings.js`, `app.css`, `library.js` (busy note only; Library behavior intended unchanged).
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200 and `GET /api/settings`. No browser or functional test; save, clear and replace not exercised.

Owner review follow-up (2026-12-24):
- Fixed a phase 6 regression: `settings.js` redeclared names from `profiles.js`, so no page received job state.
- Analysis threads label and input limit follow the host CPU count (max 32); Save separated by a line.
- Owner request: startup dialog when the host music path changes (Replace library or Keep current library). `compose.yaml` passes `MUSIC_DIR` as `MUSIC_SOURCE`, stored by migration 0008; without that variable there is no detection, and different content at the same path is not detected. Scheduled automations are not blocked while the dialog is unanswered.
- Owner request: Clear and Replace require a "Yes" checkbox (replaces the browser confirm), with "Removes / Keeps" lists.
- Checks: concatenated script syntax check, `git diff --check`, Compose rebuild. Disposable container: path change detected, clear keeps the warning, keep and replace dismiss it. No browser test.

### UI follow-up — Dashboard alignment and Library path tooltip (implemented, owner review pending)

- Owner approved changes to both final pages: Dashboard headings and spacing match the other pages (width stays full); tag coverage and health notes in "?"; zero counts uncoloured; next automation, last full scan and last operation in one row (owner may revert this one); Errors and Skipped open Library filtered; "Tag changes" only during a preview; full path on Title hover.
- Library status filter gained "Skipped + unsupported", matching the Dashboard "Skipped" count. Checked folders still limit the filtered list.
- "Clear filter" button beside the status filter (grey when nothing to clear; folder checks kept); status filter widened to 200px.
- "Missing tags" and "Clipping risk" also open Library filtered (two new status filter entries; `/api/results` adds `missing_tags`; not linked during a preview).
- Files: `index.html`, `app.css`, `library.js`, `results.js`.
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200. No browser test.

### UI phase 7 — Shared confirmation dialog (implemented, owner review pending)

- Issue #1, owner decisions: one dialog for all confirmations, Library included; "Yes" checkbox only for delete history and remove gain; tag review in blocks with a scrollable list (now complete, not cut at 8); action-named button, red for deletions and removals, Cancel focused; full scan still asks. The browser's leave-page warning is unchanged.
- State is rechecked after the dialog closes, since it no longer blocks page updates. No backend change.
- Files: `index.html`, `app.css`, `library.js`, `tags.js`, `profiles.js`, `automations.js`.
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200. No browser or functional test.

### UI phase 8 — Messages and consistency (implemented, owner review pending)

- Issue #1, owner approved: top error cleared on page change; errors red and successes green with icons; Profiles, Automations and Clear/Replace messages shown beside their buttons (History stays on top); Library title aligned with other pages, panels unchanged; hidden legacy job banner removed.
- Files: `index.html`, `app.css`, `library.js`, `results.js`, `profiles.js`, `automations.js`, `tags.js`, `settings.js`.
- Owner request: thicker rounded Dashboard bars (coverage 16px, formats 10px); rounded chart columns (8px).
- Checks: `node --check`, `git diff --check`, Compose rebuild, HTTP 200. No browser or functional test.

### Release v0.1.0 preparation — Issue #4 (2026-12-24)

- [x] README reviewed against the current UI: installation, configuration, usage, formats, limitations, rollback and backups. Fixed outdated labels, fonts, theme location, tag preview, library replacement and the music path prompt.
- [x] Docker: `docker compose config` and `docker compose build` passed; running instance returned HTTP 200 and `GET /api/settings`. The container was not recreated. No image is distributed.
- [x] Licenses: installed Python pins (21 plus pip), Python, rsgain and linked Debian versions match THIRD_PARTY_NOTICES; `pip check` passed; added the six new Lucide icons. The logo is project artwork.
- [x] Version 0.1.0 in the sidebar; CHANGELOG updated with the redesign.
- [x] Owner request: README rewritten as a short overview with two screenshots (`docs/images`, synthetic data, browser bar cropped) and a ready `.env.example` for `compose.yaml` (validated with `docker compose config`). This replaces the longer content required by §8; the unreleased note was dropped from the README.
- [x] 2026-12-26, owner request: CHANGELOG dated 2026-12-26 and rewritten by area with all v0.1.0 functions, checked against the UI and code. README: size and modification date limit of change detection added (§11 rule 14).
- [ ] Release after owner approval: new screenshots (owner), commit, push, tag `v0.1.0`, create the GitHub release. The tag also publishes the `0.1.0` image and its sources.
- Distributing binaries or images requires the corresponding-source review in THIRD_PARTY_NOTICES first.
- Open at this checkpoint: issues #2 (functional and safety validation) and #3 (Unraid deployment and real-world validation). Items under "Not verified" above remain unverified.

### README install section (2026-12-25, owner review pending)

- Centered logo above the title; "Installation" renamed "How to install"; a single self-contained compose snippet (UI only, no commands) replaces the clone/`.env` steps. An `init` service chowns the appdata folder to 99:100 (non-recursive).
- Checked: snippet with local source and temporary folders, init exited 0, HTTP 200. Docker Desktop on Windows does not prove Linux ownership behavior; Unraid unverified.
- Blocker: the snippet builds from the GitHub URL, which currently requires login. It works only once the repository is public.
- `compose.yaml` and `.env.example` are unchanged and no longer referenced by the README.

### Sidebar version block (2026-12-25, owner review pending)

- Owner request: added "Production" under the Gainflow version, a separator, and accent-colored links to the Gainflow and rsgain GitHub repositories (new tab). Affects all pages. Container rebuilt and served markup checked; no browser check.

- 2026-12-25: added `docs/images/icon.png` (256px, from the logo), the `net.unraid.docker.icon` label and the "Project folder" instruction to the README. Icon display on Unraid unverified.

### Prebuilt image (2026-12-25, not yet published)

- Owner decision, replacing the build-from-source install (too slow on Unraid): GitHub Actions (`.github/workflows/image.yml`) publishes to `ghcr.io/iltossico/gainflow`; main gives `latest`, `v*` tags give the version, manual runs on other branches give `test`. Each push that touches the application publishes automatically.
- `sources.Dockerfile` publishes `<tag>-sources` first. Check: all 155 Debian source packages resolve (`--print-uris`, 502 files, about 620 MB). Full download, workflow run and image pull not yet tested.
- README now uses the image. `compose.yaml` still builds locally.
- Pending owner: commit, push, make repository and package public.

- 2026-12-25: owner tried the image on Unraid (running, icon shown) and asked for a single container. The image entrypoint now handles a root start: non-recursive chown of `/config`, then `setpriv` to `PUID:PGID` (default 99:100); non-root starts are unchanged. README drops the `init` service. Checked locally: named volume, uvicorn runs as 99:100 with no extra groups, HTTP 200; `compose.yaml` still works. Not yet published or tried on Unraid.

- 2026-12-25 defect (owner, Unraid): the README snippet's short volume syntax let Docker create a missing music folder, which became a new share. README now uses a long bind with `create_host_path: false` and one `x-music` anchor; also adds the `net.unraid.docker.webui` label and manual stack icon/WebUI settings. Checked: Linux daemon path fails with "bind source path does not exist"; Docker Desktop Windows paths are still auto-created, so Unraid confirmation is pending.

- 2026-12-25, owner requests: the app opens on Dashboard instead of Library; the music folder is written once. `MUSIC_SOURCE` and the `x-music` anchor are gone: `catalog.music_source()` reads the mount root from `/proc/self/mountinfo` (`/mnt/user/Musica` gives `/Musica`), and older stored full paths still match by suffix. Limits: a folder that is itself a mounted disk always reads `/`, so swapping such disks is not noticed; same for equal paths on different disks. Checked on disposable Linux folders: first start, old stored value, changed folder, keep, replace. No browser test; Unraid pending.

### First Unraid test fixes (2026-12-25, owner review pending)

- Defect: Apply failed on 22 FLAC files with "Not native FLAC". Probable cause: an ID3v2 tag before the stream (analysis skips it, the writer refused it). `tag_fields.flac` now steps over it untouched and refuses only if it holds ReplayGain fields. Synthetic v2.3/v2.4 prefixes with artwork: apply verified, prefix and stream metadata intact, restore byte-identical; conflicting prefix refused; plain FLAC unchanged. The owner's files are not confirmed yet.
- Library (owner approved): "Apply gain" now depends on saved results, not on the analysis just run: every known track in scope valid for the profile settings, at least one writable tag differing. It survives reload and selection changes. `analysis_id` removed from the tag plan API; the review token, fingerprints and confirmation remain. Files added since the last scan are not detected by the button. Logic checked in Node on real API output.
- Confirmation dialog: folder named once with file names below, format list and scope row removed, shorter text. History: "Folders" lists unique folders instead of every file, file name shown before its folder, wider Status, clearer error summary. No browser test.

- Library (owner request): while "Apply gain" covers a folder selection, its tracks appear checked. The scope stays the folder; unticking one switches to explicit tracks, unticking all returns the button to Analyze. Logic checked in Node with a fake page; no browser test.

### Code review fixes 1–4: history cleanup and album restore (2026-12-25, not committed)

- Source: full review of `41d2d6e`. Items 1–4 are fixed in `jobs.py` and `mutations.py`; 5–15 and three minor ones remain open (next group: 5–8, names/`._*`/links in scans and container stop).
- Fixed: cleared history keeps `clipping` (older cleared rows read it as empty); restore requires only tracks the job actually wrote; unwritten members are checked against Gainflow's own latest state; deleted or added tracks no longer prevent a restore.
- Owner decisions: restore the written files still present when an album changed; an externally altered or uncertain-and-changed member blocks the whole album and is named.
- Checks: temporary script (owner-approved, removed) in a network-less container on synthetic WAV and FLAC in tmpfs. All four defects reproduced before, ten cases passed after: write error, cancel, altered member, superseded witness, track added/deleted, FLAC, external change, Apply album guard, Delete all history; restores byte-identical. `git diff --check` clean. Not tested: browser UI, MP3/MP2/AIFF. The running container was not rebuilt.

### Code review fixes 5–8: scan names and container stop (2026-12-25, not committed)

- Fixed: Unicode names are scanned (only control characters, undecodable bytes and backslashes are refused); `._*` and non-audio entries are ignored, links included; audio-named links and unusable folder names are still reported and block the album; placeholder rows are dropped from track selections; stale rows leave the database on the next scan.
- Stop: `--timeout-graceful-shutdown 1` (planned 3; this Docker's default stop wait was about 3 s).
- Checks: temporary script (removed) on synthetic data in network-less containers; defects 5–8 reproduced first. After the fix all five scan cases passed; stop with an events client took about 1.5 s with exit 0, also during a 300-file write job (`cancelled`, 106 verified, no uncertain). Not tested: browser UI. The running container was not rebuilt. Items 9–15 and three minor ones remain open.

### Code review fixes 9–12, 14, 15 and minor ones (2026-12-25, not committed)

- 9: album membership is listed once per folder set and job, again when a folder entry is added or removed (300 one-track albums in one folder: 90,000 to 300 inspections, 33.7 s to 1.1 s).
- 10, owner decision: Analyze and Apply opens no file before confirmation. The job lists the files, so folder confirmations show no count (supersedes the count in §4); checked tracks still do. Files added before the job lists them are included.
- 11: live status omits `scope`; History receives unique folders for Apply, Remove and Restore.
- 12: History tooltips show plain text. 14: 60 s tolerance, measured once per wake-up.
- 15, owner decision: other programs' reference loudness and range fields are kept untouched; other unknown gain fields are still refused. They may not match new values after another target is applied.
- Minor: read-only formats are skipped with the right reason, not counted as errors; music folder change compares the exact path; folders named like `X: Live` accepted.
- Checks: temporary script (removed), synthetic WAV and FLAC, network-less containers. Eight defects reproduced, all nine cases passed after, including the restore cases of fixes 1–4. `node --check` passed. Not tested: browser UI (confirmation dialog, tooltips), MP3/MP2/AIFF. The running container was not rebuilt.
- Owner request: "?" popover on the Automations Schedule block: one job at a time, overlapping runs are skipped, choose different times. Visual review is the owner's.
- 13 (login) is implemented in the next entry.

### Sign-in page (2026-12-25, not committed, owner visual review pending)

- Purpose: stop other web pages (DNS rebinding included) from using the API. Known default credentials would defeat it, so the password is required and has no default. No host allowlist and no HTTPS requirement (owner decision).
- `auth.py`: ASGI middleware protects everything except `/login`, `/api/login` and `/static/`. Signed HttpOnly, SameSite=Lax cookie, 30 days, renewed on use at most once a day. The signing key is in the database (migration 0009) and is combined with the credentials: restarts keep sessions, changing user or password ends them. A wrong login waits one second.
- Without a password the web interface is locked, with a warning on the login page and in the log. Existing automations still run.
- UI: `login.html`, always dark; "Sign out" in Settings. An expired session returns to the login page. Dashboard and Library pages unchanged; only the shared request code in `library.js` was touched.
- Limits: sign out removes the cookie from the browser but does not revoke a copied one; without HTTPS the password crosses the LAN unencrypted.
- Checks: `node --check`; image built; curl on disposable containers with an empty music folder: locked state and log warning, 401 on APIs and event stream without a session, wrong and correct login, tampered cookie, sessions aged 2, 29 and 31 days, sign-out response, restart, changed password. Not tested: browser UI. The running container was not rebuilt.

- Owner request: the History File column shows the full path (`/folder/file`), cut on the left when too long (replaces "file name · folder"). `node --check`; no browser test.

- Owner request: the README and `.env.example` use the placeholder `change-me`, which the app treats as no password.

- Owner request: History is up to 1900 px wide; Status and gain columns fit their longest text (capped at 432 px) and File takes the rest. Settings used sits beside the job summary, which now holds the Restore button; the selected-file count is above the table and the checkbox column matches Library. `node --check`; no browser test.

### Library: Apply gain on unscanned folders (2026-12-26, not committed)

- Defect: with one album scanned and `/` selected, Analyze became Apply gain, because only catalogued tracks were checked. Now a folder selection is ready only if every folder was covered by a finished scan (`/api/scanned`); checked tracks are unchanged. Owner approved the Library change.
- Clear analysis and Replace library mark earlier scans as no longer valid. After Delete all history the button returns to Analyze until the next scan (saved results are reused).
- README: manual per-track gain with memory listed as a possible future feature (owner request).

### Continuous scanning and time left (2026-12-26, not committed)

- `measured_groups` keeps up to `workers` albums running and starts the next one as soon as one ends, before saving; it used to wait for a whole block. SQLite and tags are still written by one thread only.
- `eta` follows the bytes still to measure (reused files count as zero) and appears after 10 seconds, once one album has been measured. Library and History show it beside the percentage. No estimate while listing folders or writing tags. It is approximate and changes only when an album ends.
- Checks: temporary script (owner-approved, removed), 16 synthetic WAV albums of uneven length, network-less containers. 4 threads: 2.1 s before, 1.0 s after; LUFS, gain and peaks identical before and after and with 1 thread. Cancel, resume, full reuse and one corrupt file behaved as expected. Time wording checked in Node. Not tested: browser UI, real library speed, FLAC or MP3 in this run.

### Code review fixes: scan coverage and time left (2026-12-26, not committed)

- Apply gain is not offered for a folder that contains, or was only scanned from above, a subfolder that could not be listed (`scannedWhole` in `library.js`). Other folders of the same scan stay ready. A folder that stays unreadable keeps the button on Analyze for its parents.
- `eta` counts a group as zero work only if its saved results answer the profile (`catalog.reusable`, shared with `reuse`): a new target or an album that must be measured again now counts.
- Migration 0010 marks all earlier scans as no longer proving coverage, because older versions did not record a cleared analysis. After the update, each folder needs one new Analyze; saved results are reused.
- Checks: disposable network-less container, two synthetic WAV files: 0009 to 0010 upgrade, reuse on the next scan, unreadable folder then fixed, restart. `scannedWhole` checked in Node on seven cases. Not tested: time left during a long scan, browser UI. The running container was not rebuilt.

### Issue #2: functional and safety validation (2026-12-26)

Temporary script requested by the owner (removed), working tree code through the real HTTP API, disposable network-less container, copies of the synthetic fixtures. After each tag operation the hashes of all files were compared. 79 checks pass; two first failed because of errors in the script and passed once it was corrected.

- **Tags:** FLAC, and MP3, MP2, WAV and AIFF with ID3v2.3 and v2.4 (9 files). Apply, Remove and both restores: exact values, audio, artwork and other tags unchanged, original bytes back at the end. OGG, M4A (AAC, ALAC), WMA and WavPack are measured and never written. Opus, also inside MP4, is excluded.
- **Tracks and albums:** track and two-disc album loudness within 0.05 LU of the calculated value; single track, whole album, partial restore, added disc, unsupported sibling.
- **Automations:** real scheduled run with writing, simultaneous, disabled, late (server suspended), restart, missing folder; daylight saving, weekly and monthly dates.
- **Cancel and recovery:** cancel during analysis and during writing, process killed during a write, graceful stop. The interrupted file is reported as uncertain, its audio is intact, and a rescan and Apply recover it.
- **External changes, confirmations and scope:** edits after review and after Apply, same-size edit, deleted file; expired, reused and unconfirmed tokens, changed profile, path traversal, symlinks, no session.
- **Time left:** with a new target on unchanged files the estimate was within 3 s on a 15 s scan (measurement artificially slowed).
- **Frontend:** `node --check`, assets and element ids only.
- **Limits:** no browser test; a kill was simulated, not a power loss; no real network share or library (issue #3). Files without enough tag padding, or WAV and AIFF without an ID3 chunk, are refused by design and were not tested in this run.

### Clearer analysis messages (2026-12-26, not committed, owner visual review pending)

- Owner feedback from the Unraid test (716 tracks): scrolling, percentage and time left are fine. Errors gave no cause, "deferred" was unclear and could not be filtered, History tooltips were unreadable in the dark theme.
- Errors explain the likely cause and end with the rsgain message (`analysis.explain`); for MP3 and MP2 a trailing APE or Lyrics3 tag is named; older results change only when scanned again. "Deferred" is now "Album gain skipped" with a plain reason (display only, stored values unchanged; Dashboard preview label included). Library has an "Album gain skipped" status filter. Tooltips follow the theme.
- Finding, open: an MP3 with extra data after the audio (an APEv2 tag without ID3v1, Lyrics3, plain text) is rejected with "Audio decode failed" by the strict check in `rsgain-read.patch`, although its audio is intact. Reproduced on synthetic files. Not yet confirmed as the cause of the owner's 16 errors.
- History, Settings used: the library ID is removed and several folders open in a menu (owner request).
- Checks: `node --check`; synthetic scan with a valid file, trailing APE and Lyrics3 tags, damaged MP3 and cut FLAC. No browser test.

### Library: stable table position (2026-12-26, not committed, owner visual review pending)

- Owner request: checking or clearing tracks moved the table, because "Tag preview" and the "tracks selected" row appeared and disappeared. Both now keep their space while hidden (`app.css` only). No browser test.
- Owner request: "Reset columns" beside "Clear filter" restores the original visible columns and automatic widths and forgets the saved ones; sorting, filters and checked tracks are unchanged. Disabled when nothing differs. No browser test.

### History: larger folder menu (2026-12-26, not committed, owner visual review pending)

- Owner request: the folder menu in Settings used is wider (34rem) and much taller (70% of the window). CSS only, no browser test.

### README: project note and contact (2026-12-26, not committed)

- Owner request: the closing note now says the app was created with AI assistance, that no updates are planned except for particular problems, and gave a contact address, later removed from the README.

### README screenshots (2026-12-26, not committed)

- `docs/images/library.png` replaced with the owner's screenshot of the real library (owner accepts that folder and track names are public), browser bar cropped: 1920x916.
- `docs/images/tour.gif` built from six frames of the owner's recording (Dashboard, Library, Profiles, Automations, History, Settings; 2.5 s each, 1280x628, 410 KB), browser bar cropped, using only Windows libraries. Owner request: it replaces the Dashboard image at the top of the README (`dashboard.png` was deleted). The 77 MB original must not be committed.

### Future feature: lower RAM use (2026-12-26)

- Owner request: added to README "Possible future features" and tracked in a GitHub issue. Not started.

## 16. Handoff and completion

**Checkpoint procedure** (automatic, no user request):

1. Before starting a ticket, set `Status: In Progress` in its existing §15 section.
2. After each meaningful milestone or verification, record the implemented change, relevant files, checks and actual outcomes, limitations/blockers and exact next action under that ticket. Save immediately; avoid routine logs or a duplicate tracker.
3. Before moving to another ticket, requesting approval, stopping or ending the session, update the status (`Pending`, `In Progress`, `Completed`, `Blocked`) and save. Mark `Completed` only if all its checkboxes are satisfied. If blocked, record why and what will unblock it. Preserve stable ticket IDs, approved requirements and unrelated user edits.
4. On resume, follow the execution contract and reconcile saved state against the working tree/AGENTS.md and actual evidence. Never restart completed work or discard user changes. The last saved checkpoint survives an interruption; work since it may be unrecorded.

Suggested compact progress entry (add inside the active ticket only):

```text
Checkpoint: YYYY-MM-DD — milestone
Changes/files: ...
Verification: observed result(s), including skipped/failed checks
Remaining/blocker: ...
Next: exact action or unblocked ticket
```

**Release gate:** every ticket criterion and requirement accounted for, all critical safety gates satisfied, and any remaining limitations explicitly reported. Unresolved gates keep the affected capability disabled or incomplete. Deliver the local code and §8 documentation for owner review with actual verification evidence, not a claim of full success from partial checks. One session is a goal, not a guarantee of available quota or runtime. No automatic commit, push or deployment.
