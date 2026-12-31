# One game in Blood, C++ and Rust

A small cannon game, written three times to see how the languages compare on code size,
upkeep and speed. Switch between full-stack presets or open the custom matrix to swap the
game, physics and graphics independently while you play, or open 2-to-4-way split screen to
run stacks side by side from the same controls (drag or arrows to aim, WASD to move,
right-click or Space to fire, scroll wheel to change shot, and a stress view showing local
face loads, mid-span bending and fatigue damage). The solver models Mohr-Coulomb mortar
joints with progressive fatigue, internal beam bending and shear fracture, compressive
masonry shattering with outward spalling, and structural joint transfer onto split halves.
Given the same shots and movement on the same physics, all three languages produce the same
numbers to the last bit.

## Run it

You need Node 24, Git, curl, [Emscripten](https://emscripten.org/) 5.0.7 in
`~/emsdk` (or set `EMSDK`), and Rust 1.94 with its `wasm32-unknown-unknown` target.
Blood comes ready-built for Apple silicon Macs and for Linux.

```sh
languages/tools/setup.sh           # once: fetches Blood into .tools/
languages/tools/build.sh           # or name some: build.sh blood rust
node languages/tools/serve.mjs     # prints the address for this Mac and for phones on its Wi-Fi
```

## Change it

[CONTRACT.md](CONTRACT.md) is the specification. Change it first, then every version, then
run:

```sh
node languages/tools/conformance.mjs    # plays the same games in every version and checks the rules
node languages/tools/bench.mjs          # times them; about five minutes, best on a quiet computer
node languages/tools/measure.mjs        # counts the code
```

To use your own sounds, put the files in `web/` and name them at the top of
[`web/sound.js`](web/sound.js). Sounds without a file are made by `web/synth.js`.

| Folder | What is in it |
| --- | --- |
| `blood/`, `cpp/`, `rust/` | One folder for each part written in that language, and shared maths |
| `web/` | The page, the JavaScript graphics, shaders, sound and benchmark |
| `tools/` | Setup, build, checks and timings |

The `Publish the language comparison` workflow publishes the page to GitHub Pages on
every push to `main`, or when someone starts it by hand.

## What it shows

**How the code is written matters more than the language.** Keeping colours in
many small lists makes the JavaScript graphics take twice as long. One build setting makes
the C++ version take three times the memory.

### Scorecard and verdict (2026-12-31)

After a fair optimization pass with bounds and overflow checks kept on in every build, all
three compiled stacks finish within 3% of one another on the full small manor (`4.73 ms`
C++, `4.85 ms` Rust, `4.86 ms` Blood on Apple M5). Overall fit for Bombard's full game,
scored out of 10 from measured evidence in this repository:

- **Rust 1.94 (9.2 / 10):** 9.5 performance, 8.5 developer ergonomics, 9.5 AI ergonomics.
  Fastest graphics (`32.6 µs`) and game draw (`44.9 µs`), within 2% to 5% of C++ on
  isolated physics, zero `unsafe` and the strongest compiler and lint safety net.
- **C++23 / Emscripten 5.0.7 (8.3 / 10):** 9.5 performance, 7.5 developer ergonomics,
  8.0 AI ergonomics. Fastest isolated physics, shortest code (`2,967` lines) and smallest
  compressed WebAssembly (`62 KB`), but safety depends on manual hardening flags and
  static checking missed a latent vector reallocation hazard.
- **Blood 0.0.28 (7.0 / 10):** 8.5 performance, 6.0 developer ergonomics, 6.5 AI
  ergonomics. Within 3% of C++ full-stack and 2.6x faster on graphics (`44.7 µs`) once
  hot-loop copies and per-step allocations are removed, at the cost of extra slice
  hoisting (`+188` physics lines) and larger WebAssembly (`88 KB`).

**Blood maturity caveat:** Blood is still pre-1.0 (`0.0.28`), lacks `&mut T` element
borrows, `Vec::resize`/`fill` and mature IDE tooling, and changes weekly. Treat these
scores as a dated snapshot that will be rerun in a few months as Blood evolves.

See [EVALUATION.md](EVALUATION.md) for the full scorecard justification, before-and-after
benchmark tables, iPhone 13 mini Safari notes, WebAssembly disassembly and the
step-by-step rerun methodology.

### Speed

**Speed is not a reason to choose between the three languages here.** Physics takes nearly
all the time, driven by the 6-substep solver, Mohr-Coulomb mortar checks, progressive
fatigue and beam bending evaluation. Nearly all of Blood's earlier 30% to 40% physics gap
and 2x graphics gap came from how the first Blood port was written (whole-struct write-backs,
per-step buffer allocations and bare `Vec` copy-on-write checks) rather than the compiler.

On an Apple M5 in Node 24 (`bench.mjs`, 4 rounds uncontested), C++ leads isolated physics
by a narrow margin, Rust sits within 2% to 5% of C++, and Blood sits within 8% to 9% of
C++ (3% to 6% of Rust). At 60 frames a second (16.7 ms per frame), the great manor now
fits inside one frame in all three languages on a fast laptop (`14.8` to `16.0 ms`),
though slower devices still play it in slow motion. See
[before-and-after timings](EVALUATION.md#before-and-after-timings) for every measurement,
memory figure and compressed download size.

### Code

Lines and words, without blank lines and comments. Words count names, keywords, numbers and
strings, so they do not depend on line breaks.

| Part | Blood | C++ | Rust |
| --- | ---: | ---: | ---: |
| Shared maths | 38 / 343 | 40 / 338 | 95 / 390 |
| Game | 857 / 5,571 | 841 / 5,293 | 1,045 / 5,273 |
| Physics | 1,946 / 10,975 | 1,353 / 9,065 | 1,988 / 9,897 |
| Graphics | 417 / 2,445 | 392 / 2,225 | 448 / 2,140 |
| Code to reach the other parts | 376 / 2,123 | 341 / 2,068 | 629 / 2,579 |
| **All** | **3,634 / 21,457** | **2,967 / 18,989** | **4,205 / 20,279** |

Blood has no operators for its own types, so `a + b * c` on vectors becomes
`a.plus(b.times(c))`. The physics is full of such sums, and because Blood has no mutable
element references into a list, keeping hot loops copy-free adds extra slice hoisting and
field-by-field writes.

### Mistakes

The languages differ most in what they do about a mistake. Each of these was made on
purpose in all three:

| Mistake | Blood | C++ | Rust |
| --- | --- | --- | --- |
| Add a kind of shot and forget to say what it does | Will not build; names both places | Builds, with a warning at both places | Will not build; names both places |
| Keep hold of one part while the list of parts grows | Will not build. The shortest way to write it makes a copy instead, and changes to the copy are lost | Builds without a warning, then plays a different game | Will not build |
| Let the reload counter pass below zero | Stops | Stops, because this build asks for the check | Stops, because this build asks for the check |
| Fire, and forget to ask where the new shot is | Stops | Draws the frame without the shot | Draws the frame without the shot |

Blood checks only the functions that something calls, so a mistake in unused code goes
unnoticed.

### Upkeep

C++ and Rust are stable and well documented. Blood is at version 0.0.28, changes weekly and
has little to read beyond its own guide, so an upgrade may need code changes.

### How far to trust this

- The same hands wrote all three versions, and know C++ and Rust far better than Blood.
- The physics was written in C++ first and then carried over, so it suits C++ best.
- The Node times come from one Apple M5 Mac. Pre-optimization play on an iPhone 13 mini
  in Safari matched the earlier ~30% gap; post-optimization phone timings have not been
  run yet (see [on-device browser observation](EVALUATION.md#on-device-browser-observation)).
  The page's **Compare** button times everything on the device you open it on.
- The graphics times leave out WebGL, which is the same for all. The programs that run on
  the graphics card are shared as well, because they are written in GLSL.
- JavaScript stays as a lightweight graphics baseline in `web/graphics.js`. It needs no
  WebAssembly download and serves as a reference alongside the Blood, C++ and Rust modules.
