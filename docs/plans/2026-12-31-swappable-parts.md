# Swappable physics and graphics, and a bigger target

Ken approved this on 31 December 2026. It extends the comparison in `languages/`, not the
game in [the design](../design.md). `languages/CONTRACT.md` is the specification once a
stage is built; this page holds the decisions and the order of work.

## Why

94% of the siege's game time is Box3D, which all three versions share, so today's timings
say little about the languages. Ken wants each part to be swappable, "so you can just see if
what we think to be true is actually true", and a bigger, livelier thing to knock down.

## Decisions

- **Three parts, each its own WebAssembly file, in any mix.** Game: Blood, C++, Rust.
  Physics: Box3D, Blood, C++, Rust. Graphics: JavaScript (today's), Blood, C++, Rust.
  The page copies records between their memories, so every mix pays the same toll.
- **One method, written three times.** The three physics engines must agree to the last
  bit, and so must the three games and the three graphics modules. Box3D gives different
  collapses from ours; that is expected.
- **Our physics follows Box3D's own method:** four substeps, soft contacts, warm starting,
  one relax pass, friction at the middle of each contact, islands that sleep. Plain scalar
  code; Box3D uses SIMD, and the page says so.
- **GLSL is shared.** It is its own language, whoever sends it.
- **Trigonometry is written in each language** from one formula in the contract.
- **Slots are never reused.** Room for 12,000 parts and 24,000 joints.
- Left out: a software renderer, SIMD and threads in our own engines.

## What is new in the game

| Thing | Behaviour |
| --- | --- |
| Manor, in three sizes | About 1,200, 2,800 and 5,200 parts: brick walls with mortar joints, timber floors and posts, glass windows, a flat roof with a parapet |
| Glass | Breaks into six shards when its load passes its strength |
| Brick | Mortar joints snap; a brick whose load passes its strength breaks in two |
| Grapeshot | 40 iron balls of 9 cm radius at 60 m/s, spread in a cone |
| Dummies | Ten parts. Stiff until any joint overloads, then the whole figure goes limp. Down once its head has dropped 0.6 m |
| Stress view | Colours each part from blue to red by the larger of joint load over limit and contact load over strength |

## Order of work

Each stage ends with every check passing and a commit.

1. **Split.** `physics-box3d.wasm`, `game-<language>.wasm` and `web/graphics.js` behind the
   new contract, with the present levels. Proof: the six scripted games agree across games.
2. **Content.** Manor, glass, grapeshot, dummies, stress view, a glass sound. Playable here.
3. **Our physics in C++**, tuned until every level stands and every wreck comes to rest;
   then Rust and Blood. Proof: same state hash after every step in all three.
4. **Our graphics in C++, Rust and Blood.** Proof: same bytes sent to WebGL in all three.
5. **The page.** Three rows of choices with live times, and "same shots again".
6. **Measure and write up.** Each part timed alone, and mixes timed whole.

## Watch for

Each of these needs a check, because the plan above does not force it:

- A fast ball passing through a thin board or pane in one step.
- A level that never comes to rest with our physics, or falls before the first shot.
- Running out of slots in endless play with grapeshot: firing answers no, nothing stops.
- Switching parts in the middle of a collapse of the largest manor, where a silent replay
  would take many seconds.
- A phone that cannot keep up: the game runs slower and the controls still answer.
