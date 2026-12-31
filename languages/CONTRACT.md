# What every implementation does

The game has three parts, and each is a WebAssembly file of its own: `game`, `physics`
and `graphics`. Any choice for one part works with any choice for the others. This page is
the specification. `tools/conformance.mjs` checks it.

| Part | Must agree to the last bit | Goes its own way |
| --- | --- | --- |
| Game | Blood, C++ and Rust | |
| Physics | Blood, C++ and Rust | |
| Graphics | Blood, C++ and Rust | JavaScript |

Every module has its own memory. `web/load.js` joins them and copies the records that pass
between them, so every mix pays the same toll. All numbers are 32-bit floats or integers;
`h` is the 64-bit handle from the module's `_new` function. Pointers are into the memory of
the module that makes or receives the call. Lengths, unless noted, count records.

Every module keeps all mutable state inside the instance behind `h` and uses no shared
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
| `game_move(h, forward, right)` | Moves the cannon and camera for one tick along the ground plane |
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

Any other index returns `0`.

### Functions it needs

Everything under [Physics](#physics), without the handle, plus:

| Function | Data |
| --- | --- |
| `gfx_frame(things, count, camera)` | `count` things of 19 floats, and a camera of 6: eye, then direction |
| `snd_play(sound, energy, x, y, z)` | Something to hear, how hard in joules, and where |

A thing is 19 floats:

| Offsets | Field | Meaning |
| --- | --- | --- |
| 0..2 | `at` | World position `(x, y, z)` |
| 3..6 | `turn` | Orientation quaternion `(qx, qy, qz, qw)` |
| 7..9 | `half` | Half extents `(hx, hy, hz)` (radius repeated for a ball) |
| 10 | `shade` | Material shade multiplier |
| 11 | `shape` | `0` box, `1` ball |
| 12 | `look` | `0` ground, `1` timber, `2` brick, `3` stone, `4` glass, `5` metal, `6` dummy, `7` shot, `8` cart |
| 13..15 | `stress_neg` | Local surface stress on the `-X, -Y, -Z` faces, or `(-1, -1, -1)` to keep the thing's own colour |
| 16..18 | `stress_pos` | Local surface stress on the `+X, +Y, +Z` faces, or `(-1, -1, -1)` to keep the thing's own colour |

The list is the ground, the five parts of the cannon, then every live part in slot order.
Ground and cannon always send `(-1, -1, -1)` for both `stress_neg` and `stress_pos`. When
`game_draw` is called with `stress == 0`, every live part also sends `(-1, -1, -1)`. When
`stress != 0`, `game_draw` calls `phys_stress` and copies each live part's six face
stresses verbatim into `stress_neg` and `stress_pos`.

### Camera and player movement

- **Initial state.** `game_start` resets `eye` to `(0, 2.5, 30)`, `yaw` to `0`, `pitch` to
  `0.06`, and `kick` to `0`.
- **Turning (`game_turn(h, dx, dy)`).** Adds `dx` to `yaw`, then wraps `yaw` into
  `[-3.1415927, 3.1415927]` by subtracting `6.2831853` while `yaw > 3.1415927` and adding
  `6.2831853` while `yaw < -3.1415927`. Adds `dy` to `pitch` and clamps `pitch` to
  `[-0.08, 0.75]`. Recomputes the landing ring.
- **Moving (`game_move(h, forward, right)`).** Works in any phase. Moves `eye` across the
  ground plane (`eye.y` stays `2.5`) at `12 m/s`, which is `0.2 m` per 1/60 s tick at full
  input. Exact f32 order:
  1. `len_sq = forward * forward + right * right`. If `len_sq == 0`, return without moving.
  2. `scale = len_sq > 1.0 ? 1.0 / sqrt(len_sq) : 1.0`.
  3. `step = 0.2 * scale`, `f = forward * step`, `r = right * step`.
  4. `sy = sine(yaw)`, `cy = cosine(yaw)`.
  5. `eye.x = clamp((eye.x + sy * f) + cy * r, -60.0, 60.0)`.
  6. `eye.z = clamp((eye.z - cy * f) + sy * r, -60.0, 60.0)`.
  7. Recompute the landing ring.
- **Aiming and firing from `eye`.**
  - `aim_dir = (sine(yaw) * cosine(pitch), sine(pitch), -cosine(yaw) * cosine(pitch))`.
  - `barrel_base = (eye.x + sine(yaw) * 2.4, eye.y - 1.4, eye.z - cosine(yaw) * 2.4)`.
  - `muzzle = barrel_base + aim_dir * 2.2`.
  - `game_aim_at(h, x, y, z)` sets `yaw = arctangent(x - eye.x, eye.z - z)`, refines
    `pitch` four times from `muzzle`, and recomputes the landing ring.
  - `game_fire` launches from `muzzle` along `aim_dir` using the current `eye`, `yaw` and
    `pitch`.
- **Camera and cannon rendering.** `game_draw` places the cannon around `barrel_base`
  using `yaw`, `pitch` and `kick`, and places the camera at
  `cam_eye = (eye.x - sine(yaw) * (kick * 0.12), eye.y + kick * 0.04, eye.z + cosine(yaw) * (kick * 0.12))`,
  looking at `unit(flight(23.5 / (speed * cosine(pitch))) - cam_eye)`.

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

Any other number is the siege. The manors are brick walls with mortar joints, glass
windows, floors of boards on girders and posts, and a flat roof with a parapet.

### Materials

| Material | Density (kg/m³) | Friction | Strength (N) | Shade | Look |
| --- | ---: | ---: | ---: | ---: | --- |
| Timber | 600 | 0.5 | 200,000 | 0.62 | Timber |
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

Any other number is the iron ball.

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
  `(slot, split_along)` for awake live parts whose contact load passes their strength.
  `split_along` is in `[-0.6, 0.6]` along the part's longest local axis (`0` if
  `hx >= hy && hx >= hz`, else `1` if `hy >= hz`, else `2`). For each live record in order:
  - **Glass** (5 kN): shatters into six shards (`2 x 3 x 1` if `hx > hz`, else `1 x 3 x 2`),
    and plays one `Sound::Glass` with energy `3000 * panes` at the last shattered pane.
  - **Brick** (150 kN): splits into two deterministic child rubble pieces at `split_along`
    along its longest local axis, incrementing `cracked`.
  - **Timber** (200 kN): if its longest half-extent is at least `0.4 m`, splits into two
    deterministic child rubble pieces (with `Look::Timber`) at `split_along` along its
    longest local axis, and plays one `Sound::Snap` with energy `5000 * split_beams` at the
    last split beam (after glass sound, if any).
  - **Exact `split_at(slot, axis, t)` f32 math:** let `H = part.half[axis]`,
    `h0 = 0.5 * (1.0 + t) * H`, `o0 = 0.5 * (t - 1.0) * H`,
    `h1 = 0.5 * (1.0 - t) * H`, `o1 = 0.5 * (t + 1.0) * H`. For child `k` in `0, 1`,
    build `offset` as zero except `offset[axis] = o_k`, `half_k` as `part.half` except
    `half_k[axis] = h_k`, and `small = half_k * 0.96`. Call
    `phys_chunk(slot, offset.x, offset.y, offset.z, small.x, small.y, small.z, density)`.
    If the returned slot is non-negative, append a `Rubble` part with `half = small`,
    `mass = 8.0 * small.x * small.y * small.z * density`, `shade = part.shade`, and
    `look = part.look`. Then call `phys_remove(slot)` and mark `parts[slot].live = false`.
    Child rubble pieces have `Material::Rubble`, so they never split again and stay within
    the 12,000-part cap.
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
| `phys_chunk(h, from, ox, oy, oz, hx, hy, hz, density) -> i32` | A box placed relative to a live part and moving with it. `-1` if there is no room |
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
| `phys_crushed(h)` | 2 | Up to 256 awake live parts whose load is above their strength: `slot`, `split_along` in `[-0.6, 0.6]` |
| `phys_poses(h)` | 7 | Place (3) and turn (4) of every part. One that is gone keeps its last pose |
| `phys_stress(h)` | 6 | Local surface stress on the six faces of every part in order `[-X, -Y, -Z, +X, +Y, +Z]`. Dead parts output six zeros. At 12,000 parts this buffer is 288 KB |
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

Blood, C++ and Rust use one scalar soft-constraint solver, so that they agree to the last
bit. Every joint and contact is a stiff, damped spring solved sequentially with warm
starting across **6 substeps** per 1/60 s step (`kSub = 1 / 360`, `kPerSub = 360`).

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
3. **Prepare** joints in the order they were made.
4. **Six times:** apply linear drag, angular drag, gravity and spin cap; warm start joints
   then contacts; solve joints (biased), then contacts (biased); integrate `shift.move` and
   `shift.turn` by `kSub`; solve joints (unbiased), then contacts (unbiased); accumulate
   `p.total += p.row.impulse` on every contact point.
5. **Bounce** whatever met at 1 m/s or more.
6. **Finish contacts and poses.**
   - For every awake part, zero `load`, `strain`, `face_load[6]`, `face_strain[6]`,
     `peak_force` and `peak_along`. Sleeping parts keep their previous values.
   - For each `ContactRow c` in contact order:
     - Sum `pressed = sum(p.total)` across its `c.count` points and compute
       `share = 1.0 / float(c.count)` and `mid_b = sum(c.place[i] * share)`.
     - Compute `force = pressed * (1.0 / kStep)` and `mid_w = b.at + b.axes * mid_b`.
     - Add `pressed * (0.5 / kStep)` to `a.load` and `b.load`.
     - Deposit local contact face load and update peak contact point on `a` (if `c.a > 0`,
       with `out_world = c.normal`, `lp = to_local(a.axes, mid_w - a.at)`) and on `b` (with
       `out_world = -c.normal`, `lp = mid_b`):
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
7. **Check joints, deposit interface stress, sleep and cull.**
   - When a joint is created by `phys_weld` or `phys_limb`, compute `b`'s local inward
     interface normal `normal_b` from `at_b = to_local(b.axes, at - b.at)`:
     ```text
     ux = |at_b.x| / max(b.half.x, 1e-4)
     uy = |at_b.y| / max(b.half.y, 1e-4)
     uz = |at_b.z| / max(b.half.z, 1e-4)
     if uy >= ux && uy >= uz: normal_b = (0, at_b.y < 0 ? 1 : -1, 0)
     else if ux >= uz:        normal_b = (at_b.x < 0 ? 1 : -1, 0, 0)
     else:                    normal_b = (0, 0, at_b.z < 0 ? 1 : -1)
     ```
   - For each active `JointRow r` in creation order, save `r.push`, `r.twist`, `r.stop`
     back to `j`, then decompose the interface force on `b` into tension, shear,
     compression and bending:
     ```text
     f           = r.push * kPerSub
     n           = b.axes * j.normal_b
     f_n         = dot(f, n)
     compression = max(f_n, 0.0)
     tension     = max(-f_n, 0.0)
     shear       = length(f - n * f_n)
     force_limit = j.limp ? j.force * 8.0 : j.force
     pull        = max(max(tension / force_limit, shear / (force_limit * 0.85)),
                       compression / (force_limit * 1.25))
     bend        = j.limp ? 0.0 : length(r.twist) * kPerSub / j.torque
     part        = max(pull, bend)
     ```
   - If `held`, clamp `part = min(part, 1.0)`. Otherwise if `part >= 1.0`:
     - If `j.figure >= 0 && !j.limp`, queue `j.figure` to go limp.
     - Else break the joint (`snapped_at = b.at + b.axes * j.at_b`, `snapped++`, `broken++`,
       `j.force = 0`) and skip stress deposit. Mortar beds and welds break before the
       bodies themselves crush.
   - For every surviving joint, deposit `part` onto `bodies[j.a]` (if `j.a > 0`, using
     `j.at_a`) and `bodies[j.b]` (using `j.at_b`):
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
     ```
   - Erase broken joints, mark queued limp figures, put still islands to sleep, and remove
     any part with `at.y < -20`.
- **`phys_stress(h)` output:** for each part `i` from `1` to `N`, for each face `k` from
  `0` to `5` (`[-X, -Y, -Z, +X, +Y, +Z]`): if `!b.live`, emit `0.0`; else emit
  `max(b.strength > 0 ? b.face_load[k] / b.strength : 0.0, b.face_strain[k])`.

Two boxes touch across a face where they can, at up to four points, or along two edges.
Friction acts once for each contact, in the middle. A ball meets a box along the path of
its coming step, which is what stops it passing through a pane.

| Constant | Value |
| --- | --- |
| Step and substeps | 1/60 s, 6 substeps (`kSub = 1/360 s`, `kPerSub = 360`) |
| Gravity | 10 m/s² |
| Parts count as touching within | 0.008 m |
| Contact springs | 60 Hz, damping ratio 5.0 |
| Strong joints (`force >= 10 kN`) | 75 Hz, damping ratio 4.0 |
| Weak joints (`force < 10 kN`) | 35 Hz, damping ratio 4.0 |
| Limp joints | 1 Hz, damping ratio 1.0, with a hard stop at `bend` |
| Joint interface limits | Tension `1.0 * force`, shear `0.85 * force`, compression `1.25 * force`, bending `1.0 * torque` |
| Overlapping parts move apart at up to | 4.5 m/s |
| Drag on speed and on spin | 0.05 and 1.0 a second |
| Fastest spin | 47 radians a second |
| Rolling resistance of a ball | 0.05 of its radius |
| A contact point is the same one as last step within | 0.05 m |
| A part is still below | 0.06 m/s, for its fastest corner, for 0.5 s |

The order of floating-point sums matters as well, so change the C++ first and compare the
other two with it line by line.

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
| `gfx_frame(h, count, width, height)` | Asks for its input with `gfx_in(ptr, floats)`, then draws. The input is eye, direction, sky and paint, 3 floats each, then `count` things of 19 floats each |
| `gfx_place(h, x, y, z)` | Answers through `gfx_out(ptr, floats)` |

It calls WebGL 2 through functions named after WebGL's own, such as
`gl_draw_arrays_instanced`. They are listed in `loadGraphics` in `web/load.js`. Shaders,
textures and other objects are numbers there.

### Multi-viewport and split-screen readiness

No extra `graphics` ABI functions are needed for 2-to-4 tiled viewports:

- Every graphics module (Blood, C++, Rust and JavaScript) keeps all WebGL handles,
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

Every graphics module (Blood, C++, Rust and JavaScript) builds a 20-float (80-byte)
instance record per drawn thing:

| Location | Offsets (floats / bytes) | Type | Meaning |
| ---: | --- | --- | --- |
| 2 | 0..2 / 0 | `vec3` (`iPos`) | World position |
| 3 | 3..6 / 12 | `vec4` (`iTurn`) | Orientation quaternion |
| 4 | 7..9 / 28 | `vec3` (`iSize`) | Half extents |
| 5 | 10..13 / 40 | `vec4` (`iColour`) | Base material RGBA: tint times shade, or `0.15 * shade + 0.85 * paint` for shots; alpha `0.38` for glass, `1.0` otherwise |
| 6 | 14..16 / 56 | `vec3` (`iStressNeg`) | `-X, -Y, -Z` face stresses copied verbatim from the thing, or `(-1, -1, -1)` |
| 7 | 17..19 / 68 | `vec3` (`iStressPos`) | `+X, +Y, +Z` face stresses copied verbatim from the thing, or `(-1, -1, -1)` |

All six per-instance attributes (`2..7`) are enabled with divisor `1` and stride `80`.

- **Order.** A shadow pass from the sun with everything but glass: boxes out of view, boxes
  in view, then balls the same way. Then the solid things in view, then the panes in view,
  farthest first; of two equally far, the lower number first.
- **Shadows.** 2,048 x 2,048 over a square 68 m wide. The sun is towards `(0.45, 0.75, 0.5)`.
- **Local stress shading (`web/shaders.js`).** The vertex shader forwards `vLocal = aPos`
  (in `[-1, 1]^3`), `vStressNeg = iStressNeg` and `vStressPos = iStressPos`. In the
  fragment shader, when `vStressNeg.x >= 0.0`, the base colour is replaced per fragment by
  interpolating the six face stresses across the body's surface:
  ```glsl
  vec3 u = clamp(vLocal, -1.0, 1.0) * 0.5 + 0.5;
  vec3 s = mix(vStressNeg, vStressPos, u);
  float localStress = max(s.x, max(s.y, s.z));
  ```
  `localStress` is mapped through the five-stop heat scale by
  `t = sqrt(clamp(localStress, 0.0, 1.0)) * 4.0`, interpolating linearly between
  `(0.16, 0.28, 0.62)`, `(0.45, 0.68, 0.82)`, `(0.98, 0.90, 0.60)`, `(0.96, 0.55, 0.25)`
  and `(0.78, 0.10, 0.12)`. When `vStressNeg.x < 0.0`, the fragment uses `vColour.rgb`.
- **View.** Half the height is 0.62 over the aspect ratio, kept between 0.42 and 0.85, as a
  tangent.
- **Mesh.** A cube, then a ball of 12 rings and 18 sides, with the sine and cosine below.

The programs that run on the graphics card are in `web/shaders.js`. GLSL is a language of
its own, so all graphics modules share them.

## Sine, cosine and arctangent

C libraries differ in the last bit, so each language works these out itself, in 32-bit
floats and in the order written.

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
