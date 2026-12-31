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

### Speed

**Speed is not a reason to choose between the three languages here.** Physics takes nearly
all the time, driven by the 6-substep solver, Mohr-Coulomb mortar checks, progressive
fatigue and beam bending evaluation. With all bounds, overflow and hardening checks kept on
and full LTO enabled for every build, C++ is fastest across the four building collapses,
Rust sits within 2% to 5% of C++, and Blood sits within 8% to 9% of C++ (3% to 6% of Rust).
Running all three parts together on the small manor, Blood, C++ and Rust finish within 3%
of one another.

A single fair optimization pass across all three languages closed most of Blood's earlier
30% to 40% physics gap and 2x graphics gap without changing any bit-exact result. Nearly
all of that earlier gap came from how the first Blood port was written (copying whole
structs back into lists, allocating scratch buffers every step and repeating copy-on-write
checks inside inner loops) rather than the Blood compiler itself. Packing broadphase boxes,
hoisting slice views and removing unnecessary copies sped up all three languages and
brought Blood within single-digit percent of C++ and Rust.

| Milliseconds, lower is better | Blood | C++ | Rust | For comparison |
| --- | ---: | ---: | ---: | ---: |
| Physics, small manor coming down | 4.8 | 4.3 | 4.5 | |
| Physics, its rubble | 8.7 | 8.0 | 8.2 | |
| Physics, manor coming down | 12.3 | 11.3 | 11.8 | |
| Physics, great manor coming down | 16.0 | 14.8 | 15.5 | |
| Game, listing what to draw | 0.049 | 0.065 | 0.045 | |
| Graphics, one frame | 0.045 | 0.044 | 0.033 | JavaScript 0.179 |
| All three, small manor coming down | 4.9 | 4.7 | 4.9 | |
| Memory for all three, small manor | 8.3 MB | 8.9 MB | 8.8 MB | |
| Download for all three, compressed | 88 KB | 62 KB | 71 KB | |

At 60 frames a second, a frame has 16.7 ms. The great manor fits inside one frame in all
three languages on a fast laptop (14.8 ms to 16.0 ms), leaving little headroom, so on a
slower device it still plays in slow motion.

The times are from `bench.mjs` in Node 24 on an Apple M5 over 4 rounds. Repeats agreed
within 6% on small-manor physics, 1% on the larger manors, 2% on the combined small-manor
run and 5% on graphics (15% on Rust graphics at 33 µs).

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
- The times come from one Apple M5 Mac. No phone has been timed; the page has a button that
  times everything on the device you open it on.
- The graphics times leave out WebGL, which is the same for all. The programs that run on
  the graphics card are shared as well, because they are written in GLSL.
- JavaScript stays as a lightweight graphics baseline in `web/graphics.js`. It needs no
  WebAssembly download and serves as a reference alongside the Blood, C++ and Rust modules.
