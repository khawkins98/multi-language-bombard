#!/bin/sh
# Builds the whole site into dist/. Usage: tools/build.sh [blood] [cpp] [rust]
set -eu
cd "$(dirname "$0")/.."
ROOT="$PWD"; TOOLS="$ROOT/../.tools"; EMSDK="${EMSDK:-$HOME/emsdk}"
LLVM="$EMSDK/upstream/bin"; SYSROOT="$EMSDK/upstream/emscripten/cache/sysroot"
OUT="$ROOT/build"; mkdir -p "$OUT/lib" dist

# The physics is compiled once, so all three link the same machine code.
if [ ! -f "$OUT/lib/libbombard_phys.a" ] || [ -n "$(find physics -newer "$OUT/lib/libbombard_phys.a")" ]; then
    for f in phys shims; do
        "$LLVM/clang" --target=wasm32-unknown-emscripten -O3 -DNDEBUG -msimd128 -Wall -Wextra -Wno-builtin-requires-header \
            -isystem "$SYSROOT/include" -I"$TOOLS/box3d/include" -c "physics/$f.c" -o "$OUT/$f.o"
    done
    rm -f "$OUT/lib/"*.a
    "$LLVM/llvm-ar" rcs "$OUT/lib/libbombard_phys.a" "$OUT/phys.o" "$OUT/shims.o"
    cp "$TOOLS/box3d/libbox3d.a" "$SYSROOT/lib/wasm32-emscripten/libcompiler_rt.a" "$OUT/lib/"
fi

# Emscripten runs this pass on C++ by itself, so the other two get it as well.
optimise() {
    "$LLVM/wasm-opt" -O3 --enable-simd --enable-threads --enable-bulk-memory --enable-bulk-memory-opt --enable-sign-ext --enable-mutable-globals \
        --enable-nontrapping-float-to-int --enable-multivalue --enable-reference-types "$1" -o "$2"
}

build_blood() {
    rm -rf blood/vendor; mkdir -p blood/vendor; cp -R "$OUT/lib" blood/vendor/lib
    # Blood refuses a cache inside the project, so give it a temporary home instead of the real one.
    CACHE="${TMPDIR:-/tmp}/bombard-blood-home"; mkdir -p "$CACHE"
    (cd blood && HOME="$CACHE" BLOOD_CC="$LLVM/clang" BLOOD_WASM_LD="$LLVM/wasm-ld" \
        "$TOOLS/blood/blood" build bombard.main --target wasm32-unknown-unknown --emit cdylib -o "$OUT/blood.wasm")
    optimise "$OUT/blood.wasm" dist/blood.wasm
}

build_cpp() {
    # shims.c is left out: C++ brings a real C library.
    # -ffp-contract=off stops clang rounding a sum differently when it works it out at compile time.
    # Library and overflow checks are on, so that an index out of range or a sum that does not fit stops the game,
    # as it does in Blood and Rust.
    "$EMSDK/upstream/emscripten/em++" -std=c++23 -O3 -flto -DNDEBUG -msimd128 -ffp-contract=off \
        -D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST -fsanitize=signed-integer-overflow,unsigned-integer-overflow \
        -fsanitize-trap=signed-integer-overflow,unsigned-integer-overflow -fno-exceptions -fno-rtti -Wall -Wextra \
        -Iphysics cpp/*.cpp "$OUT/phys.o" "$OUT/lib/libbox3d.a" --no-entry -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=2MB -sSTACK_SIZE=1MB -sERROR_ON_UNDEFINED_SYMBOLS=0 \
        -Wno-undefined -o dist/cpp.wasm
}

build_rust() {
    (cd rust && BOMBARD_LIB="$OUT/lib" cargo build --quiet --release --target wasm32-unknown-unknown)
    optimise rust/target/wasm32-unknown-unknown/release/bombard.wasm dist/rust.wasm
}

# The languages do not depend on each other, so build them side by side.
pids=""
for lang in ${*:-blood cpp rust}; do "build_$lang" & pids="$pids $!"; done
for pid in $pids; do wait "$pid"; done

cp web/* dist/
RUST_DOC="$(rustc --print sysroot)/share/doc/rust"; EMSCRIPTEN="$EMSDK/upstream/emscripten"
{
    echo "Bombard's WebAssembly files contain parts of the software below."
    for notice in "Box3D:$TOOLS/box3d/LICENSE" "Blood:$TOOLS/blood/LICENSE" "Blood, third parties:$TOOLS/blood/THIRD-PARTY-NOTICES.md" \
        "Blood, Unicode data:$TOOLS/blood/UNICODE-LICENSE.txt" "Rust standard library, copyright the Rust Project contributors:$RUST_DOC/licenses/MIT.txt" \
        "Emscripten:$EMSCRIPTEN/LICENSE" "musl C library, in the C++ version:$EMSCRIPTEN/system/lib/libc/musl/COPYRIGHT"; do
        printf '\n\n======== %s\n\n' "${notice%%:*}"
        cat "${notice#*:}"
    done
} > dist/notices.txt
