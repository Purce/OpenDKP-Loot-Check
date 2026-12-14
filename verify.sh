#!/bin/sh
# Check that an .xpi someone gave you contains exactly what this source builds.
#   ./verify.sh path/to/OpenDKP-Loot-Check.xpi
# Works for unsigned and Mozilla-signed files (signing only adds a META-INF/ folder, which is ignored).
set -eu
[ $# -eq 1 ] || { echo "usage: $0 file.xpi"; exit 2; }
XPI="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
cd "$(dirname "$0")"
ID=$(unzip -p "$XPI" manifest.json | grep -o '"id": "[^"]*"' | head -1 | cut -d'"' -f4)
ADDON_ID="$ID" ./build.sh >/dev/null
WORK=$(mktemp -d "${TMPDIR:-/tmp}/odlc-verify.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
unzip -q "$XPI" -d "$WORK/given"
rm -rf "$WORK/given/META-INF"
unzip -q OpenDKP-Loot-Check.xpi -d "$WORK/built"
if diff -r "$WORK/given" "$WORK/built" >/dev/null; then
  echo "OK: $1 matches this source exactly (add-on id: $ID)"
else
  echo "MISMATCH: $1 differs from this source:"
  diff -r "$WORK/given" "$WORK/built" | head -40
  exit 1
fi
