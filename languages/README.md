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
