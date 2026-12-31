# Bombard design

**Status:** proposed, waiting for Ken's approval. Do not build from it before then.

Each part says who decided it. **Ken** marks what Ken asked for or chose. Everything
else is a proposal that Ken can change.

## In short

You stand behind a small cannon. Across a field are houses, towers and bridges made of
timber, stone and glass. You get a few shots to bring down as much as you can. Each
level you beat unlocks something sillier to fire. A try takes under a minute, and a
restart is instant.

Finding the weak spot matters more than hitting hard, and the collapse is always real
physics, never an animation.

## Why build it

- It is a fun way to kill a few minutes and play with real physics. (**Ken**)
- It is a way to learn what building a small game is like in Blood, with our own
  renderer, instead of using Godot or Three.js. (**Ken**)

### It works if

- A new player fires within ten seconds of the page opening, without instructions.
- Timber, stone and glass each fall in a way you can recognise.
- The same game runs in phone and desktop browsers. (**Ken**)
- The rules and the drawing are written in Blood and are pleasant to read.

### It fails if

- A level needs one exact shot, or falls to careless firing.
- You spend longer waiting than aiming and watching.
- A collapse is faked or scripted.
- It stutters on the phone it is tested on.

### Not in the first version

Enemies or anything that fires back, other players, accounts, online scores, a level
editor, app store releases, adverts, tracking and WebGPU.

## How a try works

1. **Look.** The page opens straight on the next unbeaten level. There is no menu first.
2. **Aim.** Drag anywhere. A ring shows where the shot lands.
3. **Fire.** Every shot of one kind leaves at the same speed, so the ring stays honest.
   The cannon reloads in one second; you do not have to wait for the dust to settle.
4. **Watch.** A bar shows how much has fallen, with marks for one, two and three stars.
5. **Finish.** The try ends when the shots are gone and things stop moving, or six
   seconds after the last shot lands. Reaching the first star beats the level. You can
   keep firing any shots you have left to earn more.
6. **Again or next.** Both are one tap, and "again" is always available.

```
┌──────────────────────┐
│ ≡        ▓▓▓▓░★░░★░★ │  level list, how much has fallen
│                      │
│    ▟█▙               │
│    ███    ╦══╦══╦    │
│    ███  ◯ ║  ║  ║    │  the ring marks the landing point
│──────────────────────│
│          ▟▙          │
│          ██          │
│  ↺      ▐██▌         │
│ [●][◍][✹]     ( FIRE )│  restart, shot picker, fire
└──────────────────────┘
```

On a desktop, the mouse or arrow keys aim, Space fires, number keys pick a shot and R
restarts. The game works in portrait and landscape.

### Scoring

"Fallen" compares the level now with the level before the first shot. Add up the mass of
each part times the height of its centre; the score is the share of that total that has
gone. Stone that cracks away counts as fallen. A complete collapse reads about 90%,
because rubble still has some height.

Stars start at 50%, 70% and 85%, and each level may adjust them. In tests on the stone
tower, with three shots and slightly wobbly aim, twelve tries each gave:

| Plan, with iron balls unless it says otherwise | How much fell | What it teaches |
| --- | --- | --- |
| Three shots at one spot | 2 to 4% | Force alone does not work |
| Across the top | 4 to 27% | Nor does chipping at the top |
| Across the middle | 60 to 72% every time | A safe star or two |
| Across the base | 83 to 89% in eight tries, 3 to 4% in four | A gamble for the third star |
| Two iron balls at the base, then a boulder | 87 to 91% in eleven tries, 13% in one | Combine shots: open the wall, then shove |
| Three boulders at the base | 0 to 3% every time | Weight is no use until the stone is cracked |
| One corner of the base | Tower and part of the bridge in eight tries, 2 to 4% in four | Drop one thing onto another |

### Free play

Any beaten level can be opened with unlimited shots, everything you have unlocked and no
score. This is the "play around with real physics" part. (**Ken**)

## Materials

Timber and stone are **Ken's**, along with "some other things". Glass is the proposed
third material.

| Material | How it fails | Used for |
| --- | --- | --- |
| Timber | Joints snap when overloaded, and each post can snap in the middle | House frames, bridges, floors, gates |
| Stone | Blocks near a hard hit crack into rubble; the rest only slide and topple | Towers, walls, bridge piers |
| Glass | A pane shatters at any solid knock, including falling debris | Glasshouses, windows |

Thatch and iron chain are good later additions.

## Shots

Unlocking fun things to fire is **Ken's**. The list and numbers are starting points to
tune by playing.

| Shot | How you get it | Weight and speed | Cracks stone within | What it is for |
| --- | --- | --- | ---: | --- |
| Iron ball | From the start | 1.3 t, 45 m/s | 2 m | Opening a hole in stone |
| Boulder | From the start | 4 t, 35 m/s | 1.2 m | Shoving what is already weak |
| Chain shot | Beat level 1 | Two 460 kg balls on a 2 m chain, 40 m/s | 0.8 m | Spins, and sweeps away bridge legs and posts |
| Bomb | Beat level 2 | 200 kg, 35 m/s | 2.5 m | Goes off 1.5 seconds after it first touches something |
| Bouncy ball | Beat level 3 | 2 m wide, 800 kg, 35 m/s | None | Keeps bouncing through light things |
| Piano | Beat level 4 | 1.5 t, 28 m/s | 0.8 m | Tumbles, then breaks into pieces with a terrible chord |
| Implosion bomb | Beat level 5 | 200 kg, 35 m/s | 1.5 m | Pulls everything within 6 m inwards for just over half a second |

A try gives a fixed number of shots. Iron balls and boulders can fill any of them. Each
unlocked shot can be used once per try, so bombs do not become the answer to everything.

Each level is balanced for the shots a player has on first reaching it. Going back later
with better ones is meant to be easier: that is the reward.

## Levels

Six levels, each one small scene:

| | Level | Materials | Shots | Idea |
| ---: | --- | --- | ---: | --- |
| 1 | Cottage | Timber | 3 | Learn to aim; a post matters more than a wall |
| 2 | Footbridge | Timber | 2 | Take out the legs |
| 3 | Watchtower | Stone | 3 | Spread the damage; safe middle or risky base |
| 4 | Glasshouse | Glass, timber | 2 | Start a chain reaction |
| 5 | Mill and tower | Stone, timber | 3 | Beat it by dropping the mill; earn three stars by toppling the tower onto it |
| 6 | Castle gate | All three | 5 | Two short towers, a wall, a gate and a bridge |

The castle's towers are 12 rows high instead of the watchtower's 20, so the whole scene
fits the limit on parts below.

Every level must pass a repeatable check that runs without a screen. It uses only the
shots a player has on first reaching the level, and plays each plan twelve times. Each
time, it moves every aim point by up to 35 cm and every shot's timing by up to 0.2
seconds, the same amounts as the tests above. On a phone, 35 cm at the target is about six
points of finger movement; adjust it once real players can be measured.

- The level stands still on its own before the first shot.
- The intended plan reaches the first star in at least ten of twelve tries.
- A named careless plan reaches it in no more than two, with iron balls or with boulders.
  On the watchtower, that is firing every shot at one spot.
- A named three-star plan works in at least four, so a gamble can pay off.
- No single iron ball or boulder reaches three stars.

## Look, sound and feel

- **Look:** a small toy diorama. Flat-shaded shapes, a low warm sun, long shadows, one
  clear colour family for each material and no image textures. Before this work starts,
  Ken picks from two or three coloured pictures of the same scene.
- **Feel:** the cannon kicks, the view shakes a little, dust rises where things land, and
  a big collapse briefly runs in slow motion.
- **Sound:** a deep boom, cracking timber, thudding stone and breaking glass, made in code
  rather than downloaded. There is a mute button.
- **Comfort:** "reduce motion" on the device turns off shake and slow motion. Buttons are
  at least 44 points tall. Nothing depends on colour alone, and nothing flashes.

## How it is built

### Approaches considered

| | Upside | Catch |
| --- | --- | --- |
| **Blood with Box3D**, chosen by **Ken** on 31 December 2026 | A new language and our own renderer, on physics that already works | Blood changes weekly |
| C++ with Box3D | Mature tools; carries over to other engines | Less novel |
| Blood only | Teaches how physics engines work | Stable stacks are the hardest part, and the whole game rests on them |

The [phone test](research.md#blood-drawing-in-a-browser-31-december-2026) shows the chosen
approach working in two desktop browser engines. If Blood becomes a blocker, the physics
wrapper, the shaders and the page can move to C++.

### Parts

| Part | Written in | Job | Must not |
| --- | --- | --- | --- |
| Rules | Blood | Levels, shots, cracking, scoring, unlocks | Draw anything |
| Drawing | Blood | Camera, shaders, what to draw each frame | Change the game |
| Physics | C, a thin layer over Box3D | Make bodies and joints, step, report hits, and check every joint for overload, because Box3D misses some | Decide any game rule |
| Page | JavaScript | Touches, keys, WebGL calls, sound output, saving, the clock, buttons | Know any game rule |

The rules can then run without a screen, which is what the level check uses.

- **Pinned tools:** Blood 0.0.28, Box3D commit `804557e` and Emscripten 5.0.7. One setup
  command fetches them and verifies their checksums. Upgrade only on purpose, in a commit
  of its own that passes every check.
- **Time:** physics always advances in steps of 1/60 of a second, at most three per frame.
  A slow phone runs the game slower instead of skipping. The same shots at the same steps
  give exactly the same result, which makes level checks repeatable.
- **Drawing:** WebGL 2, one draw call per shape type, one shadow map, and at most two
  canvas pixels per screen point.
- **Loading:** stone settles before the level appears, because a new tower sinks about 5 cm.
- **Saving:** stars, unlocks and the mute setting stay in the browser. Nothing is sent
  anywhere.

### Limits

| | Limit |
| --- | --- |
| Download | 1 MB compressed; the phone test is 0.22 MB |
| Parts in a level at the start | 700, provisional until a phone has run the test |
| Small rubble | 400 pieces; the oldest resting pieces fade first |
| Speed on the test phone | 95% of frames on time, and no physics frame over 10 ms |

The phone test runs scenes of 411, 731 and 1,691 parts. If the 731 scene meets the speed
line on Ken's phone, the limit of 700 stands, and a pass at 1,691 leaves room to grow. If
only 411 passes, the limit becomes 400 and levels 5 and 6 are redrawn to fit. If none
passes, stone blocks get larger and fewer, and the test runs again before stage 1.

The game needs WebGL 2 and WebAssembly SIMD, so iPhones need iOS 16.4 or later.

### When something goes wrong

- **Unsupported browser:** say so in one sentence, with what is needed.
- **Graphics context lost:** rebuild it and restart the level.
- **Crash in the game:** stop, say so and offer a restart. Never carry on in a broken state.
- **Unreadable save:** start fresh.
- **No sound:** play on silently.

## Checking it

- **Rules and maths:** Blood's own tests.
- **Levels:** the twelve-try check above, using the real physics.
- **Browsers:** load, aim, fire and restart in Chromium and WebKit, including a frame drawn
  straight after a shot. That case crashes the phone test if the new ball has no position.
- **Phone:** Ken plays each stage on a real phone. A desktop result does not stand in for it.

## Order of work

Each stage ends with something to play.

0. **The phone test on Ken's phone.** It sets the limit on parts and shows whether aiming
   feels good. The test's ring is only right for things 23.5 m away; in the game, it
   follows the shot's real path to the first thing it meets. If fixed power feels wrong,
   the first alternative is holding Fire to charge, with the ring moving as the charge
   builds. Settle this before building stage 1's controls. The rules and the level check
   do not depend on it and can start first.
1. **One real level.** The watchtower in grey, with the iron ball and boulder, aiming,
   firing, scoring, stars and restart, plus the level check.
2. **The shot.** Recoil, weight, dust and shake, until firing at nothing is fun.
3. **The game.** Cottage and footbridge, the chain shot and bomb, unlocking, saving and
   free play.
4. **The look.** Ken picks from the pictures; then colour, light and shadow.
5. **Sound.**
6. **The rest.** Glass, levels 4 to 6 and the remaining shots.

The phone test stays a throwaway. Stage 1 may start from its physics wrapper and shaders,
once they are cleaned up and reviewed; the rest is written fresh.

## Still open

| Question | Settled by |
| --- | --- |
| How many parts can a level have? | The phone test on Ken's phone |
| Does aiming with a ring and fixed power feel good? | Ken playing the phone test |
| Which look? | Ken, from pictures in stage 4 |
| Is "Bombard" the real name? | Ken, any time before it is published |
| Where is it published, if anywhere? | Ken; it builds to plain files that any web host can serve |

## Left to the builder

File layout, names, exact masses and joint strengths, camera distance per level, how dust
and glass are drawn, how sounds are made, and the wording of short messages. The checks
above decide whether a choice is good enough.
