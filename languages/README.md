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
node languages/tools/bench.mjs          # times them; about two minutes, best on a quiet computer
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

The `Publish the language comparison` workflow puts the page on GitHub Pages. It runs only
when someone starts it, and it has not been used yet.

## What we measured

Numbers below are from `node tools/measure.mjs` and `node tools/bench.mjs 3` on Node v24.18.0
(Apple M5, thread CPU time; brackets show odd/even round spread plus one clock step).

### Code size (lines / words, excluding blanks and comments)

| Part | Blood | C++ | Rust |
| --- | ---: | ---: | ---: |
| Math (shared) | 38 / 343 | 40 / 338 | 95 / 390 |
| Game | 743 / 4,925 | 761 / 4,744 | 910 / 4,661 |
| Game glue | 116 / 714 | 121 / 677 | 283 / 1,214 |
| Physics | 1,445 / 8,461 | 1,028 / 7,156 | 1,575 / 7,989 |
| Physics glue | 206 / 1,141 | 122 / 909 | 246 / 1,038 |
| Graphics (with GL) | 411 / 2,455 | 373 / 2,179 | 530 / 2,579 |
| Total | 2,959 / 18,039 | 2,445 / 16,003 | 3,639 / 17,871 |

### Speed and downloads

- **Game on Box3D (Siege):** whole step takes `0.902 ms (7%)` in Blood, `0.830 ms (17%)` in C++ and
  `0.992 ms (8%)` in Rust, nearly all of it shared physics (`0.774 to 0.925 ms`). Drawing list: Blood
  `14.3 µs (4%)`, Rust `20.6 µs (1%)`, C++ `21.4 µs (16%)`. Compressed download: `24 KB`, `16 KB`, `18 KB`.
- **Physics alone (Small manor, 200 steps):** our scalar engines are `1.20 ms (5%)` in Rust (`34 KB` gz),
  `1.27 ms (5%)` in C++ (`30 KB` gz) and `1.58 ms (0%)` in Blood (`40 KB` gz), compared with
  Box3D's SIMD engine at `1.40 ms (4%)` (`216 KB` gz).
- **Graphics alone (Siege mid-collapse, stub GL):** `33.3 µs (12%)` in Rust (`12 KB` gz),
  `41.8 µs (8%)` in C++ (`11 KB` gz) and `77.1 µs (17%)` in Blood (`19 KB` gz), against JavaScript
  at `318 µs (26%)`.
- **Full stack (Small manor, 50 steps):** Rust `2.11 ms/step (15%)` (`6.9 MB`, `64 KB` gz), C++
  `2.31 ms/step (10%)` (`24.0 MB`, `56 KB` gz) and Blood `2.96 ms/step (1%)` (`6.7 MB`, `83 KB` gz).
