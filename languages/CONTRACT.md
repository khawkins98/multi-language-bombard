# What every implementation does

Each of `game`, `physics` and `graphics` is a separate Wasm or JavaScript module.
Any choice for one part works with any choice for the others. This page is
the specification. `tools/conformance.mjs` checks it.

| Part | Must agree to the last bit | Goes its own way |
| --- | --- | --- |
| Game | Blood, C++, Rust and Zig | JavaScript |
| Physics | Blood, C++, Rust and Zig | JavaScript |
| Graphics | Blood, C++, Rust and Zig | JavaScript |

JavaScript follows the same rules and record layouts, using ordinary numbers internally
and `Float32Array` records at the boundaries. Rounding can change the outcome of a collapse.
Test the rules, finite outputs and successful replays separately from the Wasm hashes.

`web/load.js` connects the parts. Each Wasm module has its own linear memory.
In the Wasm interface, all numbers except handles are 32-bit floats or integers.
`h` is the 64-bit handle from the module's `_new` function. Pointers are into the memory of
the module that makes or receives the call. Lengths, unless noted, count records.

Every module keeps mutable state inside its instance and uses no shared
mutable globals across instances, so 1 to 4 independent stacks can run side by side.

## The game

### Functions it offers

| Function | Job |
| --- | --- |
| `game_new() -> h` | An empty game |
| `game_start(h, level, free_play)` | Builds a level and resets camera position, aim and recoil |
| `game_rules(h)` | One tick of the rules below. Call it after each `phys_step` |
| `game_draw(h, stress)` | Lists what is in view and calls `gfx_frame` once. Changes nothing in the game |
| `game_turn(h, dx, dy)` | Turns the cannon, in radians |
| `game_move(h, forward, right, up)` | Moves horizontally and, in flight, vertically for one tick |
| `game_jump(h, toggle_flight)` | Jumps from the ground or toggles flight |
| `game_aim_at(h, x, y, z)` | Aims from the current position so that the shot passes through a point |
| `game_pick(h, shot)` | Chooses what to fire |
| `game_fire(h) -> i32` | 1 if a shot left the cannon |
| `game_read(h, what) -> f32` | One value for the page; see the table below |

`game_read` indices:

| Index | Name | Value |
| ---: | --- | --- |
| 0 | `phase` | 0 settling, 1 playing, 2 ending, 3 finished |
| 1 | `score` | 0 to 1 |
| 2 | `stars` | 0 to 3 |
| 3 | `shots` | Shots left |
| 4 | `bombs` | Bombs left |
| 5 | `reload` | Steps until next shot |
| 6 | `parts` | Live parts |
| 7 | `moving` | Awake parts from `phys_awake` |
| 8 | `broken` | Broken joints from `phys_broken` |
| 9 | `cracked` | Cracked stone and brick count |
| 10 | `ringX` | Landing ring x |
| 11 | `ringY` | Landing ring y |
| 12 | `ringZ` | Landing ring z |
| 13 | `dummies` | Total dummies |
| 14 | `down` | Dummies knocked down |
| 15 | `eyeX` | Camera / player x |
| 16 | `eyeY` | Camera / player y |
| 17 | `eyeZ` | Camera / player z |
| 18 | `yaw` | Cannon yaw in radians |
| 19 | `pitch` | Cannon pitch in radians |
| 20 | `flying` | 1 while hovering or flying, 0 while walking, jumping or falling |

Any other index returns `0`.

### Functions it needs

Everything under [Physics](#physics), without the handle, plus:

| Function | Data |
| --- | --- |
| `gfx_frame(things, count, camera)` | `count` things of 21 floats, and a camera of 6: eye, then direction |
| `gfx_weapon(shot, loaded, out, capacity) -> i32` | Copies the [weapon model](web/weapons.js) into at most 32 things and returns the number written |
| `snd_play(sound, energy, x, y, z)` | Something to hear, how hard in joules, and where |

A thing is 21 floats:

| Offsets | Field | Meaning |
| --- | --- | --- |
| 0..2 | `at` | World position `(x, y, z)` |
| 3..6 | `turn` | Orientation quaternion `(qx, qy, qz, qw)` |
| 7..9 | `half` | Half extents `(hx, hy, hz)` (radius repeated for a ball) |
| 10 | `shade` | Material shade multiplier |
| 11 | `shape` | `0` box, `1` ball |
| 12 | `look` | `0` ground, `1` timber, `2` brick, `3` stone, `4` glass, `5` metal, `6` dummy, `7` shot, `8` cart, `9` cloth |
| 13..15 | `stress_neg` | Local surface stress on the `-X, -Y, -Z` faces, or `(-1, -1, -1)` to keep the thing's own colour |
| 16..18 | `stress_pos` | Local surface stress on the `+X, +Y, +Z` faces, or `(-1, -1, -1)` to keep the thing's own colour |
| 19 | `stress_mid` | Internal mid-span flexural/shear stress along the longest local axis (`0` when stress view is off) |
| 20 | `damage` | Accumulated mortar or body fatigue damage in `[0, 1]` (always populated on live parts) |

The list is the ground, the selected weapon, two wheels, then every live part in slot order.
The first live part is at `count - game_read(h, 6)`. Ground, weapon and wheels always
send `(-1, -1, -1)` for `stress_neg` and `stress_pos`, `0` for
`stress_mid`, and `0` for `damage`. `game_draw` always calls `phys_stress` for live parts.
When `stress == 0`, every live part sends `(-1, -1, -1)` for `stress_neg` and
`stress_pos`, `0` for `stress_mid`, and its `damage` value verbatim. When `stress != 0`,
`game_draw` copies all eight floats from `phys_stress` verbatim into `stress_neg`,
`stress_pos`, `stress_mid` and `damage`.

### Camera and player movement

- **Initial state.** `game_start` resets `eye` to `(0, 2.5, 30)`, `yaw` to `0`, `pitch` to
  `0.06`, and `kick` to `0`. Flight is off and vertical velocity is zero.
- **Turning (`game_turn(h, dx, dy)`).** Adds `dx` to `yaw`, then wraps `yaw` into
  `[-3.1415927, 3.1415927]` by subtracting `6.2831853` while `yaw > 3.1415927` and adding
  `6.2831853` while `yaw < -3.1415927`. Adds `dy` to `pitch` and clamps `pitch` to
  `[-1.42, 1.52]`. Recomputes the landing ring.
- **Jumping and flying.** `game_jump(h, 0)` gives a grounded player an upward velocity
  of 7 m/s. A second press within 300 ms sends `game_jump(h, 1)` instead. This toggles
  flight and clears vertical velocity. In flight the player hovers between moves.
  Otherwise each rules tick subtracts `18 / 60` from velocity, adds `velocity / 60` to
  `eye.y`, and stops at the supporting surface or ceiling. Players can jump
  from any supported surface. Removing that support makes them fall.
- **Player collisions.** The player extends 2.5 m below the eye and 0.15 m above it,
  with a horizontal radius of 0.28 m. Test the current poses of live solid boxes,
  including rubble, without pushing them. Ignore projectiles, dummies and fabric.
  Intersect a vertical line at the proposed position with each box expanded along
  its local axes by the player's projected radius. Use the highest reachable top
  for support and the lowest overhead face for headroom. Allow 0.02 m for settling.
  Flight respects floors, walls and ceilings too. If a collapse pushes a box
  into the player by more than 0.02 m, ignore that box for vertical motion
  until clear so the player can jump or fly out of the wreckage.
- **Stairs and sliding.** Grounded movement follows steps up or down by up to
  0.43 m when there is headroom. Larger drops use gravity. Resolve horizontal
  movement along X then Z so a diagonal move slides along a blocked axis.
  Smooth each change in step height by offsetting the camera and weapon together
  by the opposite amount, capped at 0.5 m and limited by headroom. The offset
  starts at zero and decays by a factor of 0.7 per tick. It never affects collisions
  or shot trajectories. When switching versions, restore movement after the
  structures settle. Preserve the timing of moves once the player climbs
  above ground. Walking off a ledge starts a fall even without a jump.
- **Moving (`game_move(h, forward, right, up)`).** Works in any phase. In flight first
  propose `eye.y = clamp(eye.y + clamp(up, -1, 1) * 0.2, 2.5, 60)`. The horizontal speed
  at full input is 12 m/s. The page uses half speed for walking. Compute the
  proposed position in this f32 order:
  1. `len_sq = forward * forward + right * right`. If zero, skip to step 7.
  2. `scale = len_sq > 1.0 ? 1.0 / sqrt(len_sq) : 1.0`.
  3. `step = 0.2 * scale`, `f = forward * step`, `r = right * step`.
  4. `sy = sine(yaw)`, `cy = cosine(yaw)`.
  5. `eye.x = clamp((eye.x + sy * f) + cy * r, -60.0, 60.0)`.
  6. `eye.z = clamp((eye.z - cy * f) + sy * r, -60.0, 60.0)`.
  7. Recompute the landing ring.
- **Aiming and firing from `eye`.**
  - `aim_dir = (sine(yaw) * cosine(pitch), sine(pitch), -cosine(yaw) * cosine(pitch))`.
  - The barrel base is 2.4 m forward and 1.4 m below the eye. For downward shots
    rotate that offset in the vertical plane by `min(pitch + 0.08, 0)` so the barrel
    stays below the sight. Wheel centres are 0.5 m below the base before recoil.
  - `muzzle = barrel_base + aim_dir * 2.2`. If this falls below 0.8 m, shorten
    the line from the eye to the muzzle to end at that height before tracing or firing.
  - `game_aim_at(h, x, y, z)` sets `yaw = arctangent(x - eye.x, eye.z - z)`. If
    `abs(pitch) > 0.75`, start from `0.06` so a near-vertical view cannot inflate
    the estimated flight time. Refine `pitch` four times from `muzzle`, then
    recompute the landing ring.
  - `game_fire` launches from `muzzle` along `aim_dir` using the current `eye`, `yaw` and
    `pitch`.
- **Weapon rendering.** Each game picks the model for its current shot on every draw.
  Set `loaded` to 1 when reload is zero and ammunition remains for that shot.
  Model positions are offsets right, up and forward from
  `barrel_base + (0, step_offset, 0) - aim_dir * (kick * 0.5)`.
  Use `right = (cosine(yaw), 0, sine(yaw))`, `up = cross(right, aim_dir)` and
  `forward = aim_dir`. Compose the aim quaternion with each part's local roll about Z.
  The model is visual only. All weapons use the same muzzle and trajectory calculation.
- **Camera.** `game_draw` places the camera at
  `cam_eye = (eye.x - sine(yaw) * (kick * 0.12), eye.y + step_offset + kick * 0.04, eye.z + cosine(yaw) * (kick * 0.12))`,
  looking along `yaw` at `pitch - 0.1` radians. Changing ammunition leaves the view steady.

### Levels

| Number | Level | Shots | Dummies | Parts |
| ---: | --- | ---: | ---: | ---: |
| 0 | Cottage | 3 | 0 | 76 |
| 1 | Footbridge | 2 | 0 | 91 |
| 2 | Watchtower | 3 | 0 | 320 |
| 3 | Siege | 8 | 0 | 1,691 |
| 4 | Small manor | 6 | 6 | 1,226 |
| 5 | Manor | 8 | 12 | 2,832 |
| 6 | Great manor | 12 | 20 | 5,228 |
| 7 | Roman fort | 10 | 0 | 575 |
| 8 | Square keep | 6 | 0 | 449 |
| 9 | Round castle | 8 | 0 | 745 |
| 10 | Star fort | 12 | 0 | 444 |

Any other number is the siege. The manors are brick walls with mortar joints, glass
windows, floors of boards on girders and posts, and a flat roof with a parapet.

The scenario picker pauses every pane. Choosing a different layout starts it in
all panes with the current stacks, shot and free play setting. Closing the picker
or choosing the current layout resumes the game.

The forts start without overlapping parts. The stone walls use no mortar.
Curtain walls have courses 0.6 m high and 0.6 m deep. They alternate full and
half end stones, leave arrow slits on courses four and five, and finish with
alternating merlons.

- Two square towers with brick bands flank the Roman fort’s gate.
- The square keep has tall straight walls and square buttresses.
- The round castle has four corner towers. Each full course has twelve stones
  0.36 m deep, offset by half a stone from the course below.
- The star fort has four pointed bastions.

Every fort has a walkable front gate. In the keep, round castle and star fort
a stone lintel spans a 2.4 m wide, 3 m high opening. The first six courses
of these gate walls use two stones per side, without staggered ends or arrow
slits.

Inside each fort, nine timber steps on the right rise 0.38 m each to a boarded
platform on four posts.
A separate mast carries a flag. The Roman fort also has a canopy over the platform.
Flags and canopies are rigid cloth panels with breakable attachments.
The shader draws stripes and a woven pattern on them.

### Materials

| Material | Density (kg/m³) | Friction | Strength (N) | Shade | Look |
| --- | ---: | ---: | ---: | ---: | --- |
| Timber | 600 | 0.5 | 200,000 | 0.62 | Timber |
| Cloth | 80 | 0.5 | 5,000 | 0.90 | Cloth |
| Cart | 333 | 0.6 | 400,000 | 0.42 | Cart |
| Brick | 1,800 | 0.7 | 150,000 | 0.70 | Brick |
| Glass | 1,000 | 0.4 | 5,000 | 0.80 | Glass |
| Dummy | 900 | 0.6 | 40,000 | 0.75 | Dummy |
| Stone, Rubble, Shot | 2,400 | 0.7 | 500,000 | 0.80 | Stone |

### Shots

| Number | Shot | Speed | Radius | Density | Cracks masonry within |
| ---: | --- | ---: | ---: | ---: | --- |
| 0 | Iron ball | 45 m/s | 0.355 m | 7,000 kg/m³ | 2.0 m |
| 1 | Boulder | 35 m/s | 0.72 m | 2,600 kg/m³ | 1.2 m |
| 2 | Bomb | 35 m/s | 0.36 m | 1,000 kg/m³ | 2.5 m |
| 3 | Bouncy ball | 40 m/s | 0.5 m | 1,500 kg/m³ | never |
| 4 | Grapeshot, 40 balls | 60 m/s | 0.09 m | 7,000 kg/m³ | never |

The iron ball uses a field cannon, the boulder a timber catapult, the bomb a mortar,
the bouncy ball a spring launcher and grapeshot a five-barrel volley gun.
Any other number selects the iron ball and field cannon.

### Rules

- **Phases.** A level settles until nothing moves, for at most 150 steps, with every joint
  held. Then it plays. When the last shot is gone it ends after 400 more steps, or as soon
  as nothing moves.
- **Firing.** One shot every 60 steps, only while playing. The bomb can be used once per
  try. Free play spends nothing. If the physics has no room for the first ball, nothing is
  fired; if it runs out later in a shot of many balls, the rest are left out.
- **Cracking.** An iron ball or boulder that meets a part at 10 m/s or more swaps each
  stone block in range for four chunks and each brick for two halves. Each shot does this
  once.
- **Crushing and material failure.** `phys_crushed` returns up to 256 records of
  `(slot, split_along, mode)` for awake live parts whose compressive load or internal
  flexural/shear ratio reaches `1.0` (or whose accumulated body fatigue reaches `1.0`).
  `split_along` is in `[-0.6, 0.6]` along the part's longest local axis (`0` if
  `hx >= hy && hx >= hz`, else `1` if `hy >= hz`, else `2`). `mode` is `0.0` for flexural
  or transverse shear failure and `1.0` for compressive crushing. Each part carries a
  fracture generation counter `gen`, starting at `0` for original level parts (`2` for
  rubble). For each live record in order:
  - **Glass** (5 kN): shatters into six rubble shards (`2 x 3 x 1` if `hx > hz`, else
    `1 x 3 x 2`, `strength = 0`, `spall = 0`), and plays one `Sound::Glass` with energy
    `3000 * panes` at the last shattered pane.
  - **Brick** (150 kN) and **Stone** (500 kN):
    - When `mode > 0.5` (compressive crush) and `parts.size() < 10000`: shatters into four
      rubble chunks (`2 x 2 x 1` along the two largest local axes: let
      `min_axis = (hx <= hy && hx <= hz) ? 0 : (hy <= hz) ? 1 : 2`; split with
      `nx = min_axis == 0 ? 1 : 2`, `ny = min_axis == 1 ? 1 : 2`,
      `nz = min_axis == 2 ? 1 : 2`) with `strength = 0` and outward spalling velocity
      `spall = 1.8 m/s`. Increments `cracked` and `crushed_masonry`.
    - Otherwise, if `H >= 0.2 m`: performs a flexural `split_at(slot, axis, split_along, true)`
      with structural joint transfer, incrementing `cracked` and `crushed_masonry`.
  - **Timber** (200 kN): if its longest half-extent `H >= 0.35 m`, performs
    `split_at(slot, axis, split_along, true)` with structural joint transfer (regardless of
    `mode`), incrementing `split_beams`.
  - **Sounds after processing all crushed records:** play `Sound::Glass` (`3000 * panes` at
    the last pane), then `Sound::Snap` (`5000 * split_beams` at the last split beam), then
    `Sound::Crack` (`12000 * crushed_masonry` at the last crushed brick or stone), each
    only when its count is positive.
  - **Exact `split_at(slot, axis, t, transfer_joints)` f32 math:** let
    `H = part.half[axis]`, `h0 = 0.5 * (1.0 + t) * H`, `o0 = 0.5 * (t - 1.0) * H`,
    `h1 = 0.5 * (1.0 - t) * H`, `o1 = 0.5 * (t + 1.0) * H`, and
    `allow_resplit = transfer_joints && (part.gen + 1 < 2) && (parts.size() < 10000)`. For
    child `k` in `0, 1`, build `offset` as zero except `offset[axis] = o_k`, `half_k` as
    `part.half` except `half_k[axis] = h_k`, and `small = half_k * 0.96`. Let
    `child_H = max(small.x, max(small.y, small.z))` and
    `keep_mat = allow_resplit && child_H >= 0.35`. Call
    `phys_chunk(slot, offset.x, offset.y, offset.z, small.x, small.y, small.z, density, keep_mat ? m.strength : 0.0, 0.0)`
    and record the returned `children[k]`. If `children[k] >= 0`, append a part with
    `half = small`, `mass = 8.0 * small.x * small.y * small.z * density`,
    `shade = part.shade`, `material = keep_mat ? part.material : Material::Rubble`,
    `look = part.look`, and `gen = keep_mat ? part.gen + 1 : 2`. After creating both
    children, if `transfer_joints` is true, call
    `phys_transfer_joints(slot, children[0], children[1], axis, t * H)`. Finally call
    `phys_remove(slot)` and mark `parts[slot].live = false`. Allowing at most one secondary
    split (`gen < 2`, `child_H >= 0.35`, `parts.size() < 10000`) lets long snapped girders
    break a second time without risking the 12,000-part slot limit.
  - **Cracking (`crack` and grid `split`)** passes `strength = 0.0` and `spall = 0.0` to
    `phys_chunk` (except compressive masonry shatter above, which passes `spall = 1.8`),
    producing `Material::Rubble` with `gen = 2`.
- **Bouncy ball.** Keeps nine tenths of its speed at each bounce.
- **Bomb.** Its first touch lights a 90-step fuse. It then cracks masonry and pushes
  everything within 4 m, fading out at 6 m.
- **Dummies.** Ten parts, stiff until one joint is overloaded and then limp all over. Down,
  for good, once the head has dropped 0.6 m.
- **Score.** 1 minus the mass times height still standing, compared with the start, over
  everything except shots and dummies. A part below the ground counts as zero. One star at
  0.5, two at 0.7, three at 0.85.
- **Sounds.** 0 fire, 1 timber, 2 stone, 3 ground, 4 bounce, 5 snap, 6 crack, 7 blast,
  8 glass. Each tick plays the four hardest knocks of 20 J or more, then one snap if joints
  broke. For a knock, a bouncy ball wins over glass, glass over stone, and stone over
  timber; anything else is ground.
- **Order of one tick.** Read poses, make sounds, take hits, take crushed parts, burn
  fuses, read poses, recoil, reload, score, phase, landing ring. The order of
  floating-point sums matters too.

## Physics

Parts are numbered from 0 in the order they are made, and numbers are never used again.
There is room for 12,000 parts and 24,000 joints. `-1` stands for the ground, which is flat
at height 0 and reaches 150 m each way.

| Function | Job |
| --- | --- |
| `phys_new() -> h` | An empty world |
| `phys_reset(h)` | Empties it again |
| `phys_hold(h, on)` | While on, no joint gives way and nothing is reported as crushed |
| `phys_box(h, x, y, z, qx, qy, qz, qw, hx, hy, hz, density, friction, strength) -> i32` | A box. Stops the program if there is no room |
| `phys_chunk(h, from, ox, oy, oz, hx, hy, hz, density, strength, spall) -> i32` | A box placed relative to a live part, inheriting its linear and angular velocity at the offset plus optional outward spalling speed `spall` along `unit(world_off)`, with friction `0.6` and the given `strength`. `-1` if there is no room |
| `phys_transfer_joints(h, parent, child0, child1, axis, split_coord)` | Moves every surviving structural joint (`force >= 10000`) on `parent` onto `child0` (if `at_p[axis] < split_coord`) or `child1` (otherwise), updating the local anchor and contact lever arms and waking both endpoints |
| `phys_ball(h, x, y, z, vx, vy, vz, radius, density, bounce) -> i32` | A shot. `-1` if there is no room |
| `phys_remove(h, part)` | Takes a part away, with its joints |
| `phys_weld(h, a, b, x, y, z, force, torque, turn)` | A joint that breaks past its interface limits. `turn` is 0 for a stiff joint, or the frequency in Hz of a critically damped spring that lets it turn |
| `phys_limb(h, a, b, x, y, z, force, torque, bend, figure)` | A stiff joint that goes limp, with every other joint of the same figure, when one is overloaded. It then bends up to `bend` radians and breaks at eight times `force` |
| `phys_blast(h, x, y, z, radius, impulse)` | A push away from a point; see below |
| `phys_step(h)` | 1/60 second |
| `phys_awake(h) -> i32` | How many parts are moving |
| `phys_broken(h) -> i32` | How many joints have broken since the reset |

These answer with a record count, and hand over their records through one call to
`phys_out(ptr, floats)`:

| Function | Floats per record | Records |
| --- | ---: | --- |
| `phys_hits(h)` | 6 | Up to 256 shots that met something at 1 m/s or more in the last step: place (3), speed, shot slot, 1 for a part or 0 for the ground |
| `phys_knocks(h, count)` | 6 | Up to `min(count, 256)` hardest meetings of the last step, hardest first: place (3), energy in joules, part, other part or `-1` |
| `phys_snapped(h)` | 3 (once) | Returns how many joints broke in the last step; outputs one place (3) |
| `phys_crushed(h)` | 3 | Up to 256 awake live parts whose load, flexural/shear ratio or fatigue reaches `1.0`: `slot`, `split_along` in `[-0.6, 0.6]`, `mode` (`0.0` flexural/shear split, `1.0` compressive crush) |
| `phys_poses(h)` | 7 | Place (3) and turn (4) of every part. One that is gone keeps its last pose |
| `phys_stress(h)` | 8 | Local surface stress on the six faces `[-X, -Y, -Z, +X, +Y, +Z]`, mid-span flexural stress `stress_mid`, and accumulated `damage` in `[0, 1]`. Dead parts output eight zeros. At 12,000 parts this buffer is 384 KB |
| `phys_ray(h, ax, ay, az, bx, by, bz)` | 3 (once) | Returns 1 and outputs the first place (3) a line meets, or returns 0 |

Rules:

- Joined parts do not collide with each other. The scalar load on a part is half the push
  from all its contacts, because what presses on one side is held up by the other.
- A box is never easier to turn about one axis than half its hardest axis. Otherwise a long
  board, fixed by its edge, shakes itself apart.
- A blast gives each part a speed of `impulse` times the area it shows to the blast, over
  its mass, up to 18 m/s. It fades from full at `radius` from the part's surface to nothing
  at 1.5 times that.
- A fast ball does not pass through the thinnest pane.
- A part that falls below `-20 m` is removed. Parts that have been still for half a second
  sleep, and cost nothing.

### Solver and interface stress specification

Blood, C++, Rust and Zig use one scalar soft-constraint solver, so that they agree to the last
bit. Every joint and contact is a stiff, damped spring solved sequentially with warm
starting across **6 substeps** per 1/60 s step (`kSub = 1 / 360`, `kPerSub = 360`).

JavaScript follows the same order of contacts, joints and substeps using
double precision internally. Changing how a solver stores its working data
must preserve its own replay results, including the impulses carried between
steps. A weld or limb can connect a sleeping part to a new one. Growing the
working buffers for unrelated parts must leave both endpoints' motion
unchanged. Keep the same single-precision reports at the module boundaries.

Given frequency `hertz` and damping ratio `damping`, the softness parameters are computed
in f32 as:

```text
omega   = 6.2831853 * hertz
a1      = 2.0 * damping + kSub * omega
a2      = kSub * omega * a1
a3      = 1.0 / (1.0 + a2)
bias    = omega / a1
mass    = a2 * a3
impulse = a3
```

One step:

1. **List** the parts that are awake, by number. If there are none, stop.
2. **Find contacts.** Sort parts into 1.25 m cells of a grid that repeats every
   32 x 16 x 32 cells. Each awake part meets the ground first, then the parts in its cells:
   by height, then z, then x, then number. A pair is looked at once, from whichever is
   earlier in the list. Touching a sleeping part wakes everything that went to sleep with
   it.
3. **Prepare** joints in the order they were made. Each joint starts with `damage = 0.0`
   and directional contact-face lever arms `(arm1, arm2)` derived from the smaller of the
   two bodies' half-extents perpendicular to `normal_b`, clamped below at `0.10 m`:
   ```text
   bn = (|normal_b.x| > 0.5) ? 0 : (|normal_b.y| > 0.5) ? 1 : 2
   t1 = (bn + 1) % 3, t2 = (bn + 2) % 3
   b1 = b.half[t1], b2 = b.half[t2]
   if a == 0:
       arm1 = max(b1, 0.10), arm2 = max(b2, 0.10)
   else:
       d1 = abs(to_local(a.axes, b.axes[t1]))
       d2 = abs(to_local(a.axes, b.axes[t2]))
       arm1 = max(min(dot(d1, a.half), b1), 0.10)
       arm2 = max(min(dot(d2, a.half), b2), 0.10)
   ```
   Stiff joint frequency softens with accumulated `damage`:
   `base_hz = j.force < 10000 ? 35.0 : 75.0`, `stiff_scale = 1.0 - 0.25 * j.damage`,
   `hold = j.damage > 0.0 ? softness(base_hz * stiff_scale, 4.0) : (j.force < 10000 ? kWeak : kStrong)`,
   and `spring = j.limp ? kLimp : (j.turn > 0 ? softness(j.turn, 2.0) : hold)` where
   `kLimp = softness(1.0, 2.0)`. Zero per-step `push_total` and `twist_total` on each
   `JointRow`.
4. **Six times:** apply linear drag, angular drag, gravity and spin cap; warm start joints
   then contacts; solve joints (biased), then contacts (biased); integrate `shift.move` and
   `shift.turn` by `kSub`; solve joints (unbiased), then contacts (unbiased); accumulate
   `p.total += p.row.impulse` on every contact point and
   `r.push_total += r.push`, `r.twist_total += r.twist` on every `JointRow`.
   - In `solve_contacts` when `gap <= 0` and `biased` is true, apply a `0.001 m` penetration
     slop so resting micro-overlaps do not pump energy:
     `bias = max(kContact.mass * min(gap + 0.001, 0.0) * kContact.bias, -kPushOut)`.
   - In `solve_joints` for limp angular stops (`r.limp`), damp the stop with `r.hold` when
     `room <= 0` and `biased` is true:
     `bias = room > 0 ? room * kPerSub : biased ? r.hold.mass * room * r.hold.bias : 0.0`,
     `mass = (room > 0 || !biased) ? 1.0 : r.hold.mass`,
     `give = (room > 0 || !biased) ? 0.0 : r.hold.impulse`,
     `p = max(r.stop + r.stop_mass * (mass * closing - bias) - give * r.stop, 0.0) - r.stop`.
5. **Bounce** whatever met at 1 m/s or more.
6. **Finish contacts and poses.**
   - A box qualifies as an elongated beam (`is_beam(b)`) when
     `b.live && !b.ball && b.strength > 0.0 && H >= 0.35 && H >= 2.2 * max(b.half[t1], b.half[t2])`,
     where `long_axis = (hx >= hy && hx >= hz) ? 0 : (hy >= hz) ? 1 : 2`,
     `H = b.half[long_axis]`, `t1 = (long_axis + 1) % 3`, `t2 = (long_axis + 2) % 3`.
   - For every awake part, zero `load`, `strain`, `face_load[6]`, `face_strain[6]`,
     `peak_force`, `peak_along`, `bend_stress`, `bend_along`, `joint_damage` (keeping
     persistent `fatigue` unchanged), and zero its 8-bin `BeamLoad` (`f1[8], f2[8], m1[8], m2[8]`)
     when `is_beam(b)`. Sleeping parts keep their previous values.
   - Helper `add_beam_load(idx, f_world, tau_world, at_local)` for `is_beam(p)`:
     ```text
     fl = to_local(p.axes, f_world), tl = to_local(p.axes, tau_world)
     H  = max(p.half[long_axis], 1e-4), x = at_local[long_axis]
     u  = clamp(x / H, -1.0, 1.0)
     f1 = fl[t1], f2 = fl[t2]
     m1 = x * f1 + tl[t2], m2 = x * f2 - tl[t1]
     bin = (u >= 0.6) ? 7 : (u >= 0.4) ? 6 : (u >= 0.2) ? 5 : (u >= 0.0) ? 4
         : (u >= -0.2) ? 3 : (u >= -0.4) ? 2 : (u >= -0.6) ? 1 : 0
     bl.f1[bin] += f1; bl.f2[bin] += f2; bl.m1[bin] += m1; bl.m2[bin] += m2
     ```
   - For each `ContactRow c` in contact order:
     - Sum `pressed = sum(p.total)` across its `c.count` points and compute
       `share = 1.0 / float(c.count)` and `mid_b = sum(c.place[i] * share)`.
     - Compute `force = pressed * (1.0 / kStep)`, `mid_w = b.at + b.axes * mid_b`, and
       `f_world = c.normal * force`.
     - Add `pressed * (0.5 / kStep)` to `a.load` and `b.load`.
     - Deposit local contact face load, update peak contact point, and accumulate beam load
       on `a` (if `c.a > 0`, with `out_world = c.normal`, `lp_a = to_local(a.axes, mid_w - a.at)`,
       `add_beam_load(c.a, -f_world, (0,0,0), lp_a)`) and on `b` (with
       `out_world = -c.normal`, `lp = mid_b`, `add_beam_load(c.b, f_world, (0,0,0), mid_b)`):
       ```text
       out = to_local(p.axes, out_world)
       if out.x < 0: p.face_load[0] += force * (-out.x) else p.face_load[3] += force * out.x
       if out.y < 0: p.face_load[1] += force * (-out.y) else p.face_load[4] += force * out.y
       if out.z < 0: p.face_load[2] += force * (-out.z) else p.face_load[5] += force * out.z

       long_axis = (p.half.x >= p.half.y && p.half.x >= p.half.z) ? 0
                 : (p.half.y >= p.half.z) ? 1 : 2
       if force > p.peak_force:
           p.peak_force = force
           p.peak_along = clamp(lp[long_axis] / max(p.half[long_axis], 1e-4), -0.6, 0.6)
       ```
     - Apply rolling resistance to balls and record meetings faster than `1 m/s`.
   - Integrate pose and stillness for each awake part and refresh its bounds and world
     inertia.
7. **Check joints, evaluate beam bending, deposit stress, sleep and cull.**
   - When a joint is created by `phys_weld` or `phys_limb`, compute `b`'s local inward
     interface normal `normal_b` from `at_b = to_local(b.axes, at - b.at)` and its lever
     arms `(arm1, arm2)`:
     ```text
     ux = |at_b.x| / max(b.half.x, 1e-4)
     uy = |at_b.y| / max(b.half.y, 1e-4)
     uz = |at_b.z| / max(b.half.z, 1e-4)
     if uy >= ux && uy >= uz: normal_b = (0, at_b.y < 0 ? 1 : -1, 0)
     else if ux >= uz:        normal_b = (at_b.x < 0 ? 1 : -1, 0, 0)
     else:                    normal_b = (0, 0, at_b.z < 0 ? 1 : -1)
     ```
   - For each active `JointRow r` in creation order, save `r.push`, `r.twist`, `r.stop`
     back to `j`. Deposit step-averaged joint reaction forces into `beam_loads_` using
     `f_avg = r.push_total * (1.0 / kStep)` and `tau_avg = r.twist_total * (1.0 / kStep)`
     on `j.a` (if `j.a > 0`, `-f_avg, -tau_avg` at `j.at_a`) and `j.b` (`+f_avg, +tau_avg`
     at `j.at_b`). Then evaluate the Mohr-Coulomb mortar/weld yield criterion:
     ```text
     f           = r.push * kPerSub
     tau         = r.twist * kPerSub
     n           = b.axes * j.normal_b
     f_n         = dot(f, n)
     compression = max(f_n, 0.0)
     tension     = max(-f_n, 0.0)
     shear       = length(f - n * f_n)
     torque_mag  = length(tau)
     force_limit = j.limp ? j.force * 8.0 : j.force
     health      = j.limp ? 1.0 : max(1.0 - j.damage, 0.05)
     f_cap       = force_limit * health
     bn          = (|j.normal_b.x| > 0.5) ? 0 : (|j.normal_b.y| > 0.5) ? 1 : 2
     tau_b       = to_local(b.axes, tau)
     p1          = tau_b[(bn + 1) % 3] / j.arm2
     p2          = tau_b[(bn + 2) % 3] / j.arm1
     pry_force   = sqrt(p1 * p1 + p2 * p2)
     pry_tension = j.limp ? 0.0 : max(pry_force - compression, 0.0)
     tension_r   = (tension + pry_tension) / f_cap
     shear_cap   = f_cap * 0.70 + 0.65 * compression
     shear_r     = shear / shear_cap
     comp_r      = compression / (f_cap * 2.5)
     bend_r      = j.limp ? 0.0 : torque_mag / (j.torque * health + compression * min(j.arm1, j.arm2))
     part        = max(max(tension_r, shear_r), max(comp_r, bend_r))
     ```
   - If `held`, clamp `part = min(part, 1.0)`. Otherwise:
     - `broke = (part >= 1.0)`.
     - If `!broke && j.figure < 0 && part > 0.70`: accumulate irreversible mortar fatigue
       `j.damage = min(j.damage + (part - 0.70) * 0.8, 1.0)`, and if `j.damage >= 1.0`, set
       `broke = true`.
     - If `broke`:
       - If `j.figure >= 0 && !j.limp`, queue `j.figure` to go limp.
       - Else break the joint (`snapped_at = b.at + b.axes * j.at_b`, `snapped++`,
         `broken++`, `j.force = 0`) and skip stress deposit.
   - For every surviving joint, deposit `part` and `dmg = j.damage` onto `bodies[j.a]` (if
     `j.a > 0`, using `j.at_a`) and `bodies[j.b]` (using `j.at_b`):
     ```text
     ux = clamp(at.x / max(p.half.x, 1e-4), -1.0, 1.0)
     uy = clamp(at.y / max(p.half.y, 1e-4), -1.0, 1.0)
     uz = clamp(at.z / max(p.half.z, 1e-4), -1.0, 1.0)
     p.face_strain[0] = max(p.face_strain[0], part * max(-ux, 0.0))
     p.face_strain[1] = max(p.face_strain[1], part * max(-uy, 0.0))
     p.face_strain[2] = max(p.face_strain[2], part * max(-uz, 0.0))
     p.face_strain[3] = max(p.face_strain[3], part * max(ux, 0.0))
     p.face_strain[4] = max(p.face_strain[4], part * max(uy, 0.0))
     p.face_strain[5] = max(p.face_strain[5], part * max(uz, 0.0))
     p.strain         = max(p.strain, part)
     p.joint_damage   = max(p.joint_damage, dmg)
     ```
   - **Evaluate internal beam bending and body fatigue** for each awake live non-ball part
     with `strength > 0`:
     - If `is_beam(b)`: sum the 8 bins into `(f1_tot, f2_tot, t1_tot, t2_tot)`. Let
       `h1 = max(b.half[t1], 0.08)`, `h2 = max(b.half[t2], 0.08)`,
       `inv_m1 = 1.0 / (0.65 * b.strength * h1)`, `inv_m2 = 1.0 / (0.65 * b.strength * h2)`,
       `v_cap = 0.75 * b.strength`, `inv_v2 = 1.0 / (v_cap * v_cap)`. Sweep the 7 stations
       `kStations = [-0.6, -0.4, -0.2, 0.0, 0.2, 0.4, 0.6]` (index `k = 0..6`), accumulating
       prefix sums `(f1_pre, f2_pre, m1_pre, m2_pre)` from bin `k`:
       ```text
       op      = 1.0 + s
       op2     = op * op
       half_op = 0.5 * op
       q_f     = 0.25 * H * op2
       q_t     = 0.25 * op2 * (2.0 - s)
       v1      = f1_pre - half_op * f1_tot
       v2      = f2_pre - half_op * f2_tot
       M1      = (m1_pre - s * H * f1_pre) + q_f * f1_tot - q_t * t1_tot
       M2      = (m2_pre - s * H * f2_pre) + q_f * f2_tot - q_t * t2_tot
       bm1     = M1 * inv_m1
       bm2     = M2 * inv_m2
       r2      = max(bm1 * bm1 + bm2 * bm2, (v1 * v1 + v2 * v2) * inv_v2)
       if r2 > best_r2: best_r2 = r2; best_s = s
       ```
       Store `b.bend_stress = sqrt(best_r2)` and `b.bend_along = best_s`.
     - If `!held`: let `health = max(1.0 - b.fatigue, 0.05)`,
       `eff_crush = (b.load / b.strength) / health`, `eff_flex = b.bend_stress / health`,
       `peak = max(eff_crush, eff_flex)`. If `peak > 0.70 && peak < 1.0`, accumulate
       `b.fatigue = min(b.fatigue + (peak - 0.70) * 0.6, 1.0)`.
   - Erase broken joints, mark queued limp figures, put still islands to sleep, and remove
     any part with `at.y < -20`.
- **`phys_chunk` kinematics and `phys_transfer_joints`:**
  - `phys_chunk(from, offset, half, density, strength, spall)` computes
    `world_off = whole.axes * offset`, `vel = motion[from].v + cross(motion[from].w, world_off)`.
    If `spall > 0.0` and `len = length(world_off) > 1e-4`, add `world_off * (spall / len)`
    to `vel`. Add the box at `whole.at + world_off` with `turn = whole.turn`, `half`,
    `friction = 0.6`, `strength`, linear velocity `vel`, and copy `w = motion[from].w`.
  - `phys_transfer_joints(parent, child0, child1, axis, split_coord)` scans `joints_` in
    creation order. For each joint attached to `parent` with `j.force >= 10000.0` (weak
    nails and putty with `force < 10000` are left to be removed with `parent`), read
    `at_p = (j.a == parent) ? j.at_a : j.at_b`, choose
    `target = (at_p[axis] < split_coord) ? child0 : child1`. If `target >= 0` and live,
    compute `world_at = parent.at + parent.axes * at_p`,
    `new_at = to_local(child.axes, world_at - child.at)`, retarget `j.a`/`j.at_a` or
    `j.b`/`j.at_b` (preserving `normal_b`, `rest`, `force`, `torque`, `turn`, `damage`,
    `bend`, `figure`, `limp`, `push`, `twist`, `stop`), recompute `(j.arm1, j.arm2)` from
    the new endpoints, and wake both endpoints (`j.a` if `> 0`, and `j.b`).
- **`phys_crushed(h)` output:** when `!held`, scan parts `1..N` in slot order up to 256
  records. For each live awake part with `strength > 0`: let
  `health = max(1.0 - b.fatigue, 0.05)`, `eff_crush = (b.load / b.strength) / health`,
  `eff_flex = b.bend_stress / health`. If `eff_crush >= 1.0 || eff_flex >= 1.0 || b.fatigue >= 1.0`,
  let `compress = (eff_crush >= eff_flex)` and emit
  `(slot, compress ? b.peak_along : b.bend_along, compress ? 1.0 : 0.0)`.
- **`phys_stress(h)` output:** for each part `i` from `1` to `N`: if `!b.live`, emit eight
  zeros; else let `health = max(1.0 - b.fatigue, 0.05)`, emit six face values
  `max(b.strength > 0 ? (b.face_load[k] / b.strength) / health : 0.0, b.face_strain[k])`
  for `k = 0..5` (`[-X, -Y, -Z, +X, +Y, +Z]`), then
  `b.strength > 0 ? b.bend_stress / health : 0.0`, then `max(b.joint_damage, b.fatigue)`.

Two boxes touch across a face where they can, at up to four points, or along two edges.
Friction acts once for each contact, in the middle. A ball meets a box along the path of
its coming step, which is what stops it passing through a pane.

| Constant | Value |
| --- | --- |
| Step and substeps | 1/60 s, 6 substeps (`kSub = 1/360 s`, `kPerSub = 360`) |
| Gravity | 10 m/s² |
| Parts count as touching within | 0.008 m |
| Contact springs | 60 Hz, damping ratio 5.0, penetration slop 0.001 m |
| Strong joints (`force >= 10 kN`) | 75 Hz, damping ratio 4.0 (softens by `1 - 0.25 * damage`) |
| Weak joints (`force < 10 kN`) | 35 Hz, damping ratio 4.0 (softens by `1 - 0.25 * damage`) |
| Spring pins (`turn > 0`) | `turn` Hz, damping ratio 2.0 |
| Limp joints | 1 Hz, damping ratio 2.0, with a damped stop at `bend` |
| Mohr-Coulomb mortar/weld limits | Tension + prying `1.0 * f_cap`, shear `0.70 * f_cap + 0.65 * compression`, compression `2.5 * f_cap`, bending `torque * health + compression * min(arm1, arm2)` (lever arms clamped `>= 0.10 m`) |
| Progressive fatigue | Joint yield `0.70`, rate `0.8`; body yield `0.70`, rate `0.6` |
| Internal beam bending and shear | Elongated boxes (`H >= 0.35 m`, `H >= 2.2 * max(h1, h2)`), 7 stations `[-0.6..0.6]`, `M_cap = 0.65 * strength * max(h, 0.08)`, `V_cap = 0.75 * strength` |
| Overlapping parts move apart at up to | 4.5 m/s |
| Drag on speed and on spin | 0.05 and 1.0 a second |
| Fastest spin | 47 radians a second |
| Rolling resistance of a ball | 0.05 of its radius |
| A contact point is the same one as last step within | 0.05 m |
| A part is still below | 0.06 m/s, for its fastest corner, for 0.5 s |

The order of floating-point sums matters as well, so change the C++ first and compare the
other compiled versions with it line by line.

## Graphics

The page calls every graphics module in the same way:

| Function | Job |
| --- | --- |
| `frame(things, count, eye, direction, { width, height, sky, paint })` | Draws one frame |
| `place(x, y, z) -> [across, down]` | Where a point was on screen in that frame, from 0 to 1 |

A WebAssembly graphics module offers:

| Function | Job |
| --- | --- |
| `gfx_new() -> h` | Sets up the shaders, shadow map and mesh |
| `gfx_frame(h, count, width, height)` | Asks for its input with `gfx_in(ptr, floats)`, then draws. The input is eye, direction, sky and paint, 3 floats each, then `count` things of 21 floats each |
| `gfx_place(h, x, y, z)` | Answers through `gfx_out(ptr, floats)` |

It calls WebGL 2 through functions named after WebGL's own, such as
`gl_draw_arrays_instanced`. They are listed in `loadGraphics` in `web/load.js`. Shaders,
textures and other objects are numbers there.

### Multi-viewport and split-screen readiness

No extra `graphics` ABI functions are needed for 2-to-4 tiled viewports:

- Every graphics module (Blood, C++, Rust, Zig and JavaScript) keeps all WebGL handles,
  buffers, shadow maps and the last `view` matrix inside the instance returned by
  `gfx_new()` / `createGraphics(gl)`.
- At the end of `gfx_frame`, framebuffer `0` is bound, `POLYGON_OFFSET_FILL` and `BLEND`
  are disabled, `DEPTH_MASK` is `true`, and `DEPTH_TEST` and `CULL_FACE` are enabled.
- A page running 2 to 4 tiled viewports gives each viewport its own `<canvas>` and WebGL 2
  context (or a viewport-scoped WebGL proxy that maps default-framebuffer `viewport` and
  `scissor` to the tile rect) and its own `game` / `physics` / `graphics` instances.
  `gfx_frame(h, count, tileWidth, tileHeight)` and `gfx_place(h, x, y, z)` then work
  without change for each tile.

### GPU instance buffer and local surface-area stress rendering

Every graphics module (Blood, C++, Rust, Zig and JavaScript) builds a 22-float (88-byte)
instance record per drawn thing:

| Location | Offsets (floats / bytes) | Type | Meaning |
| ---: | --- | --- | --- |
| 2 | 0..2 / 0 | `vec3` (`iPos`) | World position |
| 3 | 3..6 / 12 | `vec4` (`iTurn`) | Orientation quaternion |
| 4 | 7..9 / 28 | `vec3` (`iSize`) | Half extents |
| 5 | 10..13 / 40 | `vec4` (`iColour`) | Base material RGBA: tint times shade, or `0.15 * shade + 0.85 * paint` for shots; alpha `0.38` for glass, `-1.0` to mark opaque cloth for the shader, `1.0` otherwise |
| 6 | 14..17 / 56 | `vec4` (`iStressNeg`) | `(-X, -Y, -Z)` face stresses (`thing[13..15]`) and `stress_mid` (`thing[19]`) |
| 7 | 18..21 / 72 | `vec4` (`iStressPos`) | `(+X, +Y, +Z)` face stresses (`thing[16..18]`) and `damage` (`thing[20]`) |

All six per-instance attributes (`2..7`) are enabled with divisor `1` and stride `88`.

- **Order.** A shadow pass from the sun with everything but glass: boxes out of view, boxes
  in view, then balls the same way. Then the solid things in view, then the panes in view,
  farthest first; of two equally far, the lower number first.
- **Shadows.** 2,048 x 2,048 over a square 68 m wide. The sun is towards `(0.45, 0.75, 0.5)`.
- **Local stress and damage shading (`web/shaders.js`).** The vertex shader forwards
  `vLocal = aPos` (in `[-1, 1]^3`), `vSize = iSize`, `vStressNeg = iStressNeg` and
  `vStressPos = iStressPos`. In the fragment shader, let `dmg = clamp(vStressPos.w, 0.0, 1.0)`.
  - When `vStressNeg.x >= 0.0` (stress view), replace the base colour per fragment by
    combining the six face stresses, the parabolic mid-span bending envelope along the
    longest local axis, and accumulated damage:
    ```glsl
    vec3 u = clamp(vLocal, -1.0, 1.0) * 0.5 + 0.5;
    vec3 sv = mix(vStressNeg.xyz, vStressPos.xyz, u);
    float faceStress = max(sv.x, max(sv.y, sv.z));
    float along = (vSize.x >= vSize.y && vSize.x >= vSize.z) ? vLocal.x
                : (vSize.y >= vSize.z) ? vLocal.y : vLocal.z;
    float midStress = vStressNeg.w * max(0.0, 1.0 - along * along);
    float localStress = max(max(faceStress, midStress), dmg);
    base = heatColour(localStress);
    if (dmg > 0.01) {
      float crack = smoothstep(0.35, 0.95, abs(sin(dot(vLocal * vSize, vec3(19.0, 23.0, 17.0)))));
      base *= mix(1.0, 0.65, dmg * crack);
    }
    ```
    `heatColour(localStress)` maps `t = sqrt(clamp(localStress, 0.0, 1.0)) * 4.0` linearly
    between `(0.16, 0.28, 0.62)`, `(0.45, 0.68, 0.82)`, `(0.98, 0.90, 0.60)`,
    `(0.96, 0.55, 0.25)` and `(0.78, 0.10, 0.12)`.
  - When `vStressNeg.x < 0.0` (normal view), keep `base = vColour.rgb`, and when
    `dmg > 0.01` darken damaged masonry and beams with deterministic fracture shading:
    ```glsl
    float f1 = abs(sin(dot(vLocal * vSize, vec3(17.0, 29.0, 13.0))));
    float f2 = abs(sin(dot(vLocal * vSize, vec3(31.0, 11.0, 23.0))));
    float crack = smoothstep(0.65, 0.98, max(f1, f2));
    base *= mix(1.0, 0.58, dmg * 0.45 + dmg * crack * 0.55);
    ```
- **View.** Half the height is 0.62 over the aspect ratio, kept between 0.42 and 0.85, as a
  tangent.
- **Mesh.** A cube, then a ball of 12 rings and 18 sides, with the sine and cosine below.

The programs that run on the graphics card are in `web/shaders.js`. GLSL is a language of
its own, so all graphics modules share them.

## Sine, cosine and arctangent

C libraries differ in the last bit, so each Wasm version works these out itself in
32-bit floats and in the order written. JavaScript uses `Math`.

**Sine and cosine of x.** With k the whole number at or below `0.63661977x + 0.5`, take
`r = (x - 1.5707964k) + 4.371139e-8 * k` and `s = r^2`. Let q be k for the sine or k + 1
for the cosine, modulo 4. If q is odd the value is
`1 + s(-0.5 + s(0.041666638 - 0.0013888378s))`; if even it is
`r + rs(-0.16666667 + s(0.008333331 - 0.00019840874s))`. Change the sign if q is 2 or 3.

**Arctangent of y over x.** With a the smaller of `|x|` and `|y|` over the larger and
`s = a^2`, take
`r = a(0.999866 + s(-0.3302995 + s(0.180141 + s(-0.085133 + 0.0208351s))))`. If `|y|` is
the larger, use `1.5707964 - r`. Then, if x is below 0, use `3.1415927` minus that. Change
the sign if y is below 0. If both are 0 the answer is 0.
