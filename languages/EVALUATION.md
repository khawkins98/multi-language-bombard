# Language evaluation

## All five languages on equal terms (2027-01-02)

Blood, C++ and Rust were evaluated first, then Zig and JavaScript, so the five did not
get the same scrutiny. This section measures and scores all of them together and lists
what is still uneven. It uses the sources at `4ec6b4a`, with player collisions and castle
stairs, plus the Zig optimization below. It supersedes the scores, timings, sizes and
instruction counts further down.

### Scorecard

These are judgments out of ten for Bombard. Overall is the plain average of the three
columns. Performance is relative to this field. No study measured human or agent productivity.
An arrow shows a change from the [first five-language scorecard](#five-language-scorecard).

| Language | Performance | Developer ergonomics | AI ergonomics | Overall |
| --- | ---: | ---: | ---: | ---: |
| Rust 1.94 | 9.0 | 8.5 | 9.5 → 9.0 | 9.0 → **8.8** |
| C++23 | 9.5 | 7.5 | 8.0 | **8.3** |
| Zig 0.14.1 | 9.0 | 8.0 → 7.5 | 7.5 → 7.0 | 8.2 → **7.8** |
| Blood 0.0.28 | 8.5 | 6.0 | 6.5 → 7.5 | 7.0 → **7.3** |
| JavaScript | 4.0 → 4.5 | 8.0 | 7.5 → 7.0 | **6.5** |

The order has not changed. Why each score moved or stayed:

- **Rust:** still has the strongest compiler checks and the fastest renderer. AI ergonomics
  drops because the earlier score cited clean lint results and no `unsafe`. The lints now fail without
  anything stopping them, and the module boundary does use `unsafe`.
- **C++:** still has the fastest solver. It rejects mistakes in unused code, which Zig
  and JavaScript can miss, but a stale reference builds without a warning.
- **Zig:** the optimization brought its solver within 6% of C++, but it was already rated level
  with Rust and uses the most memory on the larger manors. Developer ergonomics drops
  because Blood was marked down for being pre-1.0 and Zig was not. AI ergonomics drops because
  wrong types in unused code and stale pointers both build without a warning.
- **Blood:** 11% to 12% behind C++ in physics, with the largest download. AI ergonomics rises
  because the earlier score rested on models not knowing the language and overlooked its tools for
  agents. It comes with a short guide, a skill file, `--json` output and errors that suggest fixes.
  With `blood check`, all six [deliberate mistakes](README.md#mistakes) are rejected or stop the game,
  the best result here. It stays below Rust and C++ because 0.0.28 promises no compatibility and the first
  port needed heavy rework to run fast. Developer ergonomics still reflects the missing language features.
- **JavaScript:** Small manor takes 52.7 ms, down from 83.8 when it was first scored, but that
  is still more than four times the Wasm versions. AI ergonomics drops because even an unknown name
  goes unnoticed until the code runs.

### What has been checked for each language

| Evidence | Blood | C++ | Rust | Zig | JavaScript |
| --- | --- | --- | --- | --- | --- |
| Rule, physics, graphics and split-screen checks | 122 | 122 | 122 | 122 | 122 |
| Replays | Same bits | Same bits | Same bits | Same bits | Finish with finite numbers |
| Wrecks come to rest (11 checks) | Through matching replays | Direct | Through matching replays | Through matching replays | **Not checked** |
| Timings, downloads and code size | Yes | Yes | Yes | Yes | Yes |
| Memory | Wasm linear memory | Wasm linear memory | Wasm linear memory | Wasm linear memory | Separate heap sample |
| Compiled code inspected | Yes | Yes | Yes | Yes, from this run | Does not apply |
| Profiled, then optimized | Yes | Yes | Yes | Yes, in this run | Yes |
| All three parts timed on Apple M5 | Yes | Yes | Yes | **No** | **No** |
| Tried on a phone | Before optimization | Before optimization | Before optimization | **No** | **No** |
| [Deliberate mistakes](README.md#mistakes) | Six | Six | Six | Six, list test differs | Six, list test differs |
| Formatter and linter results recorded | Linter only | **No** | Yes | Formatter only | **No** |

All 857 conformance checks passed. No workflow runs a formatter or linter.

### Timings

Four rounds with `node languages/tools/bench.mjs`, one section at a time, on a
Ryzen 7 7840HS under WSL2 with Node 24.18.0. Blood 0.0.28 (`de7e0ab5`), Emscripten 5.0.7,
Rust 1.94.0 and Zig 0.14.1 built the modules. WebGL calls are stubbed out. Parentheses show the
spread between odd and even rounds including one clock tick. Lower is better.

| Work per step or frame | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Siege with C++ physics, ms | 7.98 (0%) | 7.96 (0%) | 7.94 (1%) | 7.94 (1%) | 8.74 (0%) |
| Rules at rest, µs | 83.7 (5%) | 87.1 (5%) | 90.8 (3%) | 90.8 (5%) | 114 (3%) |
| Drawing list, µs | 164 (2%) | 176 (1%) | 238 (0%) | 168 (0%) | 258 (1%) |
| Start Siege, ms | 7.00 (17%) | 7.22 (14%) | 3.62 (27%) | 7.22 (13%) | 10.8 (22%) |
| Small manor collapse, ms | 12.0 (1%) | 10.8 (1%) | 11.0 (1%) | 11.2 (1%) | 49.8 (4%) |
| Small manor rubble, ms | 22.7 (1%) | 20.2 (0%) | 20.8 (0%) | 21.1 (1%) | 65.5 (2%) |
| Manor collapse, ms | 29.2 (1%) | 26.3 (1%) | 27.0 (1%) | 27.4 (1%) | 136 (2%) |
| Great manor collapse, ms | 38.0 (2%) | 34.2 (1%) | 35.4 (1%) | 36.1 (0%) | 210 (0%) |
| Graphics, 1,868 things, µs (24 rounds) | 105 (7%) | 90.7 (8%) | 79.8 (13%) | 89.9 (9%) | 297 (4%) |
| Small manor, step and frame, ms | 12.5 (0%) | 11.3 (1%) | 11.4 (1%) | 11.6 (1%) | 52.7 (4%) |

The first four rows use C++ physics. The collapse and rubble rows use the C++ game.
The last row uses one language for all three parts.

C++ has the fastest solver in every collapse and in rubble. Rust takes 2% to 4% longer, Zig 4% to
6% and Blood 11% to 12%. JavaScript takes three to six times as long as C++. The Siege row cannot
separate the four Wasm games. Startup moved between about 3.6 and 7.2 ms from run to run, so
do not rank it.

Graphics uses 24 rounds because an earlier run at four gave spreads of 17% to 57%, for an
unknown reason.

### Zig optimization

A profile of Small manor, with Zig and C++ built to keep their functions apart, showed Zig's two main
solver loops already level with C++. Zig lost time clipping box faces (1.7 ms per rubble step
against 0.6) and warm starting (1.6 against 1.2).

| Change | Effect on Zig |
| --- | --- |
| Clip into the caller's outline and count corners in a local, in [shapes.zig](zig/physics/shapes.zig). Hold list addresses and contact constants in locals, in [solver.zig](zig/physics/solver.zig) | Small manor collapse 11.69 to 11.20 ms, rubble 18.50 to 17.84 |
| Reserve the draw groups once per frame, in [graphics.zig](zig/graphics.zig) | Frame time down about 10% |

These compare builds run in turn in one process, with rubble timed over steps 500 to 599. The changes add
22 lines, keep every safety check and use the same algorithm.

Tried and left out:

- Reserving contact and joint rows once per step, and holding the broad phase lists in locals, made
  no clear difference.
- Compiling separate solver loops with `comptime` saved under 1% and added 1.4 KB.
- Avoiding Zig's `0xAA` fill of undefined memory, which safe builds do for each contact, saved about
  1% at most.
- Checking every view edge without leaving the loop early made graphics slower.

### Downloads and memory

| Cost | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Game, gzip KB | 27.6 | 20.8 | 25.3 | 21.1 | 12.8 |
| Physics, gzip KB | 48.8 | 35.4 | 39.3 | 33.9 | 19.4 |
| Graphics, gzip KB | 16.4 | 10.2 | 12.4 | 10.0 | 4.3 |
| **All three, gzip KB** | **92.8** | **66.5** | **77.0** | **65.0** | **36.5** |
| Physics memory, Small manor, MiB | 8.2 | 7.8 | 8.4 | 8.4 | — |
| Physics memory, Manor, MiB | 10.5 | 10.0 | 10.3 | 13.3 | — |
| Physics memory, Great manor, MiB | 14.8 | 14.6 | 14.8 | 18.9 | — |
| All three modules, Small manor at step 500, MiB | 8.6 | 8.9 | 8.9 | 10.9 | — |

Downloads leave out the shared page, loader, weapon models, shaders and sound.

Wasm linear memory and the JavaScript heap measure different things. The separate heap
sample after the same 500 steps retained 10.90 MiB on the V8 heap and 1.00 MiB in array
buffers above the warm baseline. Earlier samples showed about 3.1 MiB in array buffers. The
cause of the difference is unknown.

### Compiled WebAssembly

Counted with [Step 5](#step-5-inspect-compiled-webassembly). Zig and every game module are
new here. The SIMD column counts `(v128|f32x4|i32x4|i8x16).` lines, with `f32x4.` in parentheses.

| Module | Size (B) | Gz (B) | WAT lines | `f32` ops | SIMD (`f32x4`) | `memory.copy` | `unreachable` traps |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `game-blood` | 77,806 | 27,436 | 46,807 | 3,881 | 606 (19) | 19 | 79 |
| `game-cpp` | 60,211 | 20,679 | 36,104 | 5,208 | 354 (35) | 11 | 92 |
| `game-rust` | 63,021 | 25,273 | 36,890 | 4,273 | 291 (43) | 4 | 150 |
| `game-zig` | 53,531 | 20,893 | 33,992 | 4,348 | 174 (84) | 9 | 94 |
| `physics-blood` | 118,988 | 48,502 | 83,698 | 8,240 | 814 (333) | 73 | 84 |
| `physics-cpp` | 80,750 | 35,136 | 61,238 | 7,014 | 976 (579) | 49 | 224 |
| `physics-rust` | 90,264 | 39,093 | 62,609 | 6,456 | 897 (454) | 27 | 315 |
| `physics-zig` | 75,782 | 33,700 | 57,375 | 7,187 | 528 (363) | 30 | 204 |
| `graphics-blood` | 45,766 | 16,257 | 31,498 | 776 | 351 (92) | 17 | 56 |
| `graphics-cpp` | 22,914 | 10,139 | 16,385 | 944 | 83 (14) | 7 | 50 |
| `graphics-rust` | 31,109 | 12,248 | 19,767 | 501 | 202 (63) | 5 | 79 |
| `graphics-zig` | 22,190 | 9,875 | 14,572 | 597 | 242 (32) | 6 | 72 |

Zig has the smallest Wasm physics and graphics, and C++ the smallest Wasm game. Zig uses more `f32x4` than Blood in physics, but
less than C++ and Rust. Trap counts cover the whole module, so they do not rank safety.

### The same questions for each language

| Question | Blood | C++ | Rust | Zig | JavaScript |
| --- | --- | --- | --- | --- | --- |
| Is the language stable? | No, 0.0.28 | Yes | Yes | No, before 1.0. 0.14.1 is pinned and 0.17.1 is out | Yes |
| What stops a stale reference? | The compiler | Nothing | The compiler | Nothing | References stay valid |
| Is unused code checked? | Yes, by `blood check`. The build checks names only | Yes | Yes | Names only | No |
| What checks bounds and overflow? | On by default | Build flags | Bounds by default, overflow by a build setting | `ReleaseSafe` | Nothing. Reads give `undefined`, numbers lose precision |
| What does the code work around? | Slices and field writes instead of element references | Indices held across calls that grow a list | `unsafe` calls at the module boundary | Indices held across calls, and method calls for vector sums | Packed buffers instead of objects in the solver |
| What did the formatter and linter say? | `blood check` passes. `blood lint` exits cleanly with some advice | Not run | Both fail since the forts were added | `zig fmt --check` passes | Not run |

Two corrections to the Rust evidence below:

- **Rust does use `unsafe`.** Sixteen `unsafe { }` calls cross the WebAssembly boundary, in
  the game's `phys.rs` and `page.rs`, the physics `lib.rs` and the graphics `gl.rs`. The rules, solver
  and renderer have none. The earlier "zero `unsafe` across all lines" was too broad.
- **Rust no longer passes its lint checks.** `cargo fmt --check` and three `clippy` lints fail in
  `game/src/levels.rs`.

### To finish evening it out

1. Check that wrecks come to rest with JavaScript physics.
2. Run all five on one phone and on the Apple M5.
3. Repeat the list mistake inside the Zig and JavaScript games.
4. Give an agent the same small change in all five languages and record attempts, errors and time.
   No AI ergonomics score here has been tested that way.
5. Fix the Rust lint failures, then decide on a formatter and linter for each language in CI.

## Sleeping joint fix (2027-01-01)

A weld or limb added after one body fell asleep could read stale motion
from the JavaScript buffer, or zeros if the buffer grew. Adding two distant
boxes then changed how the joint moved. In `c97aa0f` the solver loads the
sleeping endpoint's motion and saves the velocity changes from the joint
without advancing the sleeping body.

Both regression cases failed on the initial optimization and now pass in
all five languages. All 493 conformance checks passed. The 30 JavaScript
traces matched the original port across 24,900 steps, and the Cottage smoke
test passed with all 125 combinations.

We repeated the Small manor step and frame test with
`node languages/tools/bench.mjs 4 mixes` under the same Node and hardware
conditions as the [full optimization run](#javascript-optimization-2027-01-01).
Each column uses that language for all three parts. WebGL calls are stubbed
out. Parentheses show the spread between odd and even rounds including
one clock tick.

| Small manor | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Step and frame, ms | 12.6 (1%) | 11.4 (1%) | 11.7 (1%) | 12.2 (1%) | 49.8 (4%) |
| All three parts, gzip KB | 88.2 | 62.5 | 71.7 | 60.7 | 33.9 |
| Wasm linear memory at step 500, MiB | 8.3 | 8.9 | 8.9 | 10.9 | — |

The separate JavaScript memory sample at step 500 retained 10.89 MiB on
the V8 heap and 3.07 MiB in array buffers above the warm baseline. The
timing rerun does not isolate the effect of this correctness fix. The
per-module timings below remain the measurements from `a03634b`.

## JavaScript optimization (2027-01-01)

**Small manor took 35% less CPU time per step and frame** in JavaScript,
down from 83.8 to 54.3 ms. The largest percentage saving came after the
collapse, when the solver handles many pieces of rubble. Physics with the
C++ game rules still exceeds the 16.7 ms budget for 60 frames per second.
To keep the JavaScript game rules and reduce physics time, choose a Wasm
solver in **Custom**.

### Before and after

The [earlier run](#five-language-comparison-2027-01-01) used the JavaScript
in `0681ef8`. The rerun used `a03634b`, with the same game rules and twelve
Wasm modules. Both used Node 24.18.0 on the same Ryzen 7 7840HS under WSL2.
Parentheses show how far apart the odd and even rounds were, allowing one
clock tick. Time saved uses the displayed numbers.

| JavaScript work | Before | After | Time saved |
| --- | ---: | ---: | ---: |
| Small manor, step and frame, ms | 83.8 (3%) | 54.3 (1%) | 35% |
| Small manor collapse, ms | 80.3 (5%) | 50.4 (0%) | 37% |
| Small manor rubble, ms | 122 (1%) | 68.6 (1%) | 44% |
| Manor collapse, ms | 204 (6%) | 132 (3%) | 35% |
| Great manor collapse, ms | 275 (4%) | 186 (8%) | 32% |
| Graphics, 1,843 things, µs | 474 (7%) | 312 (2%) | 34% |

The [solver](web/solver.js) packs active contacts and body motion into
reusable `Float64Array` buffers. It reads the same data in order through six
substeps, then saves the impulses on each contact for the next step. This
keeps sleeping contacts valid when active pairs reuse the buffers. The
[renderer](web/graphics.js) reuses the four view planes, drawing groups
and glass distances, and checks visibility without a callback per object.

### All five implementations after the change

Four rounds of [the standard benchmark](#step-4-run-uncontested-benchmarks)
ran one section at a time. The first four rows use C++ physics, the four
collapse and rubble rows use C++ game rules, and graphics uses one Siege
scene. Only the last row uses each language for all three parts. WebGL calls
are stubbed out.

| Work per step or frame | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Siege with C++ physics, ms | 8.07 (1%) | 8.05 (1%) | 7.23 (11%) | 8.03 (1%) | 8.84 (0%) |
| Rules at rest, µs | 86.0 (9%) | 89.8 (4%) | 92.7 (6%) | 92.6 (2%) | 115 (5%) |
| Drawing list, µs | 162 (1%) | 176 (1%) | 237 (0%) | 171 (1%) | 271 (5%) |
| Start Siege, ms | 7.70 (12%) | 3.86 (22%) | 3.85 (108%) | 3.85 (43%) | 11.5 (40%) |
| Small manor collapse, ms | 12.3 (1%) | 11.0 (1%) | 11.3 (1%) | 11.9 (1%) | 50.4 (0%) |
| Small manor rubble, ms | 23.2 (1%) | 20.6 (1%) | 21.3 (1%) | 22.3 (1%) | 68.6 (1%) |
| Manor collapse, ms | 29.9 (1%) | 26.7 (1%) | 27.6 (0%) | 29.0 (1%) | 132 (3%) |
| Great manor collapse, ms | 38.6 (0%) | 34.9 (0%) | 35.8 (1%) | 37.6 (0%) | 186 (8%) |
| Graphics, 1,843 things, µs | 108 (9%) | 92.0 (9%) | 78.4 (14%) | 95.4 (11%) | 312 (2%) |
| Small manor, step and frame, ms | 12.7 (2%) | 11.5 (2%) | 11.8 (2%) | 12.3 (1%) | 54.3 (1%) |

The clock could not isolate physics inside a Siege step. Startup varied
too much to rank reliably. The 11% spread on Rust's Siege step also makes
its apparent lead inconclusive. A second four-round run of Great manor
alone also measured 186 ms for JavaScript, with a 9% spread. The table
keeps the first result.

### Download and memory

| Cost | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| All three parts, gzip KB | 88.2 | 62.5 | 71.7 | 60.7 | 33.8 |
| Small manor, all Wasm modules at step 500, MiB | 8.3 | 8.9 | 8.8 | 10.9 | — |

The change added 93 [source lines](README.md#code) and 1,784 compressed
bytes. The JavaScript game, physics and graphics modules compress to 10.3,
19.3 and 4.3 KB respectively. Totals use unrounded bytes. The shared page,
loader, shaders and sound are excluded.

In a separate run, V8 heap growth fell from **19.42 to 10.88 MiB**, while
array buffer growth rose from **0.71 to 3.07 MiB**. Together, these two
measurements fell from 20.13 to 13.95 MiB, a 31% reduction. Both samples
held 1,549 live parts after 500 steps and used garbage collection before
and after the measured replay. These are retained allocations above a warm
baseline. They exclude other process memory and cannot be compared directly
with Wasm linear memory.

### Checks on the optimized version

- All 483 conformance checks passed. A new check in each implementation
  wakes a sleeping pile after 64 unrelated boxes have exercised the solver.
- All 30 [JavaScript replays](README.md#change-it) matched the earlier
  implementation across 24,900 steps. The cumulative hashes of drawing lists
  and sound events matched at every step, as did all final states.
- A separate comparison fed both JavaScript renderers the same C++ scenes.
  WebGL call and buffer hashes and a projected test point agreed across
  8,300 frames. A Cottage smoke test exercised all 125 module combinations.
- Headless Chromium with software WebGL fired and replayed a shot with
  stress display enabled and ran JavaScript and Zig side by side. Physical
  phones, hardware WebGL, Safari and Firefox remain untested.

## Five-language comparison (2027-01-01)

The [optimization rerun](#javascript-optimization-2027-01-01) supersedes
the timings, memory and sizes below. The scorecard records the original
judgments before the JavaScript changes.

[Issue #3](https://github.com/khawkins98/multi-language-bombard/issues/3) proposed
Zig for checked WebAssembly and JavaScript for a browser baseline. Both now run
all three parts in the [playable comparison](README.md). The JavaScript game uses
plain ES modules like the existing renderer. No TypeScript build is involved.

**Zig is a credible fourth compiled option.** It tied Rust at 12.3 ms for a
Small manor step and frame, with the smallest Wasm download. It also used the
most linear memory. **JavaScript is useful for comparison and quick edits.**
Its 32.0 KB download was the smallest overall, but the same Small manor run
took 83.8 ms. Its strength here is the game layer. With C++ handling physics,
the JavaScript game took 8.90 ms per Siege step against C++'s 8.12 ms.

### Five-language scorecard

**Dated note, 2027-01-02:** the [new scorecard](#scorecard) supersedes these scores.

These are judgments out of ten for Bombard, with equal weight for each column.
Performance rates the implementations relative to this field. Developer and AI
ergonomics reflect the code, build feedback and [mistake tests](README.md#mistakes).
No controlled study measured human or agent productivity.

| Language | Performance | Developer ergonomics | AI ergonomics | Overall | Main tradeoff |
| --- | ---: | ---: | ---: | ---: | --- |
| Rust 1.94 | 9.0 | 8.5 | 9.5 | **9.0** | Fastest graphics here. The compiler catches invalid borrows, at the cost of the longest implementation. |
| C++23 | 9.5 | 7.5 | 8.0 | **8.3** | Fastest solver. A pointer error can still pass a hardened build. |
| Zig 0.14.1 | 9.0 | 8.0 | 7.5 | **8.2** | Short interfaces and exhaustive switches. Agents must still check pointer lifetimes and target the pinned compiler. |
| Blood 0.0.28 | 8.5 | 6.0 | 6.5 | **7.0** | Close to the other Wasm builds. Avoiding copies takes extra work in the solver. |
| JavaScript | 4.0 | 8.0 | 7.5 | **6.5** | Direct edits and stable object references. Missing fields can silently change a replay. |

The similar C++ and Zig scores leave room for preference. Pick C++ for the
lowest step time, Zig for a small standalone Wasm build without Emscripten,
or Rust for the strongest compile-time checks. On this host the four Wasm
versions all fit the 16.7 ms budget during Small manor's initial collapse.
None fit it during the rubble phase or on the larger manors.

### Conditions

This run used the sources on `khawkins98/alternate-models` based on `92c3647`.
All five ran on the same AMD Ryzen 7 7840HS, Ubuntu 24.04.5 under WSL2, Node
24.18.0. All twelve Wasm modules were built locally with Blood 0.0.28
(`de7e0ab5`), Emscripten 5.0.7, Rust 1.94.0, Zig 0.14.1 and Binaryen 129.
Use the [rerun steps](#reproducible-rerun-methodology) to reproduce the comparison.

Zig builds one compilation unit per module for `wasm32-freestanding` with
`ReleaseSafe`, SIMD and the same final `wasm-opt -O3` pass. The build exports
only the entry points in each module. Exporting the entire runtime with
`-rdynamic` increased the game alone from 45 KB to 93 KB before the final pass.
The optimized Zig physics module contains 363 `f32x4` instructions and 34
`memory.copy` instructions by the [disassembly count](#step-5-inspect-compiled-webassembly).

### Timings and downloads

Four rounds with `node languages/tools/bench.mjs`, one section at a time.
Lower is better. Each timing combines the fastest sample for each short block.
Parentheses show the spread between odd and even rounds including one clock tick. The benchmark
rotates the running order. Small differences inside the spread are inconclusive.

| Work per step or frame | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Siege with C++ physics, ms | 8.13 (1%) | 8.12 (0%) | 8.13 (2%) | 8.10 (1%) | 8.90 (1%) |
| Rules at rest, µs | 87.2 (10%) | 84.7 (7%) | 91.1 (7%) | 91.1 (8%) | 116 (7%) |
| Drawing list, µs | 162 (2%) | 177 (2%) | 238 (1%) | 172 (1%) | 272 (2%) |
| Start Siege, ms | 3.68 (122%) | 7.22 (25%) | 3.64 (145%) | 3.64 (48%) | 10.5 (20%) |
| Small manor collapse, steps 150–500, ms | 12.5 (15%) | 11.1 (3%) | 11.5 (1%) | 11.9 (1%) | 80.3 (5%) |
| Small manor rubble, steps 500–900, ms | 23.5 (8%) | 20.8 (2%) | 22.0 (1%) | 22.3 (1%) | 122 (1%) |
| Manor collapse, steps 150–500, ms | 30.0 (0%) | 27.0 (0%) | 28.1 (0%) | 29.1 (1%) | 204 (6%) |
| Great manor collapse, steps 150–300, ms | 38.6 (1%) | 35.2 (0%) | 36.0 (1%) | 37.9 (0%) | 275 (4%) |
| Graphics, 1,843 things, µs | 109 (6%) | 90.5 (11%) | 79.5 (11%) | 102 (6%) | 474 (7%) |
| Small manor, step and frame, ms | 12.8 (1%) | 11.5 (2%) | 12.3 (4%) | 12.3 (1%) | 83.8 (3%) |

The first four rows use each game with C++ physics. The clock was too coarse
to isolate the physics portion of a Siege step or to rank startup reliably.
The four manor physics rows include the C++ rules. Every renderer draws the
same Siege scene in the graphics row. WebGL calls are stubbed out. The final
row includes each language's own game, solver and renderer. These are Node
CPU timings. Browser frame rates also depend on WebGL and the device.

| Size | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Game, KB | 23.0 | 16.6 | 20.0 | 17.0 | 10.3 |
| Physics, KB | 48.8 | 35.4 | 39.3 | 33.8 | 17.6 |
| Graphics, KB | 16.4 | 10.4 | 12.4 | 9.9 | 4.1 |
| **Total download, KB** | **88.2** | **62.5** | **71.7** | **60.7** | **32.0** |
| Physics memory, Small manor, MiB | 8.2 | 7.8 | 8.4 | 8.4 | — |
| Physics memory, Manor, MiB | 10.5 | 10.0 | 10.3 | 13.3 | — |
| Physics memory, Great manor, MiB | 14.8 | 14.6 | 14.8 | 18.9 | — |
| All three modules, Small manor at step 500, MiB | 8.3 | 8.9 | 8.8 | 10.9 | — |

Downloads sum the compressed bytes before rounding (gzip level 9 per file).
They exclude the shared page, loader, shaders and sound. JavaScript uses the
unminified files served by the site. See [source counts](README.md#code) for
lines and words. Memory rows measure Wasm linear memory at the end of each run.

In a separate Node run, the JavaScript game, solver and renderer retained
**19.42 MiB on the V8 heap** and **0.71 MiB in array buffers** above the
warm baseline. The sample used Small manor at step 500 with 1,549 live parts.
It forced garbage collection after discarding the warm-up game and again
while keeping the second game alive. These changes in process memory and the
Wasm linear memory figures measure different things.

### Replay agreement

All 478 checks passed. Zig matched the other three Wasm versions on every frame
and sound hash and on the final state in ten scripts. The JavaScript game and
solver also completed all ten scripts together and separately against C++.
A separate smoke test started Cottage and fired a shot in each game and physics
pair, then drew a stress frame and checked the projection with each renderer.
That covered all 125 combinations with WebGL calls stubbed out.

Final scores on selected replays show why JavaScript gets its own results. In
particular, Manor crosses the first star threshold (0.50) with both JavaScript
modules. Changing just the game or just the solver leaves it below the threshold.

| Replay | Wasm game and solver | JS game on C++ | C++ game on JS | JS game and solver |
| --- | ---: | ---: | ---: | ---: |
| Watchtower, bomb | 0.911 | 0.919 | 0.893 | 0.913 |
| Small manor, one of each | 0.880 | 0.919 | 0.886 | 0.893 |
| Manor, grapeshot and boulders | 0.480 | 0.365 | 0.449 | 0.520 |
| Great manor, three shots | 0.087 | 0.094 | 0.096 | 0.095 |
| Cottage, movement and stress | 0.923 | 0.825 | 0.900 | 0.789 |

### Why Zig and JavaScript tied on ergonomics

Developer ergonomics considers the work of reading, changing and testing a
feature. AI ergonomics puts more weight on the feedback an agent gets when
an edit is incomplete. The [mistake tests](README.md#mistakes) illustrate
where each workflow needs a human or a targeted test.

| Rating | Zig | JavaScript |
| --- | --- | --- |
| Developer, 8.0 each | Mutable pointers let the solver update rows in place. The two interfaces take 289 lines, fewer than C++ (341) or Rust (629). Vector sums become method calls such as `a.add(b.mul(k))`, and list growth can invalidate pointers. | The shortest implementation at 2,222 lines. Edit and reload without compiling. References survive list growth, but a missing field can require tracing a replay to find the fault. |
| AI, 7.5 each | Adding a shot without handling it failed the build at both switches. ReleaseSafe caught reload underflow. An agent still needs to use the pinned Zig APIs and preserve indices across calls that can move storage, as in [world.zig](zig/physics/world.zig) around `wake`. | An agent can run an edit immediately. An empty shot definition still reported a successful shot, and a negative reload counter silently blocked firing. Tests need to check the effects of a shot as well as its return value. |

### Where JavaScript might get faster

The [solver](web/solver.js) already reuses rows and vectors, and the game
writes directly into float buffers. Physics and its interface take 1,358
lines compared with 2,123 in the earlier throwaway solver.

With the same C++ game, Small manor took 80.3 ms per step on JavaScript
physics and 11.9 ms on Zig. In a separate replay, averaging `phys_awake`
after each step and rules update from step 150 through 499 gave 1,241 active
bodies for JavaScript and 1,230 for Zig. The two solvers kept similar numbers
of bodies moving, though their contacts and final scores can differ.

In a separate Node CPU profile of the all-JavaScript Small manor run from
step 150 through 499, three functions accounted for half of 26,016 samples.
The profiler attributed 27.4% directly to `solveContact`, 12.0% to
`warmStart` and 10.4% to `constraints`. These counts exclude time attributed
to their callees. A useful next experiment is to pack frequently accessed
contact and velocity fields into contiguous arrays and repeat the same
replay. Check the score and contact counts as well as time, since a different
collapse can change how much work the solver does. The profile does not
predict how much time that change would save.

### Browser checks

Headless Chromium 159 with software WebGL ran Zig and JavaScript together on
Cottage, switched a Zig game to JavaScript physics in **Custom**, and fired and
replayed a shot in four panes. **Compare** displayed downloads for all five.
After fixing overlapping landscape controls, we checked the centre of each
visible button and selector in single and split view at nine viewport sizes,
including 320 × 568, 568 × 320 and 844 × 390. No physical phone, Safari or
Firefox measurements were taken for this run.

## Original evaluation of Blood, C++23 and Rust

**Snapshot date:** 2026-12-31
**Branch and commits:** `khawkins98/ideas-controls-physics-feel-presets-and-split-sc`, comparing pre-optimization baseline `109fabb` against post-optimization `22d2ab6` (including Blood full LTO in `9d71b20` and per-language passes in `02bbbe9`, `880f6c9` and `d2bd289`).

> [!IMPORTANT]
> **Point-in-time snapshot and Blood maturity caveat.** Blood is at pre-1.0 version **0.0.28**, changes weekly and is still missing core ergonomics features (`&mut T` element borrows into `Vec`, `Vec::resize` and `Vec::fill`, user-defined operators, and mature IDE and ecosystem tooling). Treat this evaluation as a dated benchmark of where Blood 0.0.28, C++23 and Rust 1.94 stand today, not a permanent verdict on Blood. Ken plans to rerun this comparison in a few months using the [reproducible rerun methodology](#reproducible-rerun-methodology) below as Blood matures.

This document holds the full scorecard, measured evidence, WebAssembly disassembly and rerun recipe behind the summary in [README.md](README.md). Every implementation satisfies [CONTRACT.md](CONTRACT.md) to the last bit across all three WebAssembly modules (`game`, `physics` and `graphics`), verified by `node languages/tools/conformance.mjs` (`Everything agrees.`).

## Scorecard

**Dated note, 2027-01-02:** the Rust claims about `unsafe` and lint checks below are [corrected above](#the-same-questions-for-each-language).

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
.tools/zig/zig version
git rev-parse --short HEAD
```

If either pinned compiler is missing, run `sh languages/tools/setup.sh` first.

### Step 1: Build cleanly and verify parity flags

Build the twelve WebAssembly modules and copy the JavaScript files into `dist/`.

```sh
sh languages/tools/build.sh
```

Before accepting timings, check `languages/tools/build.sh`, `languages/rust/Cargo.toml` and `languages/rust/.cargo/config.toml` to confirm the Wasm builds keep their safety and optimization settings.

- Use `ReleaseSafe` in Zig, `-O3` in C++, `opt-level = 3` in Rust and `--release --opt 3` in Blood. Keep the final `wasm-opt -O3` pass.
- Full LTO where applicable (`--lto full` in Blood, `-flto` in C++, `lto = "fat"` and `codegen-units = 1` in Rust).
- WebAssembly `simd128` enabled everywhere.
- Keep bounds checks and integer overflow traps on in every Wasm build.

### Step 2: Prove bit-exact conformance

```sh
node languages/tools/conformance.mjs
```

The command must exit `0` and print `Everything agrees.` Do not benchmark any build that fails conformance.
The four Wasm versions must match every replay hash. JavaScript runs separate
replays with C++ and with its own solver, plus the same rule and interface checks.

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

Default is 4 rounds. Check the spread percentage printed in brackets for each line: if a background task spiked jitter (for example >5% on Manor or Great manor), wait for a quiet machine and rerun. If graphics spreads exceed 10%, use `node languages/tools/bench.mjs 24 graphics`, which takes under a minute. Record all five sections (`game`, `physics`, `manors`, `graphics`, `mixes`), Wasm memory in MiB and compressed KB.
For the separate JavaScript heap and buffer sample, run
`node --expose-gc languages/tools/bench.mjs 4 heap` after the timing run.

### Step 5: Inspect compiled WebAssembly

Run Binaryen `wasm-dis` and `gzip -9` on all twelve Wasm modules to track binary footprint, SIMD vectorization, copies and trap sites:

```sh
EMSDK="${EMSDK:-$HOME/emsdk}"
for m in game-blood game-cpp game-rust game-zig physics-blood physics-cpp physics-rust physics-zig graphics-blood graphics-cpp graphics-rust graphics-zig; do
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
3. Select **Small manor** and wait for it to settle. Fire a **Boulder** at the
   default aim to enable **Replay**. Use **Replay** to repeat the shot on each
   of the five language presets and compare frame rates with **Stress** off and on.

### Step 7: Keep future reruns fair

When rerunning in a few months as Blood evolves (or when adding a new compiler release or language):

- **Check for new Blood ergonomics and codegen:** Look for `&mut T` element borrows/slices, `Vec::resize`/`fill`, user-defined operators, 32-bit `wasm32` indexing or improved `f32x4` SLP vectorization. If new language features let you remove slice-hoisting boilerplate cleanly without altering `CONTRACT.md` floating-point order, simplify the Blood implementation, re-verify `conformance.mjs`, and record both the line-count reduction and timing change.
- **Ask the same questions of every language:** Update each row of [the comparison of all five](#the-same-questions-for-each-language), and check for newer Zig, Rust, Emscripten and Node releases as well as Blood. Give any optimization pass to all five, or record which ones missed it.
- **Repeat each mistake the same way:** Make the [same edit](README.md#mistakes) in the same place in every version. Mark a result that came from a different test.
- **Run the formatters and linters:** From `languages/rust`, run `cargo fmt --check` and `cargo clippy --workspace --target wasm32-unknown-unknown -- -D warnings`. From the repository root, run `.tools/zig/zig fmt --check languages/zig`. After a build, run `blood check .` and `blood lint .` in each `languages/build/blood-*` folder. No checks have been chosen for C++ or JavaScript yet.
- **Re-check compiler defaults on every bump:** New Emscripten, Rust, Blood or Binaryen versions can change default LTO, SIMD, inlining or hardening behavior. Confirm flag parity in `build.sh` before benchmarking.
- **Always re-measure all five languages together:** Never mix new numbers for one language with old numbers from a different Node version, OS update or machine. Keep previous dated snapshots intact and add a dated superseding section when publishing a new run.

## Zig and JavaScript trials (2026-12-31)

The [2027-01-01 comparison](#five-language-comparison-2027-01-01) supersedes this
pre-port assessment. The physics experiment below used a different JS solver.

**Try Zig next for physics.** Can a standalone Wasm build with bounds and overflow
checks match C++ and Rust on Great manor while keeping interface code close to C++?

**Use JavaScript as the browser baseline.** The desktop experiment already shows where
its physics struggled. The open question is how it fares alongside Wasm on phones.

[Issue #3](https://github.com/khawkins98/multi-language-bombard/issues/3) and its
[post-optimization update](https://github.com/khawkins98/multi-language-bombard/issues/3#issuecomment-8261133612)
propose two trials. You can already select [JavaScript graphics](web/graphics.js)
in the game. Neither candidate has a complete stack to score.

| What matters for Bombard | Zig | JavaScript or TypeScript |
| --- | --- | --- |
| Performance | Unmeasured. Test all three modules with `wasm32-freestanding`, `ReleaseSafe` and SIMD. Check how much of a 16.7 ms frame physics leaves for drawing. | The JavaScript physics experiment took 51.8 ms per Great manor step. The [later graphics run](#before-and-after-timings) took 179 µs per frame without WebGL. The issue reports no separate TypeScript run. |
| Code size | Compare the interface code with the [existing totals](README.md#code), especially C++ (341 lines) and Rust (629). | The JS physics download was the smallest in its trial. There is no game module yet to measure the total. |
| Developer ergonomics | Mutable pointers could avoid copying solver rows. Try writing the vector and quaternion maths without operator overloading. | Plain JS runs directly in Node and browsers. The physics experiment reused objects and buffers to avoid allocations, but spelling out the scalar maths cost more words than any one Wasm port. |
| AI ergonomics | Check whether agents can update pointers safely as lists grow and keep up with changes to Zig's standard library. Pin the compiler for repeatable builds. | Agents can run JS edits immediately. TypeScript could catch mistakes in record shapes before play. Both need replay checks for numerical drift. |
| Correctness target | Match Blood, C++ and Rust bit for bit in game, physics and graphics. | Check the same rules, finite outputs and independent viewports. Allow different trajectories with 64-bit arithmetic. |

### Physics experiment from issue #3

The C++ game ran each solver for four rounds on an Apple M5 with Node 24.18.0.
The Wasm builds came from `9d71b20`. These results predate the optimization
pass above. Times include the C++ rules. Size and source counts cover physics and
its interface only. The JavaScript solver was a throwaway port outside this
repository.

| Metric | Blood | C++ | Rust | JavaScript |
| --- | ---: | ---: | ---: | ---: |
| Small manor collapse, ms per step | 6.21 | 4.90 | 4.93 | 9.17 |
| Small manor rubble, ms per step | 11.7 | 9.34 | 9.02 | 14.8 |
| Manor collapse, ms per step | 15.8 | 12.2 | 12.2 | 32.2 |
| Great manor collapse, ms per step | 22.6 | 16.2 | 15.3 | 51.8 |
| Download, KB at gzip level 9 | 48.5 | 34.7 | 39.3 | 23.9 |
| Source, lines / words | 2,176 / 12,256 | 1,553 / 10,362 | 2,283 / 11,089 | 2,123 / 15,454 |

JavaScript had the smallest download. Its typed arrays alone understated memory use.
At step 500 on Small manor, the experiment counted 0.76 MB in buffers and measured
a 12.56 MB increase in V8 heap usage. Wasm linear memory and V8 heap growth measure
different things.

All nine scripts settled before firing and produced finite values. Eight final scores
were close to C++. On Watchtower with a bomb, JavaScript scored 0.405 and C++ scored
0.911. A rerun should report that replay alongside speed, since diverging collapses
can leave different amounts of work for the solver.

### Graphics comparison on Linux

This separate run used Node 24.18.0 on an AMD Ryzen 7 7840HS under WSL2, with
the published Wasm modules and local `web/graphics.js` from `92c3647`. After conformance
passed, `node languages/tools/bench.mjs 4 graphics` timed the same 1,843 objects
in each renderer with WebGL calls stubbed out.

| Graphics only | Blood | C++ | Rust | JavaScript |
| --- | ---: | ---: | ---: | ---: |
| Frame, µs (spread) | 189 (3%) | 157 (11%) | 138 (16%) | 811 (1%) |
| Source, lines / words | 417 / 2,445 | 392 / 2,225 | 448 / 2,140 | 206 / 1,453 |
| Download, KB at gzip level 9 | 16 | 10 | 12 | 4.1 |

JavaScript took about five times as long as C++ to prepare a frame, but still
finished in under a millisecond. The spread makes the C++ and Rust ordering
uncertain. For JavaScript, the counts apply the [source counting rules](tools/measure.mjs)
and gzip level 9 directly to `web/graphics.js`. All columns exclude shared shaders.
