# Corresponding source for a published Gainflow image.
# docker build -f sources.Dockerfile --build-arg APP=<app image> .
ARG APP
FROM ${APP} AS fetch
USER root
WORKDIR /sources/debian
# Current mirrors cover packages installed by the build; the snapshot named in
# debian.sources covers the older versions shipped with the base image.
RUN set -eu; \
    list=/etc/apt/sources.list.d/debian.sources; \
    stamp=$(sed -n 's|^# http://snapshot.debian.org/archive/debian/\([0-9TZ]*\)$|\1|p' $list | head -1); \
    test -n "$stamp"; \
    sed -i 's/^Types: deb$/Types: deb deb-src/' $list; \
    printf 'Types: deb-src\nURIs: http://snapshot.debian.org/archive/%s/%s\nSuites: %s\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.pgp\n\n' \
        debian "$stamp" "trixie trixie-updates" debian-security "$stamp" trixie-security \
        > /etc/apt/sources.list.d/snapshot.sources; \
    apt-get -o Acquire::Check-Valid-Until=false update; \
    dpkg-query -W -f='${source:Package}=${source:Version}\n' | sort -u > ../debian-packages.txt; \
    xargs apt-get source --download-only < ../debian-packages.txt
ADD --checksum=sha256:0c590fa8ecd084e181dca6d4776f29d532d36c53cb8fde56f87f1270ce45a3cd https://github.com/complexlogic/rsgain/releases/download/v3.8/rsgain-3.8-source.tar.xz /sources/
COPY Dockerfile rsgain-read.patch requirements.txt /sources/

FROM scratch
COPY --from=fetch /sources /sources
