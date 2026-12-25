# Third-party components

Local Linux amd64 build inventory, 2026-12-24. Published images are built from the same pins by GitHub Actions.

* Python 3.13.16 slim Trixie (PSF and bundled notices), base index digest in Dockerfile. The base also includes pip 26.2.1 (MIT). SQLite 3.46.1 (Debian 3.46.1-7+deb13u2, public domain core) uses rollback journaling.
* [rsgain 3.8](https://github.com/complexlogic/rsgain/releases/tag/v3.8) (BSD-2-Clause) includes CRC++ (BSD-3-Clause). See /usr/local/share/doc/rsgain/LICENSE and LICENSE-CRCpp in the image. Dockerfile pins the source checksum, applies rsgain-read.patch for stream and decoder checks and guards an optional TagLib header.
* Direct media and utility libraries in the checked build include FFmpeg libavcodec61, libavformat61, libavutil59 and libswresample5 (7:7.1.6-0+deb13u1, libavcodec reports GPL version 2 or later), libtag2 2.0.2-2 (LGPL-2.1 or MPL-1.1), libebur128-1 1.2.6-1+b2 (MIT and BSD notices), libinih1 59-1 (BSD-3-Clause) and libfmt10 10.1.1+ds1-4 (MIT with embedded exception). Debian packages resolve at build time. Check /usr/local/share/packages.tsv and /usr/share/doc/*/copyright for the actual versions and component-specific terms in each rebuild.
* [Tabler core 1.8.5](https://registry.npmjs.org/@tabler/core/-/core-1.8.5.tgz), MIT, CSS only, 772491 bytes, SHA256 b8d8fa356f7b778ae9cb0775cc4933c0158d456215fe92c7c367179403383106. Copyright 2018–2026 The Tabler Authors and codecalm.net Paweł Kuna. See gainflow/static/Tabler-LICENSE.txt. Bootstrap MIT notice retained for derived styles in Bootstrap-LICENSE.txt.
* Local npm distributions of tabulator-tables 6.7.1, wunderbaum 0.14.1 and chart.js 4.6.3 (including @kurkle/color 0.6.6), MIT. The corresponding *-LICENSE.txt notices are in gainflow/static.
* Lucide SVGs from lucide-icons/lucide tag 1.92.0, ISC and MIT (lucide-LICENSE.txt).
* Inter variable (Inter Project Authors) and IBM Plex Mono Regular (IBM Corp.), Latin WOFF2 from @fontsource-variable/inter and @fontsource/ibm-plex-mono 5.3.2, SIL OFL 1.1 (inter-OFL.txt and ibm-plex-mono-OFL.txt).

Additional local frontend files, bytes and SHA256

```text
audio-lines.svg 431 5d44113aac6cfffe6a15fa0f7b20766a06253a43a9587c9d6609136e04d30bec
circle-help.svg 404 7bb509005b69b89ef3e7b2b21c2fa489d4b8fe61dba4e252aaf0ce198ee568cd
columns-3.svg 388 3c9a06ec5c4c7929ccfe5b15c03a8591cab7d2e89fb49b9b78057eb5e3d0c341
download.svg 397 e6a57f6bde4aab52bb690f89815f79e6976d8fcc3f826f2e744b9f42e7aa56eb
eraser.svg 460 75f49a4b09c28f64d5ecba1cf1f9f09d194eb8cae6df0babe8df83574797285a
list-music.svg 419 15184648bbffa33c0f29295bc5394cb1f6dfb17b8dfc0b9202e67bdfc7d60e3e
rotate-ccw.svg 378 3be4cdb35850d21d10616e69288ca6eda4e9277f842e022e67633e461b18f6c5
scan-line.svg 470 757d7fc7afa4f5efa0048fd41d6348cd5b315e1dc753b312aa37d83c49bd8ff1
square-minus.svg 367 8225c292a3080e7116510dae0b6c0471c55bfee72fb343a0a68c15bea1c9ca6c
tags.svg 581 915c1ce6718525d077c5c1ee9501f7d41a416054a368aa928feb24610732af24
chart.umd.min.js 222343 aa7281a46b2bee72d57d87f710ff7d4e085b6c44681b0eb79556dd2513c96ea8
chevron-right.svg 237 2758143d7b2434e4aa7307dfd34405c87909ff4052f21b5f3f40d45224b4f19b
folder.svg 342 f0d92b94b797a8ab7d4c4ae33c3236c47f64068351b4e14bdb5014ee42898a39
ban.svg 359 7408ff8509896b5ee3be0871ecf1ba4891ac0b6c9fd65770ef1a8bc68e6dd732
circle-check.svg 361 9c1c297cc20d43b8f609061421b0766b06740b664fbb5ec1082f42bc479be0dc
circle-x.svg 372 2fe38b347a0ca6d982454e841459fabb4ad90a6c2c3d5886cf6303d96dad14bd
clock.svg 347 20ad4c5261d5df6e1815f78fb0feaf05f11912023fe494711accdfd4ffb1f47a
history.svg 402 b0bc8de905fbc8d5bacb60dd1bbc496ddbaa96fad20b2fe4121a6ca85b8ba16c
ibm-plex-mono-latin-400-normal.woff2 14648 7ced53420784c93cecccb7c27237594f0e41e5a7990581565f0aef8eda9e9d2f
inter-latin-wght-normal.woff2 48368 7607354f1c7c3affaa83d5efbc70b35528d5f4a9d2976f5537c21a5ffc9caa90
layout-dashboard.svg 503 dbb1bc653a08ab6c4a0b69cedfe36af7adf89d6b6862a3eeedd10dbcb2064721
library.svg 382 89a1dd1007b3635c7ee31a194890d4c14337b7c26060f11e444d058816c70efb
loader-circle.svg 335 5bcf142adf8b3cec1bbb704f46371e97aad682b98e3e521aff6f736829cf69c9
panel-left-close.svg 401 7310be56382ef51212033474218f85f8a94269ac6158b7c3e324288b3bef5dfa
sliders-horizontal.svg 511 963eb670f19078692eb541e290ba8fc4c13feb70486019e029ea60da5b2a293a
triangle-alert.svg 430 54702980affde665917773393478154ce77a27447c9d290435b460d33306f5ad
workflow.svg 430 a9c26005652df98864b4aeafca08833aa88047439e68479d27f3c5d2ff69032e
settings.svg 586 0ae27fd0f81999229e3127ac96c5b32edfea448e291d509e76212b917551d66b
square-check.svg 295 7e7683faad24baa43520945a95f6d44028fb862791911b13505c422ccba6e339
square.svg 261 bd979354f0ab184b95cecf03eedefe40c2dc65830ac6d7e60017b2b25a354acb
copy.svg 414 7c8e933c436663dc0846264c8a013a82d1c78ab23c5314d0ec430828b73b3bd0
moon.svg 333 d2fe2cbc7f24290bdcee7b26c6c0e777b801fbbb3f3a0753c513a547587f6b4c
plus.svg 331 43897185cd94f06cd326460d41569ddfe48891c7e929c63f8a904d466e036907
save.svg 492 88028b73527c455bc4e9764cfaf35bbe00b027a6378f611b47d01f594cf9b0ca
sun.svg 559 1b875daddaf12f50fa79e90308c11bd47e8fb783d7049dc5f6ca13b8559ac8d9
trash-2.svg 460 3e793acaffb7790caac14911d5a826e84ce122e4f2f7a6821db95f2eef64d509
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

Gainflow uses GPL-3.0-only. Mutagen and the linked FFmpeg build permit GPLv3, and Apache-2.0 is compatible with GPLv3. Keep the fonts under the OFL and retain the separate vendor notices. See the [GNU license list](https://www.gnu.org/licenses/license-list.html) and sections 1, 5 and 6 of LICENSE. Before conveying binaries or images, review the complete transitive inventory for that build, retain required notices and supply applicable corresponding source, including upstream sources, patches, editable sources of minified assets and build instructions. This inventory is not a corresponding-source bundle.

Published images have a companion `ghcr.io/iltossico/gainflow:<tag>-sources` image ([sources.Dockerfile](sources.Dockerfile)) with the Debian source packages of everything installed, the rsgain source, its patch and the build files. Gainflow and Mutagen are shipped as source inside the application image.
