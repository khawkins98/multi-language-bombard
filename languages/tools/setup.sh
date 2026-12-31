#!/bin/sh
# Fetches the pinned Blood compiler into ../.tools, which Git ignores. Needs curl.
set -eu
BLOOD=0.0.28
case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) PLATFORM=macos-arm64 SHA=67037f4b13d6e8eacfd9f320dac2a02f9f6fe393263bed06d02ba281db2d9ee1 ;;
    Linux-x86_64) PLATFORM=linux-x86_64 SHA=6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b ;;
    Linux-aarch64) PLATFORM=linux-arm64 SHA=657610f36a2c0b04148a651f2f1308f58ef304e11f2991a4b7e0ad2207db1bce ;;
    *) echo "No Blood $BLOOD release for this machine" >&2; exit 1 ;;
esac
cd "$(dirname "$0")/../.."
TOOLS="${TOOLS:-$PWD/.tools}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

if [ ! -x "$TOOLS/blood/blood" ]; then
    curl -fsSL -o "$WORK/blood.tar.gz" "https://github.com/anomalyco/blood/releases/download/v$BLOOD/blood-$BLOOD-$PLATFORM.tar.gz"
    echo "$SHA  $WORK/blood.tar.gz" | shasum -a 256 -c -
    mkdir -p "$WORK/blood" "$TOOLS/blood"
    tar -xzf "$WORK/blood.tar.gz" -C "$WORK/blood"
    cp -R "$(dirname "$(find "$WORK/blood" -type f -name blood | head -1)")/." "$TOOLS/blood/"
fi
echo "Tools are ready in $TOOLS"
