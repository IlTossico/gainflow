# Third-party components

Local Linux amd64 build inventory, 2026-12-23. No image is distributed.

* Python 3.13.16 slim Trixie (PSF and bundled notices), base index digest in Dockerfile. The base also includes pip 26.2.1 (MIT). SQLite 3.46.1 (Debian 3.46.1-7+deb13u2, public domain core) uses rollback journaling.
* [rsgain 3.8](https://github.com/complexlogic/rsgain/releases/tag/v3.8) (BSD-2-Clause) includes CRC++ (BSD-3-Clause). See /usr/local/share/doc/rsgain/LICENSE and LICENSE-CRCpp in the image. Dockerfile pins the source checksum, applies rsgain-read.patch for stream and decoder checks and guards an optional TagLib header.
* Direct media and utility libraries in the checked build include FFmpeg libavcodec61, libavformat61, libavutil59 and libswresample5 (7:7.1.6-0+deb13u1, libavcodec reports GPL version 2 or later), libtag2 2.0.2-2 (LGPL-2.1 or MPL-1.1), libebur128-1 1.2.6-1+b2 (MIT and BSD notices), libinih1 59-1 (BSD-3-Clause) and libfmt10 10.1.1+ds1-4 (MIT with embedded exception). Debian packages resolve at build time. Check /usr/local/share/packages.tsv and /usr/share/doc/*/copyright for the actual versions and component-specific terms in each rebuild.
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

Exact Linux versions and allowed PyPI artifact hashes are in requirements.txt. The 21 installed application distributions matched those pins. License groups follow the installed metadata. Preserve the license files in each distribution's .dist-info directory.

* MIT — Alembic, annotated-doc, annotated-types, AnyIO, APScheduler, FastAPI, h11, Mako, Pydantic, pydantic-core, SQLAlchemy, typing-inspection, tzlocal
* BSD-3-Clause — Click, idna, MarkupSafe, Starlette, Uvicorn
* Apache-2.0 — opentelemetry-api
* PSF-2.0 — typing-extensions
* GPL-2.0-or-later — Mutagen

Gainflow uses GPL-3.0-only. Mutagen and the linked FFmpeg build permit GPLv3, and Apache-2.0 is compatible with GPLv3. Keep the font under the OFL and retain the separate vendor notices. See the [GNU license list](https://www.gnu.org/licenses/license-list.html) and sections 1, 5 and 6 of LICENSE. Before conveying binaries or images, review the complete transitive inventory for that build, retain required notices and supply applicable corresponding source, including upstream sources, patches, editable sources of minified assets and build instructions. This inventory is not a corresponding-source bundle.
