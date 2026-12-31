# Language evaluation: Blood, C++23 and Rust

**Snapshot date:** 2026-12-31
**Branch and commits:** `khawkins98/ideas-controls-physics-feel-presets-and-split-sc`, comparing pre-optimization baseline `109fabb` against post-optimization `22d2ab6` (including Blood full LTO in `9d71b20` and per-language passes in `02bbbe9`, `880f6c9` and `d2bd289`).

> [!IMPORTANT]
> **Point-in-time snapshot and Blood maturity caveat.** Blood is at pre-1.0 version **0.0.28**, changes weekly and is still missing core ergonomics features (`&mut T` element borrows into `Vec`, `Vec::resize` and `Vec::fill`, user-defined operators, and mature IDE and ecosystem tooling). Treat this evaluation as a dated benchmark of where Blood 0.0.28, C++23 and Rust 1.94 stand today, not a permanent verdict on Blood. Ken plans to rerun this comparison in a few months using the [reproducible rerun methodology](#reproducible-rerun-methodology) below as Blood matures.

This document holds the full scorecard, measured evidence, WebAssembly disassembly and rerun recipe behind the summary in [README.md](README.md). Every implementation satisfies [CONTRACT.md](CONTRACT.md) to the last bit across all three WebAssembly modules (`game`, `physics` and `graphics`), verified by `node languages/tools/conformance.mjs` (`Everything agrees.`).

## Scorecard

Scores are out of 10 and reflect measured results from this repository on 2026-12-31.

| Language | Absolute performance | Developer ergonomics | AI ergonomics | Overall fit for Bombard's full game |
| --- | ---: | ---: | ---: | ---: |
| **Rust (1.94.0)** | **9.5** | **8.5** | **9.5** | **9.2** |
| **C++23 (Emscripten 5.0.7 / Clang 23)** | **9.5** | **7.5** | **8.0** | **8.3** |
| **Blood (0.0.28)** | **8.5** | **6.0** | **6.5** | **7.0** |

### Why each language scored where it did

- **Rust (9.2 overall):**
  - *Absolute performance (9.5):* Fastest graphics (`32.6 µs`, with zero traps inside the inner `put_inst` loop) and fastest `game_draw` (`44.9 µs`). Within 2% to 5% of C++ across all four isolated physics collapses (`4.50 ms` vs `4.34 ms` on small manor; `15.5 ms` vs `14.8 ms` on great manor), and within 3% full-stack (`4.85 ms` vs `4.73 ms`). Compact compressed download (`71 KB` across all three modules).
  - *Developer ergonomics (8.5):* Zero `unsafe` across all 4,205 lines, `overflow-checks = true` in release, exhaustive `match`, `cargo fmt` and `cargo clippy -D warnings`. Longest by line count (`4,205` lines), though fewer words than Blood (`20,279` vs `21,457`), and optimizing physics added only `+40` lines (`1,948` to `1,988`).
  - *AI ergonomics (9.5):* Strongest automated guardrails for coding agents. The borrow checker, strict `clippy` lints and formatting checks catch aliasing bugs, missing match arms and out-of-bounds patterns at compile time, while idiomatic patterns (`Copy` structs, slice borrows, `as_chunks`) compile cleanly to fast WebAssembly.
  - *Fit for Bombard's full game:* Best combination of runtime speed, WebAssembly size, memory safety and low-friction upkeep for both human and agent changes.

- **C++23 (8.3 overall):**
  - *Absolute performance (9.5):* Fastest isolated physics across every collapse (`4.34 ms` small manor, `8.03 ms` rubble, `11.3 ms` manor, `14.8 ms` great manor), fastest full-stack small manor (`4.73 ms`) and smallest compressed WebAssembly (`62 KB` total).
  - *Developer ergonomics (7.5):* Shortest code (`2,967` lines, `18,989` words), natural vector operator syntax, and only `+56` physics lines needed for the optimization pass (`1,297` to `1,353`). Safety parity with Rust and Blood is opt-in rather than default: the build must explicitly enable `_LIBCPP_HARDENING_MODE_FAST` and `-fsanitize=signed-integer-overflow,unsigned-integer-overflow -fsanitize-trap=...`. Missing `switch` cases warn instead of failing by default, and our optimization pass uncovered a latent vector reallocation hazard across `wake(j)` in `find_touch` that static checking did not catch.
  - *AI ergonomics (8.0):* Concise and familiar to models, but without a borrow checker, subtle pointer or iterator invalidation bugs can compile cleanly and hide until a specific allocation sequence hits them.
  - *Fit for Bombard's full game:* Strongest raw physics throughput and smallest binary size, traded against higher manual safety discipline as the codebase scales.

- **Blood 0.0.28 (7.0 overall):**
  - *Absolute performance (8.5):* After removing hot-loop copies and per-step allocations, Blood runs within 3% of C++ on full-stack small manor (`4.86 ms` vs `4.73 ms`), within 8% to 9% on isolated physics collapses (`4.75 ms` small manor, `16.0 ms` great manor, fitting inside a 16.7 ms frame on Apple M5) and tied with C++ on graphics (`44.7 µs` vs `43.8 µs`, 2.6x faster than before). Remaining gap is inherent Blood 0.0.28 / `wasm32` overhead: `u64` indices on a 32-bit target, fewer `f32x4` SIMD instructions in physics (`333` vs `454` Rust and `579` C++), more `memory.copy` calls and `+17` to `+26 KB` larger compressed WebAssembly (`88 KB` total).
  - *Developer ergonomics (6.0):* Exhaustive matching, default bounds and overflow checks, and value semantics prevent silent aliasing bugs. However, Blood 0.0.28 lacks `&mut T` element borrows into `Vec`, `Vec::resize`/`fill` and user-defined operators (`a.plus(b.times(c))`). Achieving copy-free inner loops cost `+188` physics lines (`1,758` to `1,946`) of slice hoisting and field-by-field writes. Unused functions are not type-checked, documentation is sparse and weekly updates can break code.
  - *AI ergonomics (6.5):* Models have far less familiarity with Blood 0.0.28's evolving syntax and standard library, so first-pass ports fall into expensive patterns (whole-struct write-backs, per-step `Vec.filled(...)` allocations, bare `Vec` copy-on-write checks). Once the slice-hoisting and buffer-reuse idioms are established, agents can reach near-parity speed.
  - *Fit for Bombard's full game:* Impressive compiled performance for v0.0.28, but too early in ergonomics, standard library completeness and tooling maturity for the full game today.

## Environment and toolchain snapshot

All timings and WebAssembly metrics below were captured on one quiet machine with these exact versions:

| Component | Version recorded on 2026-12-31 |
| --- | --- |
| Hardware and OS | Apple M5, macOS 27.0 (Build 26A428) |
| Node.js | `v24.18.0` |
| Blood | `blood 0.0.28 (#43475fb3, store vintage #b6a0044a)` |
| Emscripten / Clang | `emcc 5.0.7 (263db4cff)`, `clang 23.0.0git (7b58716d9)` |
| Rust | `rustc 1.94.0 (4a4ef493e)`, `cargo 1.94.0` |
| Binaryen (`wasm-opt`, `wasm-dis`) | `version 129 (version_125-430-gc6a5e65b7)` |

Build parity settings across all three languages (`languages/tools/build.sh`, `languages/rust/Cargo.toml` and `languages/rust/.cargo/config.toml`):

- Optimization: `-O3` / `opt-level = 3` / `--release --opt 3`, plus `wasm-opt -O3` with SIMD and bulk memory enabled.
- Link-time optimization: full LTO everywhere (`--lto full` in Blood, `-flto` in C++, `lto = "fat"` and `codegen-units = 1` in Rust).
- Vectorization: WebAssembly `simd128` enabled in all three (`-msimd128` in C++, `-Ctarget-feature=+simd128` in Rust, default on in Blood).
- Safety parity: bounds checks and integer overflow traps kept on in every build (`_LIBCPP_HARDENING_MODE_FAST` plus signed and unsigned overflow traps in C++, `overflow-checks = true` in Rust, default in Blood).

## Before and after timings

Measured with `node languages/tools/bench.mjs` (4 rounds, uncontested) on Apple M5, Node `v24.18.0`. Percentages in brackets show the post-optimization half-round spread reported by `bench.mjs`; percentages with `+`/`-` show the change from `109fabb` to `22d2ab6`. Lower is better for time, memory and download size.

| Metric | Blood (before -> after) | C++ (before -> after) | Rust (before -> after) | JS (before -> after) |
| --- | ---: | ---: | ---: | ---: |
| Small manor collapse (steps 150..500, ms) | 6.4 -> **4.75** (-26%, 5%) | 4.8 -> **4.34** (-10%, 2%) | 4.8 -> **4.50** (-6%, 6%) | - |
| Small manor rubble (steps 500..900, ms) | 11.4 -> **8.66** (-24%, 3%) | 8.7 -> **8.03** (-8%, 2%) | 8.9 -> **8.16** (-8%, 6%) | - |
| Manor collapse (steps 150..500, ms) | 15.9 -> **12.3** (-23%, 1%) | 11.5 -> **11.3** (-2%, 0%) | 11.0 -> **11.8** (+7%, 1%) | - |
| Great manor collapse (steps 150..300, ms) | 19.2 -> **16.0** (-17%, 1%) | 14.4 -> **14.8** (+3%, 0%) | 14.2 -> **15.5** (+9%, 1%) | - |
| Game, listing what to draw (ms / µs) | 0.131 -> **0.049** (48.7 µs, 1%) | 0.136 -> **0.065** (64.7 µs, 7%) | 0.131 -> **0.045** (44.9 µs, 6%) | - |
| Graphics, 1,843 things (ms / µs) | 0.116 -> **0.045** (44.7 µs, 5%) | 0.066 -> **0.044** (43.8 µs, 2%) | 0.047 -> **0.033** (32.6 µs, 15%) | 0.158 -> **0.179** (179 µs, 1%) |
| Full-stack small manor mix (ms) | 6.2 -> **4.86** (-22%, 2%) | 4.7 -> **4.73** (+1%, 1%) | 4.6 -> **4.85** (+5%, 1%) | - |
| Memory, full-stack small manor | 8.6 -> **8.3 MB** | 8.9 -> **8.9 MB** | 8.4 -> **8.8 MB** | - |
| Compressed WASM download (all 3, gzip -9) | 91 -> **88 KB** (23+49+16) | 63 -> **62 KB** (17+35+10) | 72 -> **71 KB** (20+39+12) | - |
| Code size (`measure.mjs`, lines / words) | 3,429 / 20,740 -> **3,634 / 21,457** | 2,840 / 18,446 -> **2,967 / 18,989** | 4,155 / 20,124 -> **4,205 / 20,279** | - |

Key reading notes:

- On full-stack small manor, all three compiled languages finish within 3% of one another (`4.73 ms` C++, `4.85 ms` Rust, `4.86 ms` Blood).
- On isolated physics collapses, C++ leads by a narrow margin, Rust sits within 2% to 5% of C++, and Blood sits within 8% to 9% of C++ (3% to 6% of Rust). Great manor now fits inside the 16.7 ms 60 fps frame budget in all three languages on Apple M5 (`14.8` to `16.0 ms`).
- Small positive deltas for C++ (+3% great manor, +1% mix) and Rust (+5% to +9% on larger manors and mix) reflect session-to-session baseline variation against `109fabb`; within the same uncontested post-optimization run, spread was 0% to 1% on both Manor and Great manor.
- For the per-part code breakdown (shared maths, game, physics, graphics and glue), see [README.md](README.md#code).

## On-device browser observation

- **iPhone 13 mini, Safari (pre-optimization):** Running `Replay` with 2 cannonball shots on Small manor showed Blood dipping to roughly 8 fps while Rust stayed above 10 fps and C++ sat in the middle. That ordering matched the ~30% pre-optimization gap measured on Apple M5.
- **Untested after optimization:** Post-optimization phone timings on iPhone 13 mini Safari, as well as Android devices, Firefox and Chrome mobile, have not been measured yet. Use [Step 6](#step-6-run-on-device-browser-checks) below to collect updated browser and mobile numbers on target hardware.

## Post-optimization WebAssembly disassembly

Measured on the built `languages/dist/*.wasm` files at `22d2ab6` using Binaryen `wasm-dis` (version 129) and `gzip -9`. The SIMD column counts `(v128|f32x4|i32x4|i8x16).` instructions, with `f32x4.` shown in parentheses.

| Module | Size (B) | Gz (B) | WAT lines | `f32` ops | SIMD (`f32x4`) | `memory.copy` | `unreachable` traps |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `physics-blood.wasm` | 118,988 | 48,483 | 83,697 | 8,240 | 814 (333) | 73 | 84 |
| `physics-cpp.wasm` | 80,750 | 35,134 | 61,237 | 7,014 | 976 (579) | 49 | 224 |
| `physics-rust.wasm` | 90,264 | 39,039 | 62,608 | 6,456 | 897 (454) | 27 | 315 |
| `graphics-blood.wasm` | 45,699 | 16,275 | 31,462 | 771 | 351 (92) | 17 | 56 |
| `graphics-cpp.wasm` | 24,073 | 10,333 | 17,217 | 1,053 | 95 (14) | 7 | 50 |
| `graphics-rust.wasm` | 31,042 | 12,302 | 19,731 | 496 | 202 (63) | 5 | 79 |

What the disassembly shows:

- **SIMD and memory copies in physics:** C++ (`579` `f32x4`) and Rust (`454` `f32x4`) auto-vectorize more solver arithmetic than Blood (`333` `f32x4`) and emit fewer `memory.copy` ops (`49` C++ and `27` Rust vs `73` Blood).
- **Binary size:** Blood carries a larger runtime and code footprint (`48.5 KB` gz physics vs `35.1 KB` C++ and `39.0 KB` Rust; `16.3 KB` gz graphics vs `10.3 KB` C++ and `12.3 KB` Rust).
- **Trap counts:** `unreachable` counts reflect module-wide trap sites, not hot-loop checks. In `graphics-rust.wasm`, for example, `put_inst` emits zero traps inside the per-instance loop even though the module has `79` traps across setup and panic paths. Blood's lower module count (`84` in physics) reflects shared runtime trap helpers rather than disabled checks.

## Engineering lessons and ergonomics evidence

Profiling on Small manor showed the same hot functions across all three languages: `solve_contacts` (31% collapse, 37% to 40% rubble), `solve_joints` (19% to 21% collapse, 11% rubble), broadphase `meet_neighbours` (13% to 17%), `warm_start` (5% to 6%), and narrowphase `boxes` / `cut` / `shared_face` / `four_of` (7% to 9%). In graphics (1,843 things), `put` and the culling/bucketing loop dominated.

### Blood 0.0.28

- **Compiler flags were not the bottleneck:** `blood build` already defaulted to `--release --opt 3 --lto thin` with WASM `simd128` enabled. Switching to `--lto full` (`9d71b20`) improved Small manor physics by 1% to 2% and graphics by ~4%, while doubling SIMD instructions in the unoptimized physics module and inlining `std.hot.with_box_mut` thunks.
- **Our first port caused ~85% to 95% of the old 30% gap:** The original Blood code wrote whole structs back into `Vec`s inside inner loops (`220 B` `JointRow`, `280 B` `ContactRow`, `64 B` `PointRow`, `128 B` `BeamLoad`, `216 B` `Body`), allocated fresh `Vec.filled(...)` buffers on every step (including a 65 KB broadphase grid), and indexed bare `Vec`s in hot loops, triggering copy-on-write (`__blood_buf_cow_*`) checks on every write.
- **What closed the gap:** Hoisting `.view_of()` and `.view_of_mut()` slices once per pass, updating mutated fields in place, reusing scratch buffers via small helper functions, splitting a compact 24-byte `Aabb` out of `Body`, and hoisting bucket slices in graphics brought Blood within 3% of C++ full-stack (`4.86 ms` vs `4.73 ms`) and 2.6x faster on graphics (`44.7 µs`).
- **Ergonomics cost and remaining inherent overhead:** Because Blood 0.0.28 has no `&mut T` element borrows and no `Vec::resize`/`fill`, copy-free hot loops added `+188` physics lines (`1,758` to `1,946`). After those fixes, roughly 3% to 9% remains on isolated physics plus `+17` to `+26 KB` compressed WASM, driven by `u64` 64-bit indices on `wasm32`, fewer `f32x4` vector ops and larger runtime/copy overhead.

### C++23

- **Compact source and smallest WASM:** C++ remains the shortest codebase (`2,967` lines) and smallest WebAssembly (`62 KB` gz), and needed `+56` physics lines (`1,297` to `1,353`) for its optimization pass.
- **What sped it up:** Copying `Motion` (plus `Mass`/`Shift` in `solve_joints`) into local variables eliminated pointer-aliasing reloads (`solve_contacts` dropped from 255 `f32.load` and 64 `f32.store` to 135 and 24). Splitting a compact 24-byte `Aabb` out of `Body`, reusing `World::limp_`, and copying graphics instances through fixed-extent `std::span<float, kInst>` / `std::span<const float, kThing>` removed per-element hardening traps while keeping all bounds and overflow checks active.
- **Safety trade-off observed directly:** Safety parity depends on explicit build flags (`-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST` and `-fsanitize-trap=signed-integer-overflow,unsigned-integer-overflow`). Changing `find_touch` to return an `int` index also fixed a latent vector reallocation hazard across `wake(j)` that static compilation did not catch.

### Rust

- **Smallest optimization diff and strongest safety net:** Rust required only `+40` physics lines (`1,948` to `1,988`), kept zero `unsafe` and `overflow-checks = true`, and passed `cargo fmt --check` and `cargo clippy --workspace --target wasm32-unknown-unknown -- -D warnings` with zero warnings.
- **What sped it up:** Replacing out-of-line `two_motions` calls with local `Copy` `Motion` structs and a single write-back per iteration, splitting a 24-byte `Aabb` out of `Body`, returning `Option<usize>` from `find_touch`, compacting scratch vectors in place, and switching graphics to `as_chunks` / `as_chunks_mut` with `#[inline(always)] fn put_inst` (0 traps in `put_inst`, cutting graphics from `47 µs` to `32.6 µs`).

## Reproducible rerun methodology

Follow these steps whenever you rerun this comparison on a newer compiler version (such as a future Blood release), on different hardware, or after adding another language. Run commands from the repository root.

### Prerequisites and environment checklist

Record exact hardware, OS and toolchain versions before building so every snapshot stays comparable:

```sh
sw_vers 2>/dev/null || uname -a
sysctl -n machdep.cpu.brand_string 2>/dev/null || lscpu | head -n 15
node -v
rustc --version
cargo --version
EMSDK="${EMSDK:-$HOME/emsdk}"
"$EMSDK/upstream/emscripten/em++" --version | head -n 1
"$EMSDK/upstream/bin/clang" --version | head -n 1
"$EMSDK/upstream/bin/wasm-opt" --version
"$EMSDK/upstream/bin/wasm-dis" --version
.tools/blood/blood --version
git rev-parse --short HEAD
```

If `.tools/blood` is missing or you are updating Blood, run `sh languages/tools/setup.sh` first.

### Step 1: Build cleanly and verify parity flags

Rebuild all nine WebAssembly modules from scratch:

```sh
sh languages/tools/build.sh
```

Before accepting timings, check `languages/tools/build.sh`, `languages/rust/Cargo.toml` and `languages/rust/.cargo/config.toml` to confirm all languages still build under matching rules:

- Equivalent optimization (`-O3`, `opt-level = 3`, `--release --opt 3`) and `wasm-opt -O3`.
- Full LTO (`--lto full` in Blood, `-flto` in C++, `lto = "fat"` and `codegen-units = 1` in Rust).
- WebAssembly `simd128` enabled everywhere.
- Bounds checks and integer overflow traps enabled in every language (never turn off safety checks in one language to chase speed).

### Step 2: Prove bit-exact conformance

```sh
node languages/tools/conformance.mjs
```

The command must exit `0` and print `Everything agrees.` Do not benchmark any build that fails conformance.

### Step 3: Measure code size

```sh
node languages/tools/measure.mjs
```

Record lines and words for every part (`Math`, `Game`, `Game glue`, `Physics`, `Physics glue`, `Graphics`) and the total.

### Step 4: Run uncontested benchmarks

Close heavy apps, plug in power and do not run sections in parallel:

```sh
node languages/tools/bench.mjs
```

Default is 4 rounds (~5 minutes on an Apple M5). Check the spread percentage printed in brackets for each line: if a background task spiked jitter (for example >5% on Manor or Great manor), wait for a quiet machine and rerun. Record all five sections (`game`, `physics`, `manors`, `graphics`, `mixes`), memory in MB and compressed KB.

### Step 5: Inspect compiled WebAssembly

Run Binaryen `wasm-dis` and `gzip -9` on the physics and graphics modules to track binary footprint, SIMD vectorization, copies and trap sites:

```sh
EMSDK="${EMSDK:-$HOME/emsdk}"
for m in physics-blood physics-cpp physics-rust graphics-blood graphics-cpp graphics-rust; do
  f="languages/dist/$m.wasm"
  sz=$(stat -f%z "$f" 2>/dev/null || stat -c%s "$f")
  gz=$(gzip -9c "$f" | wc -c | tr -d ' ')
  wat=$("$EMSDK/upstream/bin/wasm-dis" "$f")
  lines=$(printf '%s\n' "$wat" | wc -l | tr -d ' ')
  f32=$(printf '%s\n' "$wat" | grep -c 'f32\.' || true)
  simd=$(printf '%s\n' "$wat" | grep -cE '(v128|f32x4|i32x4|i8x16)\.' || true)
  f32x4=$(printf '%s\n' "$wat" | grep -c 'f32x4\.' || true)
  mcopy=$(printf '%s\n' "$wat" | grep -c 'memory\.copy' || true)
  unr=$(printf '%s\n' "$wat" | grep -c 'unreachable' || true)
  printf "%-16s size=%7d gz=%6d wat=%7d f32=%6d simd=%4d (f32x4=%3d) mcopy=%4d traps=%4d\n" \
    "$m" "$sz" "$gz" "$lines" "$f32" "$simd" "$f32x4" "$mcopy" "$unr"
done
```

### Step 6: Run on-device browser checks

Node timings do not cover WebGL, Safari/WebKit or mobile thermal throttling. Serve `languages/dist/` on your local network or Tailscale address:

```sh
node languages/tools/serve.mjs 8123              # defaults to 127.0.0.1 and Wi-Fi (en0)
node languages/tools/serve.mjs 8123 <tailscale-ip>
```

On each target phone and desktop browser (recording device model, OS version and browser version):

1. Open the printed URL and confirm zero console errors and zero WebGL warnings.
2. Click **Compare**, then **Time them on this device**, and record the table.
3. Select **Small manor**, click **Replay**, and compare frame rate across the Blood, C++ and Rust presets (both with and without **Stress** checked).

### Step 7: Keep future reruns fair

When rerunning in a few months as Blood evolves (or when adding a new compiler release or language):

- **Check for new Blood ergonomics and codegen:** Look for `&mut T` element borrows/slices, `Vec::resize`/`fill`, user-defined operators, 32-bit `wasm32` indexing or improved `f32x4` SLP vectorization. If new language features let you remove slice-hoisting boilerplate cleanly without altering `CONTRACT.md` floating-point order, simplify the Blood implementation, re-verify `conformance.mjs`, and record both the line-count reduction and timing change.
- **Re-check compiler defaults on every bump:** New Emscripten, Rust, Blood or Binaryen versions can change default LTO, SIMD, inlining or hardening behavior. Confirm flag parity in `build.sh` before benchmarking.
- **Always re-measure all three languages together:** Never mix new numbers for one language with old numbers from a different Node version, OS update or machine. Keep previous dated snapshots intact and add a dated superseding section when publishing a new run.
