# Engine research, 30 December 2026

A dated record of what was checked before choosing how to build Bombard. The build
approach and the order of work below are **proposed, not agreed**.

## The three ways to build it

Every option runs in a desktop or phone browser as WebAssembly, and draws with our
own renderer rather than Three.js or Godot.

| | Blood + Box3D (proposed) | C++ + Box3D | Blood only |
| --- | --- | --- | --- |
| Game and renderer | Blood | C++ | Blood |
| Physics | Box3D, a C library | Box3D | Our own, in Blood |
| Main attraction | A new language on a real project, with physics that already works | Mature tools; the skills carry over to most engines | Learning how a physics engine works |
| Main risk | Blood changes weekly | Least novelty | Stable stacks of blocks are the hardest part, and the whole game depends on them |

Blood + Box3D is proposed because it puts the experiment in the parts that are fun
to learn and leaves the hardest part to a library built for "large piles of bodies".
If Blood becomes a blocker, the Box3D code and the shaders can carry over to C++.

## What was tested

All of this ran on an Apple M5 Mac in Node.js, using throwaway code outside this
repository. Nothing has run on a phone or drawn a picture yet.

**Blood can drive Box3D in the browser format.** Blood 0.0.28 and Box3D (commit
`804557e`, built with Emscripten 5.0.7) link into one WebAssembly file of 469 KB,
or 197 KB gzipped. In it, a stack of ten 1 m cubes settles with the top cube at
9.47 m, against about 9.5 m expected.

**A castle of loose blocks is affordable.** Four walls stand for three seconds, then
take five 1.3-tonne cannonballs at 45 m/s. This test used C and Box3D without Blood.
Each step simulates 1/60 of a second, so the budget for a whole frame is 16.7 ms.

| Blocks | Movement before the shot | Most blocks moving at once | Average step | 95th percentile step |
| ---: | ---: | ---: | ---: | ---: |
| 156 | 0.6 cm | 119 | 0.27 ms | 0.49 ms |
| 336 | 1.1 cm | 254 | 0.83 ms | 2.20 ms |
| 580 | 1.7 cm | 432 | 1.08 ms | 4.40 ms |
| 1,148 | 3.4 cm | 844 | 1.74 ms | 4.05 ms |
| 2,052 | 5.5 cm | 515 | 0.83 ms | 1.28 ms |

The largest castle was cheaper because its walls mostly held. The Mac was under
heavy load, and single steps of 15 to 50 ms appeared in most runs. The test does not
show whether those come from the load or from Box3D, so repeat it on an idle machine
and on a phone before setting a block limit.

### Timber, stone and collapse, 31 December 2026

A second throwaway test, again C and Box3D in Node.js on the same busy Mac, asks
whether a house, a tower and a bridge stand up, break and fall. All three stand still
until they are hit.

| Structure | Parts | What happens |
| --- | ---: | --- |
| Timber trestle bridge, 20 m, with an 800 kg cart | 91 | One 458 kg ball at 45 m/s breaks 49 of 66 joints and brings most of it down |
| Two-storey timber house | 114 | One ball breaks 22 of 96 joints and leaves a hole; the frame stays up. A strong blast inside scatters all of it |
| Stone tower, 10 m, solid blocks | 320 | Three 1.3-tonne balls at the base move 1% of the blocks |
| The same tower, with blocks that crack | 320 | Three of the same balls bring it from 9.7 m down to 2.3 m |

What this means for the game:

- **Timber breaks at its joints.** Box3D reports a joint when its load passes a set
  limit, and the game then removes it. Posts are two halves joined in the middle, so
  they can snap. Box3D's manual warns that chains of these joints can flex.
- **Stone has to crack.** Here, blocks within 2 m of a hard hit turn into rubble. At
  1.2 m, five shots do not topple the tower, so this radius is a main difficulty setting.
- **Real loads matter.** An overloaded bridge falls before any shot is fired, so check
  that every level stands on its own.
- **Let stone settle before showing it.** The tower sinks about 5 cm at first.

Two houses, two towers and a bridge together make 895 parts. Under five shots, that
scene averages 1.2 to 1.5 ms a step, with a 95th percentile of about 3 ms and single
steps up to 30 ms. The cause of those spikes is still unknown.

## Notes for linking Box3D into Blood

- Build Box3D as a static library with Emscripten, then list `box3d` and
  `compiler_rt` under `libs` in `package.blood`, with `--allow-undefined`.
- Do not also link Emscripten's C library. Blood supplies parts of it, and the
  duplicates stop the link.
- Eight functions are left for the page to supply: `vsnprintf`, `iprintf`,
  `aligned_alloc`, `remainderf`, `emscripten_get_now`, `sem_init`, `sem_wait` and
  `sem_post`. The test only called `aligned_alloc` and `emscripten_get_now`.
- Point `BLOOD_CC` and `BLOOD_WASM_LD` at the `clang` and `wasm-ld` in Emscripten's
  `upstream/bin` folder. A Blood WebAssembly build uses one thread.

## Blood and Box3D today

[Blood](https://github.com/anomalyco/blood) is a compiled, memory-safe language from
Anomaly, the makers of OpenCode, under the MIT licence. Its README calls it "early
pre-alpha" with "no backward compatibility before 1.0". Versions 0.0.19 to 0.0.28 all
came out between 22 and 30 December 2026. Pin one version and upgrade on purpose.

[Box3D](https://github.com/erincatto/box3d) is by Erin Catto, who wrote Box2D, and is
also MIT licensed. Version 0.1.0 came out on 30 June 2026, and its
[announcement](https://box2d.org/posts/2026/06/announcing-box3d/) calls it alpha
software. It documents a web build and handles fast objects such as cannonballs.

## Drawing: WebGL 2 first

[WebGPU is in every major browser](https://web.dev/blog/webgpu-supported-major-browsers),
but on iPhone it needs iOS 26. A castle of repeated blocks needs little more than
instancing and one shadow map, and WebGL 2 does both on older phones too. Keep memory
use low either way: an [iOS Safari report](https://bugs.webkit.org/show_bug.cgi?id=300782)
of pages reloading under memory pressure is still open.

## Similar work

- [Apogee](https://onenoted.github.io/blood-apogee/): a 3D flight game in Blood with
  WebGL 2 and touch controls. The closest technical example. Its repository has no
  licence, so read it but do not copy from it.
- [blood-tris](https://github.com/andynu/blood-tris): a small MIT-licensed Blood game
  with its rules in Blood and its drawing in TypeScript.
- [Siege Demolishers](https://store.steampowered.com/app/4762690) on Steam: a
  first-person trebuchet game with physical destruction.
- [Dark Age: Castle Breaker](https://playgama.com/game/dark-age-castle-breaker): a
  turn-based castle siege in the browser.
- [Crane Clash](https://dev.to/shootshootbang/how-to-knock-down-a-building-in-a-browser-tab-without-a-physics-engine-370):
  destruction without a physics engine. It keeps 900 resting pieces on phones and
  2,100 elsewhere.

## Agent skills

| Skill | Verdict |
| --- | --- |
| [Official Blood skill](https://github.com/anomalyco/blood/tree/v0.0.28/skills/blood) | Use, from the same tag as the pinned compiler. `SKILL.md` was read in full; its reference files were only searched for risky commands. Its install script checks a SHA-256 hash. |
| `godot-game-feel`, already installed | Useful for ideas on shake, slow motion and accessibility settings. The code is for Godot. |
| [wasm-emscripten](https://github.com/mohitmishra786/low-level-dev-skills/tree/main/skills/runtimes/wasm-emscripten) | Harmless but basic. Emscripten's own documentation is better. |
| [game-engine](https://github.com/github/awesome-copilot/tree/main/skills/game-engine) | Wrong fit: it covers JavaScript and libraries such as Phaser and Three.js. |
| `buruviqis88/agent-skills-kit` (`webgl`) | Avoid. The directory lists about 7,000 installs, but its GitHub repository is not publicly available, so it cannot be reviewed. |
| Community Blood skills | Avoid for now. Each has fewer than 10 installs, and the official one covers the same ground. |

## Proposed order of work

1. **Phone test.** Grey blocks, one cannonball and a frame timer, opened on a real
   phone. This sets the block limit and shows whether Blood's drawing calls work.
2. **The shot.** First-person aiming by mouse and touch, holding to charge, recoil and
   a cannonball that feels heavy.
3. **The look.** Light, one shadow map, dust and debris.
4. **The game.** A few levels of houses, towers and bridges, projectiles to unlock,
   sound and a quick restart.
