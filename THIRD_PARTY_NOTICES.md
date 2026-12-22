# Third-party components

Local build inventory, pending image verification. No image is distributed.

* Python 3.13.16 slim Trixie (PSF and bundled notices), base index digest in Dockerfile. SQLite is public domain. Inspect the runtime SQLite version and Debian patch record before any WAL use.
* [rsgain 3.8](https://github.com/complexlogic/rsgain/releases/tag/v3.8), BSD-2-Clause, including CRCpp. Source checksum in Dockerfile. License files copied to /usr/local/share/doc/rsgain. Dynamic Debian dependencies include FFmpeg libraries, TagLib, libebur128 and inih. Inspect /usr/local/share/packages.tsv and /usr/share/doc/*/copyright in the built image. Debian packages resolve at build time. Confirm actual links, flags, licenses and corresponding sources before redistribution.
* [Tabler core 1.8.5](https://registry.npmjs.org/@tabler/core/-/core-1.8.5.tgz), MIT, CSS only, 772491 bytes, SHA256 b8d8fa356f7b778ae9cb0775cc4933c0158d456215fe92c7c367179403383106. Copyright 2018–2026 The Tabler Authors and codecalm.net Paweł Kuna. See gainflow/static/Tabler-LICENSE.txt. Bootstrap MIT notice retained for derived styles in Bootstrap-LICENSE.txt. No vendor JavaScript or fonts bundled.

## Python packages

Exact Linux versions and allowed PyPI artifact hashes are in requirements.txt. License groups from package metadata follow. Preserve installed distribution notices and verify the actual wheels before redistribution.

* MIT — Alembic, annotated-doc, annotated-types, AnyIO, APScheduler, FastAPI, h11, Mako, Pydantic, pydantic-core, SQLAlchemy, typing-inspection, tzlocal
* BSD-3-Clause — Click, idna, MarkupSafe, Starlette, Uvicorn
* Apache-2.0 — opentelemetry-api
* PSF-2.0 — typing-extensions
* GPL-2.0-or-later — Mutagen

Before conveying binaries or images, retain all required notices, review compatibility and supply applicable complete corresponding source including build instructions and modifications. This inventory alone does not fulfill distribution obligations.
