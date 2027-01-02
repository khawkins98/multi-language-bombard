# One game in five languages

Compare Blood, C++, Rust, Zig and JavaScript on code size, upkeep and speed.
Run one version or split the screen into two to four panes. All panes follow
the same controls. **Stress** shows loads on each face, bending and fatigue
as the building falls.

| Action | Mouse and keyboard | Touch |
| --- | --- | --- |
| Look around and aim | Click the scene to capture the mouse, Esc to release. You can also drag or use the arrow keys. | Drag the scene |
| Walk or fly | W, A, S, D | Drag the left stick |
| Jump | Space | Tap **Jump** |
| Start or stop flying | Double-tap Space | Double-tap **Jump** or **Up** |
| Rise or descend in flight | Hold Space or Shift | Hold **Up** or **Down** |
| Fire | F, right-click or left-click with the mouse captured | Tap **Fire** |
| Change shot | Scroll or select a shot | Tap a shot |

Select **Boulder** to swap the cannon for a timber catapult, or **Grapeshot**
for a five-barrel volley gun. Changing ammunition keeps your aim.

Choose any of the four forts. Walk straight through the gate, then turn
right inside the courtyard. Walk up the timber stairs and turn left onto
the deck. You can also walk under it or jump off the edge.

Walls, floors and roofs stop you even in flight. Fly over the battlements
or walk through a breach once the rubble clears. Release the controls to
hover. **Restart** returns you to the starting position.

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

After changing a layout, refresh the scenario previews. From the repository
root, run `python3 -m http.server 8158 --bind 127.0.0.1 --directory languages`
and open [the preview generator](http://127.0.0.1:8158/tools/previews.html) in
Chromium. Check the framing, download the sheet and replace
[`web/scenarios.webp`](web/scenarios.webp). The [camera positions](tools/previews.html)
follow level number order. Run `languages/tools/build.sh js` to copy the new sheet
into the playable site.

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
| `web/` | The page, all three JavaScript modules, weapon models, shaders, sound and benchmark |
| `tools/` | Setup, build, checks and timings |

The `Publish the language comparison` workflow publishes the page to GitHub Pages on
every push to `main`, or when someone starts it by hand.

## What it shows

On the Small manor collapse, with each language doing all three parts:

| | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Step and frame, ms | 12.5 | 11.3 | 11.4 | 11.6 | 52.7 |
| Compressed download, KB | 92.8 | 66.5 | 77.0 | 65.0 | 36.5 |
| [Overall score](EVALUATION.md#scorecard), out of 10 | 7.3 | 8.3 | 8.8 | 7.8 | 6.5 |

The four WebAssembly versions finish within 11% of each other. JavaScript has the smallest
download and takes more than four times as long.

These are Node CPU timings from 2027-01-02 on a Ryzen 7 7840HS with WebGL calls stubbed out.
The languages have not all had the same scrutiny. See
[what has been checked for each](EVALUATION.md#what-has-been-checked-for-each-language),
the [full timings, memory and downloads](EVALUATION.md#timings) and the
[reasons for each score](EVALUATION.md#scorecard).
The [original scorecard](EVALUATION.md#scorecard-1) covers Blood, C++ and Rust on Apple M5.

### Code

Lines and words, without blank lines and comments. Words count names, keywords, numbers and
strings, so they do not depend on line breaks.

| Part | Blood | C++ | Rust | Zig | JavaScript |
| --- | ---: | ---: | ---: | ---: | ---: |
| Shared maths | 38 / 343 | 40 / 338 | 95 / 390 | 92 / 547 | — |
| Game | 1,071 / 7,077 | 1,050 / 6,678 | 1,260 / 6,673 | 1,039 / 6,442 | 864 / 5,392 |
| Physics | 1,946 / 10,975 | 1,353 / 9,065 | 1,988 / 9,897 | 1,594 / 9,240 | 1,336 / 9,496 |
| Graphics | 418 / 2,453 | 393 / 2,231 | 449 / 2,148 | 366 / 2,204 | 219 / 1,537 |
| Code to reach the other parts | 383 / 2,168 | 348 / 2,125 | 640 / 2,652 | 294 / 1,945 | 114 / 735 |
| **All** | 3,856 / 23,016 | 3,184 / 20,437 | 4,432 / 21,760 | 3,385 / 20,378 | 2,533 / 17,160 |

JavaScript uses `Math` and keeps its vector helpers in physics. Its game calls the
page and physics directly. Only the physics interface gets a separate count.
The shared loader, page, sound system, weapon models and shaders are excluded for everyone.

The physics is full of vector sums, and each language writes them and avoids copies
in its own way:

- **Blood** has no operators for its own types, so `a + b * c` becomes `a.plus(b.times(c))`.
  It has no mutable references to list elements either, so copy-free loops need extra
  slices and field-by-field writes.
- **C++** has operators and references. Nothing checks that a reference outlives a growing list.
- **Rust** has operators and checked borrows. Its interface code is the longest of the five.
- **Zig** has no operators for its own types, so sums read `a.add(b.mul(c))`. Pointers update
  rows in place, unchecked when a list grows.
- **JavaScript** has no operators for objects. Its solver spells out the arithmetic over packed buffers.

### Mistakes

These changes were made deliberately in temporary copies. The last two rows ran the
same way in all five languages on 2027-01-02. For the first four, the Blood, C++ and
Rust results come from the earlier comparison.

The list test is not like for like. In the earlier comparison the C++ mistake changed the
game. Zig and JavaScript only grew a separate list and checked whether its first element
kept the same address or object reference. A later try held a part while it was being
split in the C++ and Zig games. Both built without a warning, and two replays ended the
same as before.

| Mistake | Blood | C++ | Rust | Zig | JavaScript |
| --- | --- | --- | --- | --- | --- |
| Add a kind of shot and forget to say what it does | Will not build, names both places | Builds with warnings at both places | Will not build, names both places | Will not build, names both switches | An empty shot specification reports success without adding a ball |
| Keep hold of one part while the list grows | Will not build. A copy loses changes | Builds without a warning, then plays a different game | Will not build | Builds, but the address changes | The object reference survives |
| Let the reload counter pass below zero | Stops | Stops with this build's checks | Stops with this build's checks | Stops in ReleaseSafe | Goes negative and blocks firing |
| Fire without asking where the new shot is | Stops | Draws the frame without the shot | Draws the frame without the shot | Stops on mismatched lengths | Reads a zero pose from the spare buffer on the first shot |
| Return the wrong type from a function nothing calls | Builds without a warning. `blood check` rejects it and suggests a fix | Will not build | Will not build | Builds without a warning | No types to check |
| Use an unknown name in a function nothing calls | Will not build | Will not build | Will not build | Will not build | Passes `node --check` |

When building, Blood and Zig fully check only the functions that something calls. `blood check`
covers the rest. The pinned Zig has no equivalent, so there a wrong type can go unnoticed until
the function is used.
