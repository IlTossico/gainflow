FROM python:3.13.16-slim-trixie@sha256:cf50a4f6ac4f026458b08d5222023d700ac806410dff5e9ca8728fa44f2b850f AS base

FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential cmake pkg-config xz-utils libavcodec-dev libavformat-dev \
    libavutil-dev libswresample-dev libtag1-dev libebur128-dev libinih-dev libfmt-dev
ADD --checksum=sha256:0c590fa8ecd084e181dca6d4776f29d532d36c53cb8fde56f87f1270ce45a3cd https://github.com/complexlogic/rsgain/releases/download/v3.8/rsgain-3.8-source.tar.xz /tmp/src.tar.xz
WORKDIR /src
COPY rsgain-read.patch /tmp/
# Trixie's TagLib 2.0.2 lacks the optional Matroska feature header.
RUN tar -xJf /tmp/src.tar.xz --strip-components=1 && \
    patch -p1 --fuzz=0 < /tmp/rsgain-read.patch && \
    sed -i '/^#include <taglib\/taglib_config.h>$/c\#if __has_include(<taglib/taglib_config.h>)\n#include <taglib/taglib_config.h>\n#endif' src/rsgain.hpp && \
    cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && \
    cmake --build build -j2 && cmake --install build && \
    ldd /usr/local/bin/rsgain > /tmp/linked && \
    awk '/=> \// {print $3}' /tmp/linked | xargs realpath | xargs dpkg-query -S > /tmp/owners && \
    cut -d: -f1 /tmp/owners | sort -u > /tmp/runtime
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes --only-binary=:all: --prefix=/install -r requirements.txt

FROM base
COPY --from=build /tmp/runtime /tmp/runtime
RUN apt-get update && xargs apt-get install -y --no-install-recommends < /tmp/runtime && \
    rm -rf /var/lib/apt/lists/* && dpkg-query -W > /usr/local/share/packages.tsv
COPY --from=build /install/ /usr/local/
COPY --from=build /usr/local/bin/rsgain /usr/local/bin/
COPY --from=build /src/LICENSE* /usr/local/share/doc/rsgain/
WORKDIR /app
COPY gainflow gainflow
# Give changed scripts and styles new cache keys when rebuilding the UI.
RUN set -eu; cd gainflow/static; \
    for asset in *.js *.css; do \
        digest=$(sha256sum "$asset"); \
        sed -i "s|/static/$asset\"|/static/$asset?v=${digest%% *}\"|g" index.html login.html; \
    done
COPY LICENSE THIRD_PARTY_NOTICES.md requirements.txt ./
ENV PYTHONDONTWRITEBYTECODE=1
USER 10001:10001
RUN pip check && rsgain --version && rsgain custom -h && python -c "import sqlite3, fastapi.sse, gainflow.main; print(sqlite3.sqlite_version)"
EXPOSE 8472
# Started as root: give /config to PUID:PGID (not recursively), then drop to it.
ENTRYPOINT ["sh", "-c", "if [ $(id -u) = 0 ]; then u=${PUID:-99} g=${PGID:-100}; chown $u:$g /config || exit 1; exec setpriv --reuid=$u --regid=$g --clear-groups \"$@\"; fi; exec \"$@\"", "--"]
CMD ["uvicorn", "gainflow.main:app", "--host", "0.0.0.0", "--port", "8472", "--workers", "1", "--timeout-graceful-shutdown", "1"]
