#!/bin/sh
# Fetches and builds the pinned tools into ../.tools, which Git ignores. Needs Git, CMake, curl and Emscripten 5.0.7.
set -eu
BLOOD=0.0.28
BOX3D=804557eb957ae77454c33f09b34a23bd4ffb0708
case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) PLATFORM=macos-arm64 SHA=67037f4b13d6e8eacfd9f320dac2a02f9f6fe393263bed06d02ba281db2d9ee1 ;;
    Linux-x86_64) PLATFORM=linux-x86_64 SHA=6722f48ec0407017595c0539682077132385607710f1657e3766884a6483365b ;;
    Linux-aarch64) PLATFORM=linux-arm64 SHA=657610f36a2c0b04148a651f2f1308f58ef304e11f2991a4b7e0ad2207db1bce ;;
    *) echo "No Blood $BLOOD release for this machine" >&2; exit 1 ;;
esac
cd "$(dirname "$0")/../.."
TOOLS="${TOOLS:-$PWD/.tools}"; EMSDK="${EMSDK:-$HOME/emsdk}"
WORK="$(mktemp -d)"; trap 'rm -rf "$WORK"' EXIT

if [ ! -x "$TOOLS/blood/blood" ]; then
    curl -fsSL -o "$WORK/blood.tar.gz" "https://github.com/anomalyco/blood/releases/download/v$BLOOD/blood-$BLOOD-$PLATFORM.tar.gz"
    echo "$SHA  $WORK/blood.tar.gz" | shasum -a 256 -c -
    mkdir -p "$WORK/blood" "$TOOLS/blood"
    tar -xzf "$WORK/blood.tar.gz" -C "$WORK/blood"
    cp -R "$(dirname "$(find "$WORK/blood" -type f -name blood | head -1)")/." "$TOOLS/blood/"
fi

if [ ! -f "$TOOLS/box3d/libbox3d.a" ]; then
    git init -q "$WORK/box3d"
    git -C "$WORK/box3d" fetch -q --depth 1 https://github.com/erincatto/box3d.git "$BOX3D"
    git -C "$WORK/box3d" checkout -q FETCH_HEAD
    "$EMSDK/upstream/emscripten/emcmake" cmake -S "$WORK/box3d" -B "$WORK/build" -DCMAKE_BUILD_TYPE=Release \
        -DBOX3D_SAMPLES=OFF -DBOX3D_BENCHMARKS=OFF -DBOX3D_UNIT_TESTS=OFF -DBOX3D_DOCS=OFF >/dev/null
    cmake --build "$WORK/build" --target box3d --parallel 4 >/dev/null
    mkdir -p "$TOOLS/box3d"
    cp -R "$WORK/box3d/include" "$WORK/box3d/LICENSE" "$TOOLS/box3d/"
    cp "$(find "$WORK/build" -name libbox3d.a | head -1)" "$TOOLS/box3d/"
fi
# Blood and Rust link this small library directly; Emscripten builds it on first use.
[ -f "$EMSDK/upstream/emscripten/cache/sysroot/lib/wasm32-emscripten/libcompiler_rt.a" ] || "$EMSDK/upstream/emscripten/embuilder" build libcompiler_rt
echo "Tools are ready in $TOOLS"
