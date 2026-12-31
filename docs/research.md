# Engine research, 30 December 2026

A dated record of what was checked before choosing how to build Bombard. Ken chose
Blood with Box3D on 31 December 2026. [The design](design.md) holds the current plan and
order of work; this page keeps the evidence.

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
repository, before anything drew a picture. For that, see
[Blood drawing in a browser](#blood-drawing-in-a-browser-31-december-2026).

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

> **Note, 31 December 2026:** Box3D does not report an overloaded joint when one part holds
> many others, so some joints in these tests may have been impossible to break. The language
> comparison checks every joint itself, in `languages/box3d/physics.c`. The timber figures above,
> and the phone test's below, have not been run again with that fix.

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

## Blood drawing in a browser, 31 December 2026

A throwaway phone test has one cannon, a stone tower and a timber bridge in plain grey.
Blood runs the rules and the WebGL 2 drawing, and Box3D runs the physics. The code is on
the local `spike/phone-test` branch, in `spikes/phone-test/`.

It holds 60 frames a second in Chromium and in WebKit, Safari's engine, on the same Mac
when quiet. **No real phone has run it yet.**

| Parts at start | Most moving at once | Average physics | Longest physics frame |
| ---: | ---: | ---: | ---: |
| 411 | 493 | 1.0 ms | 3.1 ms |
| 731 | 977 | 0.8 ms | 3 ms |
| 1,691 | 1,471 | 0.9 ms | 2 ms |

The 15 to 50 ms spikes from the earlier tests do not appear here. That points to the busy
Mac as their cause, but does not prove it.

### Where you aim matters

The same build, run without a screen, fires three shots at the tower twelve times per
plan. Each try varies the aim by up to 35 cm and the timing by up to 0.2 seconds. The
figures are the share of the tower's height total that is lost; the corner plan passes
100% because the tower also brings down part of the bridge. Shots land 1 m up for the
base, 5 m for the middle and 8 m for the top, and are spread 80 cm either side of centre.
The script is `aim-check.mjs` on the spike branch.

| Plan | Share lost, lowest to highest |
| --- | --- |
| Base, one spot, iron | 2 to 4% |
| Top, iron | 4 to 27% |
| Middle, iron | 60 to 72% |
| Base, spread out, iron | 3 to 4% in four tries, 83 to 89% in eight |
| Base, spread out, boulder | 20% in one try, 82 to 89% in eleven |
| One corner of the base, iron | 2 to 4% in four tries, 107 to 111% in eight |

Here a boulder cracks stone within 2 m, as an iron ball does. That makes it simply better,
and even three boulders at one spot fell the tower in five of twelve tries. Cutting its
radius to 1.2 m, in a temporary copy, gives each shot its own job:

| Plan, with boulders that crack 1.2 m | Share lost, lowest to highest |
| --- | --- |
| Base, one spot, boulder | 0 to 2% |
| Base, spread out, boulder | 0 to 3% |
| Middle, boulder | 6 to 40% in eight tries, 72 to 73% in four |
| Top, boulder | 28 to 40% in eleven tries, 61% in one |
| Base, two iron balls, then a boulder in the centre | 13% in one try, 87 to 91% in eleven |

Repeating the same shots at the same steps gives exactly the same result.

## Notes for linking Box3D into Blood

- Build Box3D as a static library with Emscripten, then list `box3d` and
  `compiler_rt` under `libs` in `package.blood`, with `--allow-undefined`.
- Do not also link Emscripten's C library. Blood supplies parts of it, and the
  duplicates stop the link.
- Blood does not supply `vsnprintf`, `iprintf`, `aligned_alloc`, `remainderf`,
  `emscripten_get_now`, `sem_init`, `sem_wait`, `sem_post` or `sem_destroy`. The phone
  test defines small versions in its C file.
- Give Box3D aligned memory with `b3SetAllocator`; do not rely on `malloc` for it.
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
