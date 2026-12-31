# What every implementation does

Each folder (`blood/`, `cpp/`, `rust/`) is the same game. This page is the
specification. `tools/conformance.mjs` checks it: given the same input, every
implementation must hand the page the same numbers, to the last bit.

## Shared, so not part of the comparison

- `physics/phys.c` and Box3D, compiled once to machine-independent WebAssembly and
  linked into all three. It also supplies sine, cosine and arctangent.
- The page, the shaders and the WebGL calls in `web/`.

Everything between those two is written separately in each language: maths, levels,
aiming, damage, scoring, camera, and the list of things to draw.

## Functions the page calls

`h` is the handle from `game_new`.

| Function | Job |
| --- | --- |
| `game_new() -> u64` | Builds the shared mesh and an empty game |
| `game_start(h, level, free_play)` | Starts a level: 0 Cottage, 1 Footbridge, 2 Watchtower, 3 Siege |
| `game_physics(h)` | Moves the world by 1/60 second. Only calls `phys_step` |
| `game_rules(h)` | One tick of everything below. Call it after each `game_physics` |
| `game_draw(h, aspect)` | Sends one frame. Changes nothing in the game |
| `game_turn(h, dx, dy)` | Turns the cannon, in radians |
| `game_aim_at(h, x, y, z)` | Aims so the shot passes through a point |
| `game_pick(h, shot)` | 0 iron ball, 1 boulder, 2 bomb, 3 bouncy ball |
| `game_fire(h) -> i32` | 1 if a shot left the cannon |
| `game_read(h, what) -> f32` | One value for the page; the list is in `web/load.js` |

## Functions the page supplies

Pointers are into WebAssembly memory. `len` counts floats.

| Function | Data |
| --- | --- |
| `gl_mesh(ptr, len)` | Six floats per corner, position then normal: a unit cube (36 corners), then a unit sphere |
| `gl_instances(ptr, count)` | Eleven floats for each of `count` objects: position, rotation, half size, shade. Boxes first, then balls |
| `gl_begin_shadow(light, len)` | The sun's 4 by 4 matrix, by columns |
| `gl_begin_main(view, len, light, len, eye_and_sun, len)` | Camera matrix, sun matrix, eye position and sun direction |
| `gl_draw(first, count, from_instance, instances)` | Draws part of the mesh many times |
| `snd_play(sound, energy, x, y, z)` | Something to hear, how hard in joules, and where |

## The rules

| Shot | Speed | Radius | Density | Cracks stone within |
| --- | ---: | ---: | ---: | ---: |
| Iron ball | 45 m/s | 0.355 m | 7,000 kg/m³ | 2.0 m |
| Boulder | 35 m/s | 0.72 m | 2,600 kg/m³ | 1.2 m |
| Bomb | 35 m/s | 0.36 m | 1,000 kg/m³ | 2.5 m |
| Bouncy ball | 40 m/s | 0.5 m | 1,500 kg/m³ | never |

- **Phases.** A level settles for 150 steps, then plays. When the last shot is gone it
  ends after 400 more steps, or as soon as nothing moves.
- **Firing.** One shot every 60 steps, only while playing. The bomb can be used once
  per try. Free play spends nothing.
- **Cracking.** An iron ball or boulder that meets a part at 10 m/s or more swaps each
  stone block in range for four chunks. Each shot does this once.
- **Bouncy ball.** Keeps nine tenths of its speed at each bounce, and cracks nothing.
- **Bomb.** Its first touch lights a 90-step fuse. It then cracks stone and pushes
  everything within 4 m.
- **Score.** 1 minus the mass times height still standing, compared with the start.
  A part below the ground counts as zero.
  One star at 0.5, two at 0.7, three at 0.85.
- **Sounds.** 0 fire, 1 timber, 2 stone, 3 ground, 4 bounce, 5 snap, 6 crack, 7 blast.
  Each tick plays the four hardest knocks of 20 J or more, then one snap if joints broke.
  For a knock, a bouncy ball wins over stone, and stone over timber; anything else is
  ground.
- **Order of one tick.** Read poses, make sounds, take hits, burn fuses, read poses, recoil, reload,
  score, phase, landing ring. The order of floating-point sums matters too.
