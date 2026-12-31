# What every implementation does

The game has three parts, and each is a WebAssembly file of its own: `game`, `physics`
and `graphics`. Any choice for one part works with any choice for the others. This page is
the specification. `tools/conformance.mjs` checks it.

| Part | Must agree to the last bit | Goes its own way |
| --- | --- | --- |
| Game | Blood, C++ and Rust | |
| Physics | Blood, C++ and Rust | Box3D |
| Graphics | Blood, C++ and Rust | JavaScript |

Every module has its own memory. `web/load.js` joins them and copies the records that pass
between them, so every mix pays the same toll. All numbers are 32-bit floats or integers;
`h` is the 64-bit handle from the module's `_new` function. Pointers are into the memory of
the module that makes or receives the call. Lengths, unless noted, count records.

## The game

### Functions it offers

| Function | Job |
| --- | --- |
| `game_new() -> h` | An empty game |
| `game_start(h, level, free_play)` | Builds a level |
| `game_rules(h)` | One tick of the rules below. Call it after each `phys_step` |
| `game_draw(h, stress)` | Lists what is in view and calls `gfx_frame` once. Changes nothing in the game |
| `game_turn(h, dx, dy)` | Turns the cannon, in radians |
| `game_aim_at(h, x, y, z)` | Aims so that the shot passes through a point |
| `game_pick(h, shot)` | Chooses what to fire |
| `game_fire(h) -> i32` | 1 if a shot left the cannon |
| `game_read(h, what) -> f32` | One value for the page; the list is in `web/load.js` |

### Functions it needs

Everything under [Physics](#physics), without the handle, plus:

| Function | Data |
| --- | --- |
| `gfx_frame(things, count, camera)` | `count` things of 14 floats, and a camera of 6: eye, then direction |
| `snd_play(sound, energy, x, y, z)` | Something to hear, how hard in joules, and where |

A thing is: position (3), turn as a quaternion (4), half size (3), shade, shape (0 box,
1 ball), look, stress. Looks are 0 ground, 1 timber, 2 brick, 3 stone, 4 glass, 5 metal,
6 dummy, 7 shot, 8 cart. Stress runs from 0 to 1, or is −1 to keep the thing's own colour.
The list is the ground, the cannon, then every live part in slot order.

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

### Shots

| Number | Shot | Speed | Radius | Density | Cracks masonry within |
| ---: | --- | ---: | ---: | ---: | ---: |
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
- **Crushing.** A pane whose load passes 5 kN shatters into six shards. A brick breaks in
  two at 150 kN.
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
  broke. For a knock, a bouncy ball wins over stone, and stone over timber; anything else is
  ground.
- **Order of one tick.** Read poses, make sounds, take hits, take crushed parts, burn fuses,
  read poses, recoil, reload, score, phase, landing ring. The order of floating-point sums
  matters too.

## Physics

Parts are numbered from 0 in the order they are made, and numbers are never used again.
There is room for 12,000 parts and 24,000 joints. −1 stands for the ground, which is flat
at height 0 and reaches 150 m each way.

| Function | Job |
| --- | --- |
| `phys_new() -> h` | An empty world |
| `phys_reset(h)` | Empties it again |
| `phys_hold(h, on)` | While on, no joint gives way and nothing is reported as crushed |
| `phys_box(h, x, y, z, qx, qy, qz, qw, hx, hy, hz, density, friction, strength) -> i32` | A box. Stops the program if there is no room |
| `phys_chunk(h, from, ox, oy, oz, hx, hy, hz, density) -> i32` | A box placed relative to a live part and moving with it. −1 if there is no room |
| `phys_ball(h, x, y, z, vx, vy, vz, radius, density, bounce) -> i32` | A shot. −1 if there is no room |
| `phys_remove(h, part)` | Takes a part away, with its joints |
| `phys_weld(h, a, b, x, y, z, force, torque, turn)` | A joint that breaks past either limit. `turn` is 0 for a stiff joint, or the frequency in Hz of a critically damped spring that lets it turn |
| `phys_limb(h, a, b, x, y, z, force, torque, bend, figure)` | A stiff joint that goes limp, with every other joint of the same figure, when one is overloaded. It then bends up to `bend` radians and breaks at eight times `force` |
| `phys_blast(h, x, y, z, radius, impulse)` | A push away from a point; see below |
| `phys_step(h)` | 1/60 second |
| `phys_awake(h) -> i32` | How many parts are moving |
| `phys_broken(h) -> i32` | How many joints have broken since the reset |

These answer with a count, and hand over their records through one call to
`phys_out(ptr, floats)`:

| Function | Records |
| --- | --- |
| `phys_hits(h)` | Each shot that met something at 1 m/s or more in the last step: place (3), speed, the shot, 1 for a part or 0 for the ground |
| `phys_knocks(h, count)` | The hardest `count` meetings of the last step, hardest first: place (3), energy in joules, part, other part or −1 |
| `phys_snapped(h)` | How many joints broke in the last step; one place (3) |
| `phys_crushed(h)` | Parts whose load is above their strength |
| `phys_poses(h)` | Place (3) and turn (4) of every part. One that is gone keeps its last pose |
| `phys_stress(h)` | For every part, the larger of its contact load over its strength and its worst joint load over its limit |
| `phys_ray(h, ax, ay, az, bx, by, bz)` | 1 and the first place (3) a line meets, or 0 |

Rules that hold for every engine:

- Joined parts do not collide with each other. The load on a part is half the push from all
  its contacts, because what presses on one side is held up by the other.
- Joints rated under 10 kN are held at 20 Hz and the rest at 50 Hz, with a damping ratio of 5.
  Stiffer than that, a large building slowly shakes itself apart.
- A box is never easier to turn about one axis than half its hardest axis. Otherwise a long
  board, fixed by its edge, does the same.
- A blast gives each part a speed of `impulse` times the area it shows to the blast, over its
  mass, up to 18 m/s. It fades from full at `radius` from the part's surface to nothing at
  1.5 times that.
- A fast ball does not pass through the thinnest pane.
- A part that falls below −20 m is removed. Parts that have been still for half a second
  sleep, and cost nothing.

### Our own engines

Blood, C++ and Rust use one method, so that they agree. It is the method Box3D uses, written
for one number at a time: every joint and contact is a stiff, heavily damped spring, solved
one after another, starting from the last step's answers.

One step:

1. **List** the parts that are awake, by number. If there are none, stop.
2. **Find contacts.** Sort parts into 1.25 m cells of a grid that repeats every 32 × 16 × 32
   cells. Each awake part meets the ground first, then the parts in its cells: by height,
   then z, then x, then number. A pair is looked at once, from whichever is earlier in the
   list. Touching a sleeping part wakes everything that went to sleep with it.
3. **Prepare** joints in the order they were made.
4. **Four times:** apply drag and gravity; apply the last answers; solve joints, then
   contacts; move; solve joints, then contacts, without the springs.
5. **Bounce** whatever met at 1 m/s or more.
6. **Report** loads and meetings, turn and move the parts, and note which are still.
7. **Break** overloaded joints, put still groups to sleep, and remove what fell off.

Two boxes touch across a face where they can, at up to four points, or along two edges.
Friction acts once for each contact, in the middle. A ball meets a box along the path of its
coming step, which is what stops it passing through a pane.

| Constant | Value |
| --- | --- |
| Gravity | 10 m/s² |
| Parts count as touching within | 0.008 m |
| Contact springs | 30 Hz, damping ratio 10 |
| Limp joints | 1 Hz, damping ratio 1, with a hard stop at `bend` |
| Overlapping parts move apart at up to | 3 m/s |
| Drag on speed and on spin | 0.05 and 0.6 a second |
| Fastest spin | 47 radians a second |
| Rolling resistance of a ball | 0.05 of its radius |
| A contact point is the same one as last step within | 0.05 m |
| A part is still below | 0.05 m/s, for its fastest corner |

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
| `gfx_frame(h, count, width, height)` | Asks for its input with `gfx_in(ptr, floats)`, then draws. The input is eye, direction, sky and paint, 3 floats each, then `count` things |
| `gfx_place(h, x, y, z)` | Answers through `gfx_out(ptr, floats)` |

It calls WebGL 2 through functions named after WebGL's own, such as `gl_draw_arrays_instanced`.
They are listed in `loadGraphics` in `web/load.js`. Shaders, textures and other objects are
numbers there.

- **Order.** A shadow pass from the sun with everything but glass: boxes out of view, boxes
  in view, then balls the same way. Then the solid things in view, then the panes in view,
  farthest first; of two equally far, the lower number first.
- **Shadows.** 2,048 × 2,048 over a square 68 m wide. The sun is towards (0.45, 0.75, 0.5).
- **Colour.** A tint for each look, times the thing's shade. A shot takes 0.15 of its shade
  plus 0.85 of the paint colour. A thing with a stress of 0 or more takes a colour from blue
  to red by the square root of it.
- **View.** Half the height is 0.62 over the aspect ratio, kept between 0.42 and 0.85, as a
  tangent.
- **Mesh.** A cube, then a ball of 12 rings and 18 sides, with the sine and cosine below.

The programs that run on the graphics card are in `web/shaders.js`. GLSL is a language of its
own, so all graphics modules share them.

## Sine, cosine and arctangent

C libraries differ in the last bit, so each language works these out itself, in 32-bit floats and in the order written.

**Sine and cosine of x.** With k the whole number at or below 0.63661977x + 0.5, take
r = (x − 1.5707964k) + 4.371139×10⁻⁸k and s = r². Let q be k for the sine or k + 1 for the
cosine, modulo 4. If q is odd the value is
1 + s(−0.5 + s(0.041666638 − 0.0013888378s)); if even it is
r + rs(−0.16666667 + s(0.008333331 − 0.00019840874s)). Change the sign if q is 2 or 3.

**Arctangent of y over x.** With a the smaller of |x| and |y| over the larger and s = a²,
take r = a(0.999866 + s(−0.3302995 + s(0.180141 + s(−0.085133 + 0.0208351s)))). If |y| is
the larger, use 1.5707964 − r. Then, if x is below 0, use 3.1415927 minus that. Change the
sign if y is below 0. If both are 0 the answer is 0.
