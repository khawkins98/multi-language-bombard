#!/bin/sh
# Fetches pinned Blood and Zig compilers into ../.tools, which Git ignores. Needs curl.
set -eu
BLOOD=0.0.28
ZIG=0.14.1
case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) ZIG_TARGET=aarch64-macos ZIG_SHA=39f3dc5e79c22088ce878edc821dedb4ca5a1cd9f5ef915e9b3cc3053e8faefa
        PLATFORM=macos-arm64 SHA=67037f4b13d6e8eacfd9f320dac2a02f9f6fe393263bed06d02ba281db2d9ee1 ;;
    Linux-x86_64) ZIG_TARGET=x86_64-linux ZIG_SHA=24aeeec8af16c381934a6cd7d95c807a8cb2cf7df9fa40d359aa884195c4716c
        PLATFORM=linux-x86_64 SHA=6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b ;;
    Linux-aarch64) ZIG_TARGET=aarch64-linux ZIG_SHA=f7a654acc967864f7a050ddacfaa778c7504a0eca8d2b678839c21eea47c992b
        PLATFORM=linux-arm64 SHA=657610f36a2c0b04148a651f2f1308f58ef304e11f2991a4b7e0ad2207db1bce ;;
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
if [ ! -x "$TOOLS/zig/zig" ] || [ "$("$TOOLS/zig/zig" version)" != "$ZIG" ]; then
    curl -fsSL -o "$WORK/zig.tar.xz" "https://ziglang.org/download/$ZIG/zig-$ZIG_TARGET-$ZIG.tar.xz"
    echo "$ZIG_SHA  $WORK/zig.tar.xz" | shasum -a 256 -c -
    mkdir -p "$TOOLS/zig"
    tar -xJf "$WORK/zig.tar.xz" --strip-components=1 -C "$TOOLS/zig"
fi
echo "Tools are ready in $TOOLS"
