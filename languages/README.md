# One game in Blood, C++ and Rust

A small cannon game, written three times to see how the languages compare on code size,
upkeep and speed. Its parts can be swapped while you play: choose the language that runs the
game, and what runs the physics and the graphics. Given the same shots on the same physics,
all three languages produce the same numbers to the last bit.

## Run it

You need Node 24, Git, CMake, curl, [Emscripten](https://emscripten.org/) 5.0.7 in
`~/emsdk` (or set `EMSDK`), and Rust 1.94 with its `wasm32-unknown-unknown` target.
Blood comes ready-built for Apple silicon Macs and for Linux.

```sh
languages/tools/setup.sh           # once: fetches Blood and Box3D into .tools/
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
| `box3d/` | The physics part built on Box3D |
| `web/` | The page, the JavaScript graphics, shaders, sound and benchmark |
| `tools/` | Setup, build, checks and timings |

The `Publish the language comparison` workflow publishes the page to GitHub Pages on
every push to `main`, or when someone starts it by hand.

## What it shows

**How the code is written matters more than the language.** Keeping colours in
many small lists makes the JavaScript graphics take twice as long. One build setting makes
the C++ version take three times the memory.

### Speed

**Speed is not a reason to choose between them here.** Physics takes nearly all the time.
C++ and Rust are level at it. Blood is slower on every building, by little on the small ones
and by about 40% on the great manor. Our engines keep up with Box3D while walls are still
joined; in loose rubble Box3D takes about a quarter less time.

| Milliseconds, lower is better | Blood | C++ | Rust | For comparison |
| --- | ---: | ---: | ---: | ---: |
| Physics, small manor coming down | 1.6 | 1.5 | 1.4 | Box3D 1.5 |
| Physics, its rubble | 2.5 | 2.2 | 2.1 | Box3D 1.7 |
| Physics, manor coming down | 7.5 | 7.1 | 7.1 | Box3D 7.3 |
| Physics, great manor coming down | 12 | 8.7 | 8.3 | Box3D 13 |
| Game, listing what to draw | 0.008 | 0.011 | 0.009 | |
| Graphics, one frame | 0.039 | 0.021 | 0.016 | JavaScript 0.062 |
| All three, small manor coming down | 1.7 | 1.4 | 1.4 | |
| Memory for all three, small manor | 7.3 MB | 8.3 MB | 7.4 MB | |
| Download for all three, compressed | 83 KB | 57 KB | 65 KB | Box3D alone 216 KB |

At 60 frames a second, a frame has 16.7 ms. The great manor uses half of that or more on a
fast laptop, so on a slower device it plays in slow motion.

The times are from `bench.mjs` in Node 24 on an Apple M5, the fastest of 5 to 20 rounds while
the computer was also doing other work. Repeats mostly agree within 20%, so ignore smaller
gaps in the physics. The graphics repeat within 1%.

### Code

Lines and words, without blank lines and comments. Words count names, keywords, numbers and
strings, so they do not depend on line breaks.

| Part | Blood | C++ | Rust |
| --- | ---: | ---: | ---: |
| Shared maths | 38 / 343 | 40 / 338 | 95 / 390 |
| Game | 743 / 4,925 | 761 / 4,744 | 910 / 4,661 |
| Physics | 1,445 / 8,457 | 1,030 / 7,153 | 1,575 / 7,983 |
| Graphics | 411 / 2,455 | 373 / 2,179 | 451 / 2,197 |
| Code to reach the other parts | 322 / 1,855 | 243 / 1,586 | 529 / 2,252 |
| **All** | **2,959 / 18,035** | **2,447 / 16,000** | **3,560 / 17,483** |

Blood has no operators for its own types, so `a + b * c` on vectors becomes
`a.plus(b.times(c))`. The physics is full of such sums.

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
- Box3D is written to work on four numbers at a time, and ours on one. The C++ and Rust
  compilers turn a little of ours into the same thing; Blood's does not.
- The graphics times leave out WebGL, which is the same for all. The programs that run on
  the graphics card are shared as well, because they are written in GLSL.
- The Box3D module has a workaround. Box3D (commit `804557e`) does not report an overloaded
  joint when one post holds many boards, so `box3d/physics.c` checks every joint itself.
