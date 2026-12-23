# Third-party components

Local build inventory, pending image verification. No image is distributed.

* Python 3.13.16 slim Trixie (PSF and bundled notices), base index digest in Dockerfile. SQLite is public domain. Inspect the runtime SQLite version and Debian patch record before any WAL use.
* [rsgain 3.8](https://github.com/complexlogic/rsgain/releases/tag/v3.8), BSD-2-Clause, including CRCpp. Source checksum in Dockerfile. License files copied to /usr/local/share/doc/rsgain. Dynamic Debian dependencies include FFmpeg libraries, TagLib, libebur128 and inih. Inspect /usr/local/share/packages.tsv and /usr/share/doc/*/copyright in the built image. Debian packages resolve at build time. Confirm actual links, flags, licenses and corresponding sources before redistribution.
* [Tabler core 1.8.5](https://registry.npmjs.org/@tabler/core/-/core-1.8.5.tgz), MIT, CSS only, 772491 bytes, SHA256 b8d8fa356f7b778ae9cb0775cc4933c0158d456215fe92c7c367179403383106. Copyright 2018–2026 The Tabler Authors and codecalm.net Paweł Kuna. See gainflow/static/Tabler-LICENSE.txt. Bootstrap MIT notice retained for derived styles in Bootstrap-LICENSE.txt.
* Local npm distributions of tabulator-tables 6.7.1, wunderbaum 0.14.1 and chart.js 4.6.3 (including @kurkle/color 0.6.6), MIT. The corresponding *-LICENSE.txt notices are in gainflow/static.
* Lucide SVGs from lucide-icons/lucide tag 1.92.0, ISC and MIT (lucide-LICENSE.txt). JetBrains Mono Regular from JetBrains/JetBrainsMono tag v2.304, SIL OFL 1.1 (OFL.txt).

Additional local frontend files, bytes and SHA256

```text
chart.umd.min.js 222343 aa7281a46b2bee72d57d87f710ff7d4e085b6c44681b0eb79556dd2513c96ea8
chevron-right.svg 237 2758143d7b2434e4aa7307dfd34405c87909ff4052f21b5f3f40d45224b4f19b
folder.svg 342 f0d92b94b797a8ab7d4c4ae33c3236c47f64068351b4e14bdb5014ee42898a39
JetBrainsMono-Regular.woff2 92164 a9cb1cd82332b23a47e3a1239d25d13c86d16c4220695e34b243effa999f45f2
settings.svg 586 0ae27fd0f81999229e3127ac96c5b32edfea448e291d509e76212b917551d66b
square-check.svg 295 7e7683faad24baa43520945a95f6d44028fb862791911b13505c422ccba6e339
square.svg 261 bd979354f0ab184b95cecf03eedefe40c2dc65830ac6d7e60017b2b25a354acb
tabulator.min.css 28383 ff598d8e961398e09a8e52ab21740e5ed952c84feebbdacec8f8a362dd3f73db
tabulator.min.js 455489 4e218e8d309e9b704089e7808f5484f5257ea645ba4e4808c0ae13969500d55c
wunderbaum.css 21756 1ae1d7d7e5a78650b49b3b4d5e0af9c3119ce06ad23a05b0ddc8931e99776ddb
wunderbaum.umd.min.js 102824 a0f20f3a8d0c4c3ad03956a9f2765c546bc88b65ef04244a0b8a1691cb67686b
```

## Python packages

Exact Linux versions and allowed PyPI artifact hashes are in requirements.txt. License groups from package metadata follow. Preserve installed distribution notices and verify the actual wheels before redistribution.

* MIT — Alembic, annotated-doc, annotated-types, AnyIO, APScheduler, FastAPI, h11, Mako, Pydantic, pydantic-core, SQLAlchemy, typing-inspection, tzlocal
* BSD-3-Clause — Click, idna, MarkupSafe, Starlette, Uvicorn
* Apache-2.0 — opentelemetry-api
* PSF-2.0 — typing-extensions
* GPL-2.0-or-later — Mutagen

Before conveying binaries or images, retain all required notices, review compatibility and supply applicable complete corresponding source including build instructions and modifications. This inventory alone does not fulfill distribution obligations.
