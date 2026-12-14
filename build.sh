#!/bin/sh
# Build OpenDKP-Loot-Check.xpi from opendkp-raidloot-rank.user.js.
# Reproducible: the same source always gives a byte-identical .xpi, so anyone can rebuild
# and compare its SHA-256 with a published release.
#
#   ./build.sh                      build with the official add-on ID
#   ADDON_ID=me@example ./build.sh  build with your own ID (needed to sign it with your own Mozilla account)
set -eu
cd "$(dirname "$0")"
export TZ=UTC LC_ALL=C
ID="${ADDON_ID:-opendkp-loot-check@purce}"
VER=$(grep -m1 '@version' opendkp-raidloot-rank.user.js | awk '{print $3}')

# content.js = small browser shims + the userscript body (header removed). Nothing else.
{ cat content-prefix.js
  sed '/^\/\/ ==UserScript==/,/^\/\/ ==\/UserScript==/d' opendkp-raidloot-rank.user.js
  printf '\n})();\n'; } > src/content.js

# Stamp version and ID into the manifest.
sed -e "s/\"version\": \"[^\"]*\"/\"version\": \"$VER\"/" \
    -e "s/\"id\": \"[^\"]*\"/\"id\": \"$ID\"/" manifest.template.json > src/manifest.json

# Fixed timestamps + sorted file list + no extra attributes => deterministic zip.
find src -type f -exec touch -t 202001010000 {} +
rm -f OpenDKP-Loot-Check.xpi
# Only the add-on's own files go in (never stray files such as web-ext's .amo-upload-uuid).
(cd src && { echo manifest.json; echo background.js; echo content.js; find icons -type f -name '*.png'; } | sort | zip -q -X -D -@ ../OpenDKP-Loot-Check.xpi)
echo "Built OpenDKP-Loot-Check.xpi  version $VER  id $ID"
if command -v sha256sum >/dev/null; then sha256sum OpenDKP-Loot-Check.xpi; else shasum -a 256 OpenDKP-Loot-Check.xpi; fi
