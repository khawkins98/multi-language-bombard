# One game in five languages

Compare Blood, C++, Rust, Zig and JavaScript on code size, upkeep and speed.
Run one version or split the screen into two to four panes. Drag or use the arrows
to aim, use WASD to move, scroll to change shot and right-click or press Space to
fire. **Stress** shows loads on each face, bending and fatigue as the building falls.

**All Zig** runs the same game, physics and graphics as the other three WebAssembly
versions, down to the last bit. **All JS** uses the existing JavaScript renderer and
native JavaScript game and physics modules. A shot can bring down a different part
of the building because JavaScript calculates with higher precision.

For a side-by-side test, choose **All Zig**, select **2** and choose **All JS** in the
second pane. Aim and fire once for both. Use **Custom** in single view to change just
one module. **Compare** times all five languages on this device.

## Run it

You need Node 24, Git, curl, [Emscripten](https://emscripten.org/) 5.0.7 in
`~/emsdk` (or set `EMSDK`), and Rust 1.94 with its `wasm32-unknown-unknown` target.
The setup script downloads Blood 0.0.28 and Zig 0.14.1 on Apple silicon Macs and
x86-64 or Arm64 Linux. You also need tar with xz support and shasum.

```sh
languages/tools/setup.sh           # once: fetches Blood and Zig into .tools/
languages/tools/build.sh           # or name some: build.sh blood rust
node languages/tools/serve.mjs     # prints the address for this computer and, on Macs, its Wi-Fi network
```

## Change it

[CONTRACT.md](CONTRACT.md) is the specification. Change it first, then every version, then
run the checks below.

```sh
node languages/tools/conformance.mjs    # plays the same games in every version and checks the rules
node languages/tools/bench.mjs          # four rounds, best on a quiet computer
node languages/tools/measure.mjs        # counts the code
node --expose-gc languages/tools/bench.mjs 4 heap  # optional JS memory sample
```

For a shorter timing run, use `node languages/tools/bench.mjs 2 graphics` or replace
`graphics` with `game`, `physics`, `manors` or `mixes`. Run sections one at a time.
After editing JavaScript, `languages/tools/build.sh js` refreshes the page in `dist/`.
The Node checks read JavaScript directly from `web/`.

To check a JavaScript optimization, run conformance before and after the edit
on the same Node version, saving each run to a different file.

```sh
JS_TRACES=/tmp/bombard-before.jsonl node languages/tools/conformance.mjs
# Make the change, then run the same scripts.
JS_TRACES=/tmp/bombard-after.jsonl node languages/tools/conformance.mjs
cmp /tmp/bombard-before.jsonl /tmp/bombard-after.jsonl
```

Each line records the game, physics, script index, cumulative frame and sound
hashes, and final state. A difference tells you which replay to investigate.
The hashes cover the drawing list sent to the renderer. The graphics checks
exercise WebGL calls separately.

To use your own sounds, put the files in `web/` and name them at the top of
[`web/sound.js`](web/sound.js). Sounds without a file are made by `web/synth.js`.

| Folder | What is in it |
| --- | --- |
| `blood/`, `cpp/`, `rust/`, `zig/` | One folder for each part written in that language, and shared maths |
| `web/` | The page, all three JavaScript modules, shaders, sound and benchmark |
| `tools/` | Setup, build, checks and timings |

The `Publish the language comparison` workflow publishes the page to GitHub Pages on
every push to `main`, or when someone starts it by hand.

## What it shows

**JavaScript took 35% less time** after optimizing physics and graphics.
One step and frame during the Small manor collapse took 54.3 ms in JavaScript,
12.7 ms in Blood, 12.3 ms in Zig, 11.8 ms in Rust and 11.5 ms in C++.
JavaScript had the smallest compressed download at 33.8 KB. Zig had the
smallest WebAssembly download at 60.7 KB.

These are Node CPU timings on a Ryzen 7 7840HS with WebGL calls stubbed out.
See the [five-language rerun](EVALUATION.md#javascript-optimization-2027-01-01)
for timings, memory and downloads, and the
[scorecard](EVALUATION.md#five-language-scorecard) for the tradeoffs when changing each version.
The [original scorecard](EVALUATION.md#scorecard) covers Blood, C++ and Rust on Apple M5.

### Code

Lines and words, without blank lines and comments. Words count names, keywords, numbers and
strings, so they do not depend on line breaks.

| Part | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shared maths | 38 / 343 | 40 / 338 | 95 / 390 | 92 / 547 | — |
| Game | 857 / 5,571 | 841 / 5,293 | 1,045 / 5,273 | 824 / 4,958 | 658 / 4,176 |
| Physics | 1,946 / 10,975 | 1,353 / 9,065 | 1,988 / 9,897 | 1,575 / 9,209 | 1,324 / 9,440 |
| Graphics | 417 / 2,445 | 392 / 2,225 | 448 / 2,140 | 362 / 2,193 | 219 / 1,528 |
| Code to reach the other parts | 376 / 2,123 | 341 / 2,068 | 629 / 2,579 | 289 / 1,907 | 114 / 735 |
| **All** | **3,634 / 21,457** | **2,967 / 18,989** | **4,205 / 20,279** | **3,142 / 18,814** | **2,315 / 15,879** |

JavaScript uses `Math` and keeps its vector helpers in physics. Its game calls the
page and physics directly. Only the physics interface gets a separate count.
The shared loader, page, sound system and shaders are excluded for everyone.

Blood has no operators for its own types, so `a + b * c` on vectors becomes
`a.plus(b.times(c))`. The physics is full of such sums, and because Blood has no mutable
element references into a list, keeping hot loops copy-free adds extra slice hoisting and
field-by-field writes.

### Mistakes

These changes were made deliberately in temporary copies. The original three
columns come from the earlier comparison. For Zig and JavaScript, the list test
grew a list and checked whether its first element kept the same address or
object reference.

| Mistake | Blood | C++ | Rust | Zig | JavaScript |
| --- | --- | --- | --- | --- | --- |
| Add a kind of shot and forget to say what it does | Will not build, names both places | Builds with warnings at both places | Will not build, names both places | Will not build, names both switches | An empty shot specification reports success without adding a ball |
| Keep hold of one part while the list grows | Will not build. A copy loses changes | Builds without a warning, then plays a different game | Will not build | Builds, but the address changes | The object reference survives |
| Let the reload counter pass below zero | Stops | Stops with this build's checks | Stops with this build's checks | Stops in ReleaseSafe | Goes negative and blocks firing |
| Fire without asking where the new shot is | Stops | Draws the frame without the shot | Draws the frame without the shot | Stops on mismatched lengths | Reads a zero pose from the spare buffer on the first shot |

Blood checks only the functions that something calls, so a mistake in unused code goes
unnoticed.
