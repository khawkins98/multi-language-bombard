#!/bin/sh
# Builds the site into dist/. Usage: tools/build.sh [blood] [cpp] [rust] [zig] [js]
set -eu
cd "$(dirname "$0")/.."
ROOT="$PWD"; TOOLS="${TOOLS:-$ROOT/../.tools}"; EMSDK="${EMSDK:-$HOME/emsdk}"
LLVM="$EMSDK/upstream/bin"; EMSCRIPTEN="$EMSDK/upstream/emscripten"
mkdir -p build dist

# Emscripten runs this pass on C and C++ by itself, so the other compilers get it as well.
optimise() {
    "$LLVM/wasm-opt" -O3 --enable-simd --enable-threads --enable-bulk-memory --enable-bulk-memory-opt --enable-sign-ext --enable-mutable-globals \
        --enable-nontrapping-float-to-int --enable-multivalue --enable-reference-types "$1" -o "$2"
}
module="--no-entry -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB -sERROR_ON_UNDEFINED_SYMBOLS=0 -Wno-undefined"

build_blood() {
    # Each part is a package of its own that shares math.blood. Blood does not follow links, so put together a copy.
    # It also refuses a cache inside the project, so give it a temporary home instead of the real one.
    at="$ROOT/build/blood-$1"; cache="${TMPDIR:-/tmp}/bombard-blood-home"
    rm -rf "$at"; mkdir -p "$at" "$cache"
    cp blood/package.blood blood/math.blood "blood/$1/"*.blood "$at/"
    (cd "$at" && HOME="$cache" BLOOD_CC="$LLVM/clang" BLOOD_WASM_LD="$LLVM/wasm-ld" \
        "$TOOLS/blood/blood" build bombard.main --release --opt 3 --lto full --target wasm32-unknown-unknown --emit cdylib -o "$at/out.wasm")
    optimise "$at/out.wasm" "dist/$1-blood.wasm"
}

build_cpp() {
    # -ffp-contract=off stops clang rounding a sum differently when it works it out at compile time.
    # Library and overflow checks are on, so that an index out of range or a sum that does not fit stops the game,
    # as it does in Blood and Rust.
    "$EMSCRIPTEN/em++" -std=c++23 -O3 -flto -DNDEBUG -msimd128 -ffp-contract=off \
        -D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST -fsanitize=signed-integer-overflow,unsigned-integer-overflow \
        -fsanitize-trap=signed-integer-overflow,unsigned-integer-overflow -fno-exceptions -fno-rtti -Wall -Wextra \
        "cpp/$1/"*.cpp $module -sINITIAL_MEMORY=2MB -o "dist/$1-cpp.wasm"
}

build_zig() {
    # -rdynamic would also ship the compiler runtime's unused exports.
    exports=$(sed -nE 's/^export fn ([a-z_]+)\(.*/--export=\1/p' "zig/$1.zig")
    "$TOOLS/zig/zig" build-exe "zig/$1.zig" -target wasm32-freestanding -mcpu=baseline+simd128 \
        -O ReleaseSafe -fno-entry $exports -fstrip -femit-bin="build/$1-zig.wasm"
    optimise "build/$1-zig.wasm" "dist/$1-zig.wasm"
}

build_rust() {
    optimise "rust/target/wasm32-unknown-unknown/release/$1.wasm" "dist/$1-rust.wasm"
}

# The parts do not depend on each other, so build them side by side.
pids=""
later() { "$@" & pids="$pids $!"; }
for language in ${*:-blood cpp rust zig}; do
    case "$language" in
        js) continue ;; # Copied with the rest of web/ below.
        blood|cpp|zig) ;;
        rust) (cd rust && cargo build --quiet --release --target wasm32-unknown-unknown) ;;
        *) echo "Unknown language: $language" >&2; exit 1 ;;
    esac
    for part in game physics graphics; do
        later "build_$language" "$part"
    done
done
for pid in $pids; do wait "$pid"; done

cp web/* dist/
# Refresh an existing site after JS edits without the Wasm toolchains.
if [ "${*}" = js ]; then exit 0; fi
RUST_DOC="$(rustc --print sysroot)/share/doc/rust"
{
    echo "Bombard's WebAssembly files contain parts of the software below."
    for notice in "Zig:$TOOLS/zig/LICENSE" "Blood:$TOOLS/blood/LICENSE" "Blood, third parties:$TOOLS/blood/THIRD-PARTY-NOTICES.md" \
        "Blood, Unicode data:$TOOLS/blood/UNICODE-LICENSE.txt" "Rust standard library, copyright the Rust Project contributors:$RUST_DOC/licenses/MIT.txt" \
        "Emscripten:$EMSCRIPTEN/LICENSE" "musl C library, in the C++ files:$EMSCRIPTEN/system/lib/libc/musl/COPYRIGHT"; do
        printf '\n\n======== %s\n\n' "${notice%%:*}"
        cat "${notice#*:}"
    done
} > dist/notices.txt
