// Checks bit-exact Wasm replays, independent JavaScript replays and the rules in
// ../CONTRACT.md one at a time. Usage: node tools/conformance.mjs
import { readFile, writeFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { LEVELS, NAMES, PARTS, WASM, PHASE, SHOTS, SOUNDS, THING, loadGame, loadGraphics, loadPhysics } from "../web/load.js";
import { WEAPONS } from "../web/weapons.js";
import { PLAYS } from "../web/plays.js";

const MAX_SLOTS = 12000;
const INST = 22;
const GL_DEPTH_TEST = 0x0B71;
const GL_CULL_FACE = 0x0B44;
const GL_BLEND = 0x0BE2;
const GL_POLYGON_OFFSET_FILL = 0x8037;
const WASD_PLAY = {
    name: "cottage, WASD movement and stress",
    level: 0,
    steps: 360,
    moves: [
        [20, 1, 0, 0.25, 0.02],
        [40, 1, 1, 0, 0],
        [60, 0, 1, 3.2, 0],
        [80, -1, 1, -3.5, 0],
        [100, 1, 0, 0.4, 0],
        [120, 0, -1, -0.3, 0],
    ],
    shots: [
        [160, 0, [-1.5, 1.3, 2]],
        [230, 1, [1.5, 1.3, 2]],
    ],
};
const FLIGHT_PLAY = {
    name: "jump, fly, fire down and land",
    level: 0,
    steps: 300,
    input(game, tick) {
        if (tick === 150) game.jump();
        if (tick === 160 || tick === 210) game.jump(true);
        if (tick >= 160 && tick < 200) game.move(0.5, 0, 1);
        if (tick === 175) game.turn(0.15, -1.2);
    },
    shots: [[200, 0, [0, 1, 2]]],
};
const FORTS = [
    { level: 7, parts: 575, shots: 10, target: [4, 1, 9.8] },
    { level: 8, parts: 449, shots: 6, target: [0, 1, 4.3] },
    { level: 9, parts: 745, shots: 8, target: [-7, 1, 7] },
    { level: 10, parts: 444, shots: 12, target: [6, 1, 8] },
];
const ALL_PLAYS = [...PLAYS, WASD_PLAY, FLIGHT_PLAY, ...FORTS.map(({ level, target }) => ({
    name: LEVELS[level], level, steps: 320, shots: [[160, 0, target], [225, 1, target]],
}))];
const files = {};
const wasm = (name) => (files[name] ??= readFile(new URL(`../dist/${name}.wasm`, import.meta.url)).then((bytes) => WebAssembly.compile(bytes)));
const moduleFor = (part, choice) => choice === "js" ? "js" : wasm(`${part}-${choice}`);
const newPhysics = async (choice) => loadPhysics(await moduleFor("physics", choice));
const nothing = { frame() {} };
const newGame = async (choice, physics, graphics = nothing, play) => loadGame(await moduleFor("game", choice), typeof physics === "string" ? await newPhysics(physics) : physics, graphics, play);

// FNV-1a over the raw bits of everything the game sends out, to be drawn or played.
function recorder() {
    let hash = 0x811c9dc5;
    const add = (n) => (hash = Math.imul(hash ^ n, 0x01000193) >>> 0);
    const floats = (a) => {
        const words = new Uint32Array(a.buffer, a.byteOffset, a.length);
        for (let i = 0; i < words.length; i++) add(words[i]);
        for (const v of a) if (!Number.isFinite(v)) throw new Error("drew a number that is not finite");
    };
    const str = (s) => { add(s.length); for (let i = 0; i < s.length; i++) add(s.charCodeAt(i)); };
    const graphics = { frame: (things, _count, eye, direction) => [things, eye, direction].forEach(floats) };
    const play = (sound, ...numbers) => (add(sound), floats(Float32Array.from(numbers)));
    return { graphics, play, add, floats, str, value: () => hash };
}

function fakeGl(onCall = () => {}, onFloat = () => {}, onStr = () => {}) {
    let next = 0;
    const tag = (op, ...args) => { onCall(op); for (const a of args) onCall(a); };
    const id = (o) => (o ? o.id : 0);
    return {
        VERTEX_SHADER: 0x8B31, FRAGMENT_SHADER: 0x8B30, LINK_STATUS: 0x8B82,
        DEPTH_TEST: GL_DEPTH_TEST, CULL_FACE: GL_CULL_FACE, BLEND: GL_BLEND, POLYGON_OFFSET_FILL: GL_POLYGON_OFFSET_FILL,
        createShader: (type) => ({ type }),
        shaderSource: (s, src) => { s.src = src; onStr(src); },
        compileShader: (s) => tag(1, s.type),
        createProgram: () => ({ id: ++next }),
        attachShader: (p, s) => tag(2, p.id, s.type),
        linkProgram: (p) => tag(3, p.id),
        getProgramParameter: () => true,
        getProgramInfoLog: () => "",
        getUniformLocation: (p, name) => (onStr(name), { id: ++next, prog: p.id, name }),
        createTexture: () => { const o = { id: ++next }; tag(4, o.id); return o; },
        createFramebuffer: () => { const o = { id: ++next }; tag(5, o.id); return o; },
        createBuffer: () => { const o = { id: ++next }; tag(6, o.id); return o; },
        createVertexArray: () => { const o = { id: ++next }; tag(7, o.id); return o; },
        bindTexture: (t, tex) => tag(8, t, id(tex)),
        texStorage2D: (t, l, f, w, h) => tag(9, t, l, f, w, h),
        texParameteri: (t, p, v) => tag(10, t, p, v),
        bindFramebuffer: (t, fb) => tag(11, t, id(fb)),
        framebufferTexture2D: (t, a, tt, tex, l) => tag(12, t, a, tt, id(tex), l),
        bindVertexArray: (vao) => tag(13, id(vao)),
        bindBuffer: (t, b) => tag(14, t, id(b)),
        bufferData: (t, data, u) => {
            if (typeof data === "number") tag(15, t, data, u);
            else { tag(16, t, data.length, u); onFloat(data); }
        },
        bufferSubData: (t, off, data, srcOff = 0, len = data.length - srcOff) => {
            tag(17, t, off, len);
            onFloat(data.subarray(srcOff, srcOff + len));
        },
        enableVertexAttribArray: (i) => tag(18, i),
        vertexAttribPointer: (i, s, t, n, st, off) => tag(19, i, s, t, n ? 1 : 0, st, off),
        vertexAttribDivisor: (i, d) => tag(20, i, d),
        activeTexture: (t) => tag(21, t),
        viewport: (x, y, w, h) => tag(22, x, y, w, h),
        enable: (c) => tag(23, c),
        disable: (c) => tag(24, c),
        polygonOffset: (f, u) => { tag(25); onFloat(Float32Array.of(f, u)); },
        clearColor: (r, g, b, a) => { tag(26); onFloat(Float32Array.of(r, g, b, a)); },
        clear: (m) => tag(27, m),
        useProgram: (p) => tag(28, id(p)),
        uniform1i: (loc, v) => tag(29, id(loc), v),
        uniform3f: (loc, x, y, z) => { tag(30, id(loc)); onFloat(Float32Array.of(x, y, z)); },
        uniformMatrix4fv: (loc, tr, m) => { tag(31, id(loc), tr ? 1 : 0); onFloat(m instanceof Float32Array ? m : Float32Array.from(m)); },
        blendFunc: (s, d) => tag(32, s, d),
        depthMask: (f) => tag(33, f ? 1 : 0),
        drawArraysInstanced: (m, first, count, n) => tag(34, m, first, count, n),
    };
}

const step = (game, times = 1) => { for (let i = 0; i < times; i++) { game.step(); game.rules(); } };
function settle(game) {
    for (let i = 0; i < 150 && game.read("phase") === PHASE.settling; i++) step(game);
    if (game.read("phase") !== PHASE.playing) throw new Error("level did not settle in 150 steps");
}
function shoot(game, shot, target) {
    game.pick(shot);
    game.aimAt(...target);
    return game.fire();
}

// Plays one scripted game and keeps the hash after every step.
async function trace({ game: language, physics, graphics, play: index }) {
    const play = ALL_PLAYS[index], record = recorder();
    let screen = record.graphics;
    if (graphics) {
        const gl = fakeGl(record.add, record.floats, record.str);
        screen = await loadGraphics(await wasm(`graphics-${graphics}`), gl);
    }
    const game = await newGame(language, physics, screen, record.play);
    game.start(play.level);
    const hashes = [];
    for (let i = 0; i < play.steps; i++) {
        play.input?.(game, i);
        if (play.moves) {
            for (const [at, forward, right, dx, dy] of play.moves) {
                if (at === i) {
                    if (dx || dy) game.turn(dx, dy);
                    game.move(forward, right);
                }
            }
        }
        if (i === play.shots[0][0] && (game.read("phase") !== PHASE.playing || game.read("broken") !== 0))
            throw new Error("level failed to settle intact before the first shot");
        for (const [at, shot, target] of play.shots) if (at === i && !shoot(game, shot, target)) throw new Error(`could not fire at step ${i}`);
        step(game);
        game.draw({ width: i % 2 ? 1280 : 390, height: i % 2 ? 720 : 844, stress: i % 2 === 1, sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] });
        if (graphics) {
            record.floats(Float32Array.from(screen.place(0, 1, 0)));
            record.floats(Float32Array.from(screen.place(game.read("ringX"), game.read("ringY"), game.read("ringZ"))));
        }
        hashes.push(record.value());
    }
    const end = game.state();
    if (!Object.values(end).every(Number.isFinite)) throw new Error("non-finite game state");
    return { hashes, end };
}

// Every check answers with a list of [passed, what it checked].

/** The rules of the game, on one kind of physics. */
async function rules({ game: language }) {
    const results = [], check = (ok, text) => results.push([ok, text]);
    const game = await newGame(language, "cpp");
    game.start(0);
    check(!game.fire(), "no firing while the level settles");
    settle(game);
    const shots = game.read("shots");
    check(shoot(game, SHOTS.indexOf("Bomb"), [0, 1, 2]) && game.read("shots") === shots - 1 && game.read("bombs") === 0, "a bomb uses the bomb and one shot");
    game.draw({}); // Stops the game if the new shot has no position yet.
    check(!game.fire(), "no firing while reloading");
    step(game, 60);
    check(!game.fire(), "only one bomb each try");
    game.pick(0);
    for (let left = shots - 1; left > 0; left--) {
        check(game.fire() && game.read("shots") === left - 1, `an iron ball leaves ${left - 1}`);
        step(game, 60);
    }
    check(!game.fire() && game.read("shots") === 0, "no shots left means no firing");
    let steps = 0;
    while (game.read("phase") !== PHASE.finished && steps < 1000) step(game), steps++;
    check(steps <= 401, "the level finishes");

    const noCrushReal = await newPhysics("cpp");
    const noCrushGame = await newGame(language, { ...noCrushReal, x: { ...noCrushReal.x, phys_crushed: () => 0 } });
    noCrushGame.start(2);
    settle(noCrushGame);
    shoot(noCrushGame, SHOTS.indexOf("Bouncy ball"), [0, 2, 2.2]);
    step(noCrushGame, 200);
    const bouncyCracked = noCrushGame.read("cracked"), bouncyMoving = noCrushGame.read("moving");
    noCrushGame.start(2);
    settle(noCrushGame);
    shoot(noCrushGame, SHOTS.indexOf("Iron ball"), [0, 2, 2.2]);
    step(noCrushGame, 200);
    check(bouncyMoving > 0 && bouncyCracked === 0 && noCrushGame.read("cracked") > 0, "a bouncy ball does not trigger impact cracking (unlike an iron ball)");

    game.start(1, true);
    settle(game);
    let fired = 0;
    for (let i = 0; i < 5; i++) {
        game.pick(2);
        if (game.fire()) fired++;
        step(game, 60);
    }
    check(fired === 5 && game.read("shots") === 2 && game.read("bombs") === 1, "free play never runs out");

    // Settling can push intersecting stones apart before the first shot.
    // Inspect each game's boxes on JS physics before they have moved.
    const world = await newPhysics("js"), fort = await newGame(language, world);
    for (const { level, parts, shots } of FORTS) {
        fort.start(level);
        check(fort.read("parts") === parts && fort.read("shots") === shots, `${LEVELS[level]} starts with ${parts} parts and ${shots} shots`);
        const { bodies, found } = world.h;
        let deepest = 0;
        for (let i = 1; i < bodies.length; i++) {
            for (let j = 1; j < i; j++) {
                if (!found.collide(bodies[j], bodies[i], -1)) continue;
                for (let k = 0; k < found.count; k++) deepest = Math.max(deepest, -found.points[k].gap);
            }
        }
        check(deepest < 0.001, `${LEVELS[level]} starts without overlapping parts`);
    }

    // Both numbers come from outside, so every version has to treat a strange one the same way.
    game.start(3);
    const siege = game.read("parts"), strange = [-1, LEVELS.length, 99];
    check(strange.every((n) => (game.start(n), game.read("parts") === siege)), "an unknown level is the siege");
    settle(game);
    const ring = (shot) => (game.pick(shot), step(game), `${game.read("ringY")} ${game.read("ringZ")}`);
    check(ring(0) !== ring(3) && [-1, SHOTS.length, 99].every((n) => ring(n) === ring(0)), "an unknown shot is an iron ball");

    // WASD movement, yaw wrapping, clamping, game_start reset, game_read[15..19], and firing from a moved position.
    let drawn = null, drawnCount = 0;
    let view, cameraHeight;
    const capture = { frame(things, count, eye, direction) {
        drawn = Float32Array.from(things);
        drawnCount = count;
        view = [...direction];
        cameraHeight = eye[1];
    } };
    const sounds = [];
    const mover = await newGame(language, "cpp", capture, (sound, energy, x, y, z) => sounds.push({ sound, energy, x, y, z }));
    mover.start(0);
    const near = (a, b, eps = 1e-4) => Math.abs(a - b) < eps;
    check(
        near(mover.read("eyeX"), 0) && near(mover.read("eyeY"), 2.5) && near(mover.read("eyeZ"), 30)
        && near(mover.read("yaw"), 0) && near(mover.read("pitch"), 0.06) && mover.read("not-a-field") === 0,
        "game_start initialises camera and game_read[15..19]",
    );
    mover.move(0, 0);
    check(near(mover.read("eyeX"), 0) && near(mover.read("eyeZ"), 30), "game_move(0, 0) is a no-op");
    mover.move(1, 0);
    check(near(mover.read("eyeX"), 0) && near(mover.read("eyeY"), 2.5) && near(mover.read("eyeZ"), 29.8), "game_move moves forward during settling at 0.2 m/tick");
    mover.move(0, 1);
    check(near(mover.read("eyeX"), 0.2) && near(mover.read("eyeZ"), 29.8), "game_move strafes right at 0.2 m/tick");
    const bx = mover.read("eyeX"), bz = mover.read("eyeZ");
    mover.move(1, 1);
    const dx = mover.read("eyeX") - bx, dz = mover.read("eyeZ") - bz;
    const diag = 0.2 / Math.SQRT2;
    check(near(dx, diag, 1e-5) && near(dz, -diag, 1e-5) && near(Math.hypot(dx, dz), 0.2, 1e-5), "game_move normalises diagonal input");
    mover.turn(3.5, 2.0);
    const wrappedPos = mover.read("yaw"), clampedPitchHi = mover.read("pitch");
    mover.turn(-7.0, -5.0);
    const wrappedNeg = mover.read("yaw"), clampedPitchLo = mover.read("pitch");
    check(
        wrappedPos >= -3.1415928 && wrappedPos <= 3.1415928 && wrappedPos < 0
        && wrappedNeg >= -3.1415928 && wrappedNeg <= 3.1415928 && wrappedNeg > 0
        && near(clampedPitchHi, 1.52) && near(clampedPitchLo, -1.42),
        "game_turn wraps yaw into [-pi, pi] and clamps pitch",
    );
    mover.start(0);
    for (let i = 0; i < 600; i++) mover.move(0, 1);
    const maxX = mover.read("eyeX");
    for (let i = 0; i < 900; i++) mover.move(0, -1);
    const minX = mover.read("eyeX");
    for (let i = 0; i < 600; i++) mover.move(1, 0);
    const minZ = mover.read("eyeZ");
    for (let i = 0; i < 900; i++) mover.move(-1, 0);
    const maxZ = mover.read("eyeZ");
    check(
        near(maxX, 60) && near(minX, -60) && near(minZ, -60) && near(maxZ, 60) && near(mover.read("eyeY"), 2.5),
        "game_move clamps eye X and Z to [-60, 60] and keeps eyeY at 2.5",
    );
    mover.start(0);
    check(
        near(mover.read("eyeX"), 0) && near(mover.read("eyeY"), 2.5) && near(mover.read("eyeZ"), 30)
        && near(mover.read("yaw"), 0) && near(mover.read("pitch"), 0.06),
        "game_start resets eye, yaw and pitch",
    );

    settle(mover);
    for (const turn of [2, -2]) {
        mover.turn(0, turn);
        mover.aimAt(0, 1.3, 2);
        check(near(mover.read("ringY"), 1.3, 0.01) && near(mover.read("ringZ"), 2, 0.15),
            "game_aim_at finds the cottage after looking " + (turn > 0 ? "up" : "down"));
    }
    for (let i = 0; i < 60; i++) mover.move(0, 1); // Move +12 m right to (12, 2.5, 30)
    for (let i = 0; i < 40; i++) mover.move(1, 0); // Move +8 m forward to (12, 2.5, 22)
    check(near(mover.read("eyeX"), 12) && near(mover.read("eyeZ"), 22), "moved cannon to (12, 2.5, 22)");
    shoot(mover, 0, [12, 1.5, 0]);
    step(mover, 1);
    mover.draw({ stress: true });
    const lastIdx = (drawnCount - 1) * THING;
    const shotX = drawn[lastIdx], shotZ = drawn[lastIdx + 2], shotShape = drawn[lastIdx + 11], shotLook = drawn[lastIdx + 12];
    const groundNeg = drawn.subarray(13, 19);
    const groundMidDmg = drawn.subarray(19, 21);
    const first = (drawnCount - mover.read("parts")) * THING;
    const firstPartStress = drawn.subarray(first + 13, first + 19);
    const firstPartMid = drawn[first + 19];
    const firstPartDmg = drawn[first + 20];
    check(
        drawn.length === drawnCount * THING && shotShape === 1 && shotLook === 7 && near(shotX, 12, 0.3) && shotZ < 20 && shotZ > 15,
        "firing after WASD movement launches from the moved muzzle",
    );
    check(
        groundNeg.every((v) => v === -1) && groundMidDmg[0] === 0 && groundMidDmg[1] === 0
        && firstPartStress.every((v) => v >= 0) && firstPartMid >= 0 && firstPartDmg >= 0 && firstPartDmg <= 1,
        "game_draw emits 21-float things with (-1..-1, 0, 0) on ground/cannon and 8-float stress on live parts",
    );
    mover.draw({ stress: false });
    check(
        drawn.subarray(first + 13, first + 19).every((v) => v === -1)
        && drawn[first + 19] === 0 && drawn[first + 20] === firstPartDmg,
        "game_draw emits (-1..-1, 0, damage) on live parts when stress is off",
    );

    mover.start(0);
    settle(mover);
    mover.jump();
    step(mover, 20);
    const top = mover.read("eyeY");
    mover.jump();
    step(mover, 30);
    check(top > 3.7 && mover.read("eyeY") === 2.5 && !mover.read("flying"), "jump lands and cannot be repeated in midair");
    mover.jump();
    step(mover, 5);
    mover.jump(true);
    const hover = mover.read("eyeY");
    step(mover, 10);
    check(mover.read("flying") === 1 && mover.read("eyeY") === hover, "flight cancels jump velocity and hovers");
    mover.move(0, 0, -1);
    check(near(mover.read("eyeY"), hover - 0.2), "flight can descend in place");
    for (let i = 0; i < 300; i++) mover.move(0, 0, 1);
    mover.turn(0, -2);
    mover.draw({});
    const down = view[1];
    mover.pick(1);
    mover.draw({});
    const wheel = drawnCount - mover.read("parts") - 2;
    check(mover.read("eyeY") === 60 && down < -0.99 && down === view[1] && drawn[wheel * THING + 1] > 55,
        "flight has a ceiling, carries the wheels and looks down steadily across shot types");
    mover.jump(true);
    step(mover, 160);
    check(!mover.read("flying") && mover.read("eyeY") === 2.5, "leaving flight falls to the ground");
    const launched = mover.fire();
    mover.draw({});
    check(launched && near(drawn[(drawnCount - 1) * THING + 1], 0.8), "steep shots start above the ground");
    mover.jump(true);
    mover.move(1, 0, 1);
    mover.start(0);
    check(!mover.read("flying") && mover.read("eyeY") === 2.5, "restart resets flight");

    // A longer weapon can overwrite slots used by live, stressed parts on the previous draw.
    const drawWeapon = () => {
        mover.draw({ stress: true });
        return drawn.subarray(THING, (drawnCount - mover.read("parts") - 2) * THING);
    };
    settle(mover);
    const partsBeforePick = mover.read("parts"), shotsBeforePick = mover.read("shots");
    const designs = [];
    for (const [i, name] of SHOTS.entries()) {
        mover.pick(i);
        const weapon = drawWeapon(), model = WEAPONS[i].loaded;
        // The size, finish, shape and stress fields are unaffected by aiming.
        const matches = weapon.length === model.length && weapon.every((v, k) =>
            Number.isFinite(v) && (k % THING < 7 || v === model[k]));
        check(matches && mover.read("shots") === shotsBeforePick && mover.read("parts") === partsBeforePick,
            name + " selects its weapon without spending a shot or adding physics bodies");
        designs.push(weapon.toString());
    }
    mover.pick(-1);
    check(new Set(designs).size === SHOTS.length && drawWeapon().toString() === designs[0],
        "five distinct weapons, with the field cannon as fallback");
    for (const name of ["Boulder", "Bomb", "Bouncy ball"]) {
        const i = SHOTS.indexOf(name);
        mover.start(0);
        settle(mover);
        mover.pick(i);
        const fired = mover.fire();
        const empty = drawWeapon().length === WEAPONS[i].empty.length;
        step(mover, 60);
        const expected = name === "Bomb" ? WEAPONS[i].empty : WEAPONS[i].loaded;
        check(fired && empty && drawWeapon().length === expected.length && WEAPONS[i].empty.length < WEAPONS[i].loaded.length,
            name + " disappears on firing and reloads only when ammunition remains");
    }

    // Approach the gate, turn right inside, climb to the landing and cross to the deck.
    const walk = (forward, right, ticks, up = 0) => {
        for (let i = 0; i < ticks; i++) mover.move(forward, right, up);
    };
    const height = () => mover.read("eyeY");
    for (const { level, parts } of FORTS) {
        const name = LEVELS[level];
        mover.start(level);
        settle(mover);
        walk(0.5, 0, 268);
        walk(0, 0.5, 28);
        check(near(mover.read("eyeZ"), 3.2, 0.001) && near(mover.read("eyeX"), 2.8) && height() === 2.5,
            name + " lets the player enter through the gate");
        let smooth = true, last = height();
        for (let i = 0; i < 42; i++) {
            mover.move(0.5, 0);
            step(mover);
            mover.draw({});
            smooth &&= Math.abs(cameraHeight - last) < 0.2;
            last = cameraHeight;
        }
        check(smooth && near(height(), 5.92, 0.03) && near(mover.read("eyeZ"), -1, 0.001),
            name + " climbs the staircase smoothly without jumping");
        walk(0, -0.5, 19);
        mover.jump();
        step(mover, 24);
        const apex = height();
        step(mover, 40);
        check(apex > 7 && near(height(), 5.92, 0.03) && near(mover.read("eyeX"), 0.9),
            name + " supports jumping and landing on the deck");
        walk(0, 0.5, 19);
        walk(-0.5, 0, 42);
        check(height() === 2.5 && near(mover.read("eyeZ"), 3.2, 0.001), name + " follows the steps back down");
        walk(0, -0.5, 28);
        walk(0.5, 0, 32);
        mover.jump();
        step(mover, 7);
        check(near(mover.read("eyeZ"), 0, 0.001) && near(height(), 3.15, 0.02),
            name + " allows passage underneath and stops jumps at the boards");
        step(mover, 25);
        walk(0.5, 0, 70);
        const back = mover.read("eyeZ");
        walk(0.4, 0.3, 10);
        check(near(back, level === 8 ? -3.4 : -4.4, 0.11) && near(mover.read("eyeZ"), back, 0.11)
            && mover.read("eyeX") > 0.55 && height() === 2.5 && mover.read("parts") === parts && !mover.read("broken"),
            name + " blocks forward movement and allows sliding along the wall without damage");
    }
    mover.start(8);
    settle(mover);
    mover.jump(true);
    walk(1, 0, 150);
    walk(0, 0, 40, 1);
    check(near(height(), 3.15, 0.02), "flight stops beneath the platform");
    walk(-1, 0, 12);
    check(near(mover.read("eyeZ"), 0.8, 0.01), "a crossbeam blocks flight at ceiling height");
    walk(0, 0, 5, -1);
    walk(-1, 0, 8);
    walk(0, 0, 25, 1);
    walk(1, 0, 12);
    walk(0, 0, 40, -1);
    check(near(height(), 5.92, 0.03), "flight lands on the top of a thin platform");
    mover.jump(true);
    walk(-0.5, 0, 21);
    step(mover, 5);
    const falling = height();
    step(mover, 45);
    check(falling > 5 && falling < 5.9 && height() === 2.5, "walking off a platform falls to the courtyard");

    // Blast the deck out from under a stationary player. Detached boards can
    // settle across their feet, but should never leave them trapped there.
    const debris = await newPhysics("cpp"), explorer = await newGame(language, debris);
    explorer.start(8);
    step(explorer, 120);
    explorer.jump(true);
    for (let i = 0; i < 150; i++) explorer.move(1, 0, i < 55 ? 1 : 0);
    explorer.jump(true);
    step(explorer, 60);
    const onDeck = near(explorer.read("eyeY"), 5.92, 0.03);
    debris.x.phys_blast(debris.h, 0, 3.7, 0, 3.5, 12000);
    step(explorer, 140);
    check(onDeck && explorer.read("broken") > 0 && explorer.read("eyeY") < 5,
        "the player falls when the supporting boards break away");
    explorer.jump(true);
    for (let i = 0; i < 60; i++) explorer.move(0, 0, 1);
    check(explorer.read("eyeY") > 12, "the player can fly clear of overlapping debris");

    // Timber beam splitting and Sound::Snap on Footbridge boulder impact.
    sounds.length = 0;
    mover.start(1);
    const bridgeParts = mover.read("parts");
    settle(mover);
    shoot(mover, SHOTS.indexOf("Boulder"), [-2, 2.5, -1]);
    step(mover, 120);
    const snaps = sounds.filter((s) => s.sound === SOUNDS.indexOf("snap"));
    check(snaps.length > 0 && mover.read("parts") > bridgeParts + 1, "crushing a timber beam splits it into children and plays Sound::Snap");

    // Small manor shot: glass shatter, masonry cracking/splitting, snap sounds, and damage passthrough in normal view.
    sounds.length = 0;
    mover.start(4);
    settle(mover);
    shoot(mover, SHOTS.indexOf("Iron ball"), [2.4, 1.6, 2]);
    step(mover, 120);
    mover.draw({ stress: true });
    const drawnStressOn = Float32Array.from(drawn);
    const countStressOn = drawnCount;
    mover.draw({ stress: false });
    const drawnStressOff = Float32Array.from(drawn);
    const liveStart = countStressOn - mover.read("parts");
    let damagedCount = 0, dmgPassthroughOk = countStressOn === drawnCount && countStressOn > liveStart;
    for (let i = liveStart; i < countStressOn && dmgPassthroughOk; i++) {
        const base = i * THING;
        const dmgOn = drawnStressOn[base + 20];
        const dmgOff = drawnStressOff[base + 20];
        if (dmgOn > 0) damagedCount++;
        if (dmgOff !== dmgOn || drawnStressOff[base + 19] !== 0) dmgPassthroughOk = false;
        for (let k = 13; k < 19; k++) if (drawnStressOff[base + k] !== -1) dmgPassthroughOk = false;
    }
    check(
        dmgPassthroughOk && damagedCount > 0,
        `game_draw(h, 0) populates exact damage at thing[20] on ${damagedCount} damaged live parts while faces are -1 and stress_mid is 0`,
    );

    sounds.length = 0;
    mover.start(4);
    settle(mover);
    shoot(mover, SHOTS.indexOf("Bomb"), [2.4, 1.6, 2]);
    step(mover, 200);
    check(
        mover.read("cracked") > 0 && sounds.some((s) => s.sound === SOUNDS.indexOf("glass")) && sounds.some((s) => s.sound === SOUNDS.indexOf("snap")),
        "small manor bomb triggers glass shatter, masonry cracking/splitting and snap sounds",
    );

    // Deterministic game take_crushed check: 4-chunk masonry shatter (mode=1, spall=1.8) and gen < 2 re-splitting + phys_transfer_joints.
    const realPhys = await newPhysics("cpp");
    const boxes = [];
    const chunkCalls = [];
    const transferCalls = [];
    let injectedCrushed = [];
    let lastTarget = null;
    const wrappedPhys = {
        ...realPhys,
        into: (arr) => { lastTarget = arr; realPhys.into(arr); },
        x: {
            ...realPhys.x,
            phys_box: (...a) => {
                const s = realPhys.x.phys_box(...a);
                boxes.push({ slot: s, hx: a[8], hy: a[9], hz: a[10], strength: a[13] });
                return s;
            },
            phys_chunk: (...a) => {
                const s = realPhys.x.phys_chunk(...a);
                chunkCalls.push({ from: a[1], strength: a[9], spall: a[10], child: s });
                return s;
            },
            phys_transfer_joints: (...a) => {
                transferCalls.push({ parent: a[1], c0: a[2], c1: a[3], axis: a[4], coord: a[5] });
                return realPhys.x.phys_transfer_joints(...a);
            },
            phys_crushed: (hh) => {
                if (injectedCrushed.length > 0) {
                    const n = injectedCrushed.length / 3;
                    lastTarget.set(injectedCrushed);
                    injectedCrushed = [];
                    return n;
                }
                return realPhys.x.phys_crushed(hh);
            },
        },
    };
    const crushSounds = [];
    const crushGame = await newGame(language, wrappedPhys, nothing, (sound, energy) => crushSounds.push({ sound, energy }));
    crushGame.start(4);
    settle(crushGame);
    const brickPart = boxes.find((b) => b.strength === 150000);
    const longTimber = boxes.find((b) => b.strength === 200000 && Math.max(b.hx, b.hy, b.hz) >= 0.8);
    chunkCalls.length = 0;
    transferCalls.length = 0;
    crushSounds.length = 0;
    const crackedBefore = crushGame.read("cracked");
    const partsBefore = crushGame.read("parts");
    injectedCrushed = [brickPart.slot, 0.0, 1.0];
    crushGame.rules();
    const masonryOk = chunkCalls.length === 4
        && chunkCalls.every((c) => c.from === brickPart.slot && c.strength === 0 && Math.abs(c.spall - 1.8) < 1e-5)
        && transferCalls.length === 0
        && crushGame.read("cracked") === crackedBefore + 1
        && crushGame.read("parts") === partsBefore + 3
        && crushSounds.some((s) => s.sound === SOUNDS.indexOf("crack") && Math.abs(s.energy - 12000) < 1e-3);
    check(masonryOk, "compressive masonry crush (mode=1) shatters into 4 rubble chunks with spall=1.8 and plays Sound::Crack");

    chunkCalls.length = 0;
    transferCalls.length = 0;
    crushSounds.length = 0;
    injectedCrushed = [longTimber.slot, 0.0, 0.0];
    crushGame.rules();
    const gen0Ok = chunkCalls.length === 2
        && chunkCalls.every((c) => c.from === longTimber.slot && c.strength === 200000 && c.spall === 0 && c.child >= 0)
        && transferCalls.length === 1 && transferCalls[0].parent === longTimber.slot
        && transferCalls[0].c0 === chunkCalls[0].child && transferCalls[0].c1 === chunkCalls[1].child
        && crushSounds.some((s) => s.sound === SOUNDS.indexOf("snap") && Math.abs(s.energy - 5000) < 1e-3);
    const child0 = chunkCalls[0]?.child ?? -1;
    chunkCalls.length = 0;
    transferCalls.length = 0;
    injectedCrushed = [child0, 0.0, 0.0];
    crushGame.rules();
    const gen1Ok = chunkCalls.length === 2
        && chunkCalls.every((c) => c.from === child0 && c.strength === 0 && c.spall === 0 && c.child >= 0)
        && transferCalls.length === 1 && transferCalls[0].parent === child0;
    const grandChild0 = chunkCalls[0]?.child ?? -1;
    chunkCalls.length = 0;
    injectedCrushed = [grandChild0, 0.0, 0.0];
    crushGame.rules();
    const gen2Ignored = chunkCalls.length === 0;
    check(gen0Ok && gen1Ok && gen2Ignored, "flexural timber split transfers joints and allows one secondary split (gen < 2) before turning to rubble");
    return results;
}

/** What happens when the physics has room for only so many more balls. */
async function room({ game: language }) {
    const results = [];
    for (const [spare, expected] of [[0, 0], [5, 5], [40, 40]]) {
        const real = await newPhysics("cpp");
        let left = spare;
        const game = await newGame(language, { ...real, x: { ...real.x, phys_ball: (...a) => (left-- > 0 ? real.x.phys_ball(...a) : -1) } });
        game.start(4);
        settle(game);
        const parts = game.read("parts"), shots = game.read("shots");
        const fired = shoot(game, SHOTS.indexOf("Grapeshot"), [0, 2, 2]);
        step(game, 5);
        game.draw({});
        results.push([fired === expected > 0 && game.read("parts") === parts + expected && game.read("shots") === shots - (fired ? 1 : 0), `grapeshot with room for ${spare} balls fires ${expected || "nothing"}`]);
    }
    return results;
}

async function stands({ physics, level }) {
    const game = await newGame("cpp", physics);
    game.start(level);
    const before = game.read("parts");
    settle(game);
    step(game, 300);
    const s = game.state();
    return [[s.phase === PHASE.playing && s.score < 0.005 && s.broken === 0 && s.down === 0 && s.parts === before, `${LEVELS[level]} stands on its own${s.broken ? ` (${s.broken} joints broke)` : ""}`]];
}

// A post with many boards once kept joints that could not break, which threw its boards about for ever.
async function rests({ physics, level, shots }) {
    const game = await newGame("cpp", physics), wide = [2.2, 3, 3, 8, 4][level];
    let worst = 0;
    for (const shot of shots) {
        game.start(level, true);
        settle(game);
        for (const x of [-wide, 0.2, wide]) {
            shoot(game, shot, [x, 1.6, 2]);
            step(game, 60);
        }
        let more = 0;
        while (game.read("moving") > 0 && more < 1800) step(game), more++;
        worst = Math.max(worst, more);
    }
    return [[worst < 1800, `a ${LEVELS[level].toLowerCase()} wrecked with ${shots.map((s) => SHOTS[s].toLowerCase()).join(", ")} comes to rest${worst < 1800 ? ` within ${Math.ceil(worst / 60)} s` : ""}`]];
}

/** Things a physics module must get right that a whole game may not show. */
async function world({ physics: choice }) {
    const results = [], check = (ok, text) => results.push([ok, text]);
    const { x, h, into } = await newPhysics(choice);
    const box = (at, half, density = 600) => x.phys_box(h, ...at, 0, 0, 0, 1, ...half, density, 0.5, 0);
    const place = (slot, slots) => {
        const poses = new Float32Array(slots * 7);
        into(poses);
        x.phys_poses(h);
        return poses.subarray(slot * 7, slot * 7 + 7);
    };

    // The fastest and smallest ball against the thinnest pane, from many places so that no step happens to land inside it.
    let through = 0;
    for (let i = 0; i < 30; i++) {
        x.phys_reset(h);
        x.phys_weld(h, -1, box([0, 1, 0], [1, 1, 0.03], 1000), 0, 0, 0, 1e9, 1e9, 0);
        x.phys_ball(h, 0, 1, 5 + i * 0.033, 0, 0, -60, 0.09, 7000, 0);
        for (let k = 0; k < 30; k++) x.phys_step(h);
        if (place(1, 2)[2] < 0) through++;
    }
    check(through === 0, `a fast ball does not pass through a pane${through ? ` (${through} of 30 did)` : ""}`);

    x.phys_reset(h);
    let slot = 0;
    for (let i = 0; i < MAX_SLOTS; i++) slot = x.phys_ball(h, (i % 100) * 2, 5 + Math.floor(i / 100) * 2, 0, 0, 0, 0, 0.1, 1000, 0);
    check(slot === MAX_SLOTS - 1 && x.phys_ball(h, 0, 1, 0, 0, 0, 0, 0.1, 1000, 0) === -1 && x.phys_chunk(h, 0, 0, 0, 0, 0.1, 0.1, 0.1, 1000, 0, 0) === -1, `there is room for ${MAX_SLOTS} parts and no more`);

    // Ten blocks in a pile, one hanging block that is far too heavy for its joint.
    x.phys_reset(h);
    for (let i = 0; i < 10; i++) box([0, 0.5 + i, 0], [0.5, 0.5, 0.5]);
    const hung = box([5, 5, 0], [0.5, 0.5, 0.5], 1000);
    x.phys_weld(h, -1, hung, 5, 5.5, 0, 5000, 5000, 0);
    x.phys_hold(h, 1);
    for (let i = 0; i < 20; i++) x.phys_step(h);
    check(x.phys_broken(h) === 0 && Math.abs(place(hung, 11)[1] - 5) < 0.05, "nothing breaks while held");
    x.phys_hold(h, 0);
    for (let i = 0; i < 300; i++) x.phys_step(h);
    check(x.phys_broken(h) === 1 && Math.abs(place(hung, 11)[1] - 0.5) < 0.05, "a joint that is overloaded breaks when let go");
    check(Math.abs(place(9, 11)[1] - 9.5) < 0.1, "a pile of ten blocks stands");
    check(x.phys_awake(h) === 0, "and then sleeps");

    // Sleeping contacts must keep their impulses even when other contacts
    // reuse the solver's working storage and force it to grow.
    function wakePile(extra) {
        x.phys_reset(h);
        for (let i = 0; i < 4; i++) box([0, i + 0.5, 0], [0.5, 0.5, 0.5]);
        for (let i = 0; i < 150; i++) x.phys_step(h);
        if (x.phys_awake(h)) throw new Error("test pile did not sleep");
        for (let i = 0; i < extra; i++) box([5 + i, 0.25, 0], [0.25, 0.25, 0.25]);
        for (let i = 0; i < 60; i++) x.phys_step(h);
        x.phys_ball(h, 0, 3.5, 2, 0, 0, -20, 0.2, 7000, 0);
        for (let i = 0; i < 12; i++) x.phys_step(h);
        return place(3, 5 + extra);
    }
    const alone = wakePile(0), crowded = wakePile(64);
    check(alone[2] < -0.01 && alone.every((v, i) => v === crowded[i]), "a sleeping pile wakes identically after unrelated contacts");

    // A joint added after settling can have just one awake endpoint.
    // Extra distant boxes force the JS motion buffer to grow before the solve.
    function joinSleeper(kind, extra) {
        x.phys_reset(h);
        const a = box([0, 0.5, 0], [0.5, 0.5, 0.5], 1000);
        for (let i = 0; i < 150; i++) x.phys_step(h);
        if (x.phys_awake(h)) throw new Error("test box did not sleep");
        const b = box([0, 1.5, 0], [0.5, 0.5, 0.5], 1000);
        if (kind === "weld") x.phys_weld(h, a, b, 0, 1, 0, 1e9, 1e9, 0);
        else x.phys_limb(h, a, b, 0, 1, 0, 1e9, 1e9, 0.3, 1);
        for (let i = 0; i < extra; i++) box([100 + 2 * i, 50, 0], [0.5, 0.5, 0.5]);
        for (let i = 0; i < 10; i++) x.phys_step(h);
        return place(b, 2 + extra);
    }
    for (const kind of ["weld", "limb"]) {
        const base = joinSleeper(kind, 0), grown = joinSleeper(kind, 2);
        check(Math.abs(base[1] - 1.473) < 0.001 && base.every((v, i) => v === grown[i]),
            `a ${kind} to a sleeping box behaves identically after unrelated bodies are added`);
    }

    x.phys_reset(h);
    box([0, 1, 0], [1, 1, 0.5]);
    const point = new Float32Array(3);
    into(point);
    check(x.phys_ray(h, 0, 1, 10, 0, 1, -10) === 1 && Math.abs(point[2] - 0.5) < 1e-3, "a ray stops at the first thing in its way");
    into(point);
    check(x.phys_ray(h, 3, 1, 10, 3, -1, -10) === 1 && Math.abs(point[1]) < 1e-3, "or at the ground");
    check(x.phys_ray(h, 3, 1, 10, 3, 1, -10) === 0, "or nowhere");

    // 8-float interface stress (6 faces, stress_mid, damage): non-uniformity, sleeping retention, ground skip (j.a == 0), and dead zeros.
    const readStress = (slots) => {
        const buf = new Float32Array(slots * 8);
        into(buf);
        const count = x.phys_stress(h);
        return { count, buf };
    };
    x.phys_reset(h);
    const b0 = x.phys_box(h, 0, 0.5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 1000, 0.5, 20000);
    const b1 = x.phys_box(h, 4, 0.5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 1000, 0.5, 20000);
    x.phys_weld(h, -1, b1, 4, 0, 0, 20000, 20000, 0);
    for (let i = 0; i < 10; i++) x.phys_step(h);
    const awakeStress = readStress(2);
    const s0Awake = Array.from(awakeStress.buf.subarray(0, 8));
    const s1Awake = Array.from(awakeStress.buf.subarray(8, 16));
    check(
        awakeStress.count === 2 && s0Awake[1] > 0.4 && s0Awake[4] === 0 && s0Awake[0] < 1e-4 && s0Awake[3] < 1e-4 && s0Awake[6] === 0 && s0Awake[7] === 0
        && s1Awake[1] > 0.15 && s1Awake[4] === 0 && s1Awake[7] === 0,
        "phys_stress reports 8 floats (6 non-uniform faces, stress_mid, damage) and skips ground (j.a == 0)",
    );
    for (let i = 0; i < 120; i++) x.phys_step(h);
    const asleepStress = readStress(2);
    check(
        x.phys_awake(h) === 0 && asleepStress.buf[1] > 0.1 && asleepStress.buf[9] > 0.1,
        "sleeping bodies retain their 8-float stress values",
    );
    x.phys_remove(h, b0);
    const deadStress = readStress(2);
    check(
        deadStress.buf.subarray(0, 8).every((v) => v === 0) && deadStress.buf[9] > 0.1,
        "removed bodies emit eight exact zeros in phys_stress",
    );

    // Asymmetric joint interface limits: tension (1.0 * force) breaks before compression (2.5 * force).
    x.phys_reset(h);
    // 1 m^3 box at density 1000 kg/m^3 -> weight 10,000 N. Weld force 9,000 N -> tension fails (10k > 9k), compression holds (10k < 22.5k).
    const tensBox = x.phys_box(h, 0, 5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 1000, 0.5, 0);
    x.phys_weld(h, -1, tensBox, 0, 5.5, 0, 9000, 50000, 0);
    for (let i = 0; i < 60; i++) x.phys_step(h);
    const tensionBroke = x.phys_broken(h) === 1;
    x.phys_reset(h);
    const compBox = x.phys_box(h, 0, 5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 1000, 0.5, 0);
    x.phys_weld(h, -1, compBox, 0, 4.5, 0, 9000, 50000, 0);
    for (let i = 0; i < 60; i++) x.phys_step(h);
    const compressionHeld = x.phys_broken(h) === 0;
    check(tensionBroke && compressionHeld, "joint interface breaks in tension at 1.0*force and holds in compression up to 2.5*force");

    // Mohr-Coulomb static shear: identical 7.07 kN shear breaks when unloaded (compression=0) and holds when compressed (+0.65*compression).
    x.phys_reset(h);
    const shearFree = x.phys_box(h, 0, 5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 707.1, 0.5, 0);
    x.phys_weld(h, -1, shearFree, -0.001, 5, 0, 9000, 1e6, 0);
    for (let i = 0; i < 30; i++) x.phys_step(h);
    const unloadedShearBroke = x.phys_broken(h) === 1;
    x.phys_reset(h);
    const s45 = Math.sin(Math.PI / 8), c45 = Math.cos(Math.PI / 8);
    const shearComp = x.phys_box(h, 0, 5, 0, 0, 0, s45, c45, 0.5, 0.5, 0.5, 1000, 0.5, 0);
    x.phys_weld(h, -1, shearComp, 0.000707, 4.999293, 0, 9000, 1e6, 0);
    for (let i = 0; i < 30; i++) x.phys_step(h);
    const compressedShearHeld = x.phys_broken(h) === 0;
    check(unloadedShearBroke && compressedShearHeld, "Mohr-Coulomb mortar shear breaks when unloaded and holds under compression");

    // Cantilever prying arm: identical mass and weld, flat (arm=0.12) breaks while edge (arm=0.50) holds.
    x.phys_reset(h);
    const flatBoard = x.phys_box(h, 1.0, 5, 0, 0, 0, 0, 1, 1.0, 0.12, 0.5, 1000, 0.5, 0);
    x.phys_weld(h, -1, flatBoard, 0, 5, 0, 25000, 1e6, 0);
    for (let i = 0; i < 30; i++) x.phys_step(h);
    const flatBroke = x.phys_broken(h) === 1;
    x.phys_reset(h);
    const edgeBoard = x.phys_box(h, 1.0, 5, 0, 0, 0, 0, 1, 1.0, 0.5, 0.12, 1000, 0.5, 0);
    x.phys_weld(h, -1, edgeBoard, 0, 5, 0, 25000, 1e6, 0);
    for (let i = 0; i < 30; i++) x.phys_step(h);
    const edgeHeld = x.phys_broken(h) === 0;
    check(flatBroke && edgeHeld, "cantilever prying breaks a flat board (arm=0.12) and holds an edge board (arm=0.50)");

    // Progressive joint fatigue: accumulates damage on step 1 without breaking, then snaps under repeated load.
    x.phys_reset(h);
    const fatBox = x.phys_box(h, 0, 5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 1000, 0.5, 0);
    x.phys_weld(h, -1, fatBox, 0, 5.5, 0, 11500, 1e6, 0);
    x.phys_step(h);
    const step1Broken = x.phys_broken(h);
    const step1Dmg = readStress(1).buf[7];
    for (let i = 0; i < 20 && x.phys_broken(h) === 0; i++) x.phys_step(h);
    check(
        step1Broken === 0 && step1Dmg > 0.05 && step1Dmg < 1.0 && x.phys_broken(h) === 1,
        `progressive joint fatigue accumulates damage on step 1 (${step1Dmg.toFixed(3)}) without breaking, then snaps`,
    );

    // phys_crushed 3-float (slot, split_along, mode) on off-center impact along a beam's longest local axis.
    x.phys_reset(h);
    const beam = x.phys_box(h, 0, 1.0, 0, 0, 0, 0, 1, 2.0, 0.2, 0.2, 600, 0.5, 50000);
    x.phys_weld(h, -1, beam, -1.9, 1.0, 0, 1e9, 1e9, 0);
    x.phys_weld(h, -1, beam, 1.9, 1.0, 0, 1e9, 1e9, 0);
    x.phys_ball(h, 1.0, 2.4, 0, 0, -25, 0, 0.35, 7000, 0);
    let crushedSlot = -1, splitAlong = NaN, crushedMode = NaN;
    const crushedBuf = new Float32Array(256 * 3);
    for (let i = 0; i < 30 && crushedSlot < 0; i++) {
        x.phys_step(h);
        into(crushedBuf);
        const n = x.phys_crushed(h);
        for (let k = 0; k < n; k++) {
            if (Math.round(crushedBuf[k * 3]) === beam) {
                crushedSlot = beam;
                splitAlong = crushedBuf[k * 3 + 1];
                crushedMode = crushedBuf[k * 3 + 2];
                break;
            }
        }
    }
    check(
        crushedSlot === beam && Math.abs(splitAlong - 0.4) < 1e-4 && crushedMode === 0,
        `phys_crushed reports 3-float (slot, split_along=0.4, mode=0) on off-center beam hit (${Number.isFinite(splitAlong) ? `${splitAlong.toFixed(3)}, mode=${crushedMode}` : "none"})`,
    );

    // Mid-span beam bending fracture (mode=0, stress_mid>0) + phys_transfer_joints (strong joints stay attached, weak joints <10kN pop free).
    x.phys_reset(h);
    const midBeam = x.phys_box(h, 0, 3.0, 0, 0, 0, 0, 1, 2.0, 0.2, 0.2, 600, 0.5, 50000);
    x.phys_weld(h, -1, midBeam, -1.9, 3.0, 0, 1e9, 1e9, 0);
    x.phys_weld(h, -1, midBeam, 1.9, 3.0, 0, 1e9, 1e9, 0);
    x.phys_ball(h, 0, 4.2, 0, 0, -20, 0, 0.35, 7000, 0);
    let midSlot = -1, midAlong = NaN, midMode = NaN, midStress = 0;
    for (let i = 0; i < 30 && midSlot < 0; i++) {
        x.phys_step(h);
        into(crushedBuf);
        const n = x.phys_crushed(h);
        for (let k = 0; k < n; k++) {
            if (Math.round(crushedBuf[k * 3]) === midBeam) {
                midSlot = midBeam;
                midAlong = crushedBuf[k * 3 + 1];
                midMode = crushedBuf[k * 3 + 2];
                midStress = readStress(2).buf[6];
                break;
            }
        }
    }
    const H = 2.0, t = Number.isFinite(midAlong) ? midAlong : 0;
    const h0 = 0.5 * (1 + t) * H * 0.96, o0 = 0.5 * (t - 1) * H;
    const h1 = 0.5 * (1 - t) * H * 0.96, o1 = 0.5 * (t + 1) * H;
    const c0 = x.phys_chunk(h, midBeam, o0, 0, 0, h0, 0.192, 0.192, 600, 50000, 0);
    const c1 = x.phys_chunk(h, midBeam, o1, 0, 0, h1, 0.192, 0.192, 600, 50000, 0);
    x.phys_transfer_joints(h, midBeam, c0, c1, 0, t * H);
    x.phys_remove(h, midBeam);
    for (let i = 0; i < 60; i++) x.phys_step(h);
    const y0 = place(c0, 4)[1], y1 = place(c1, 4)[1];
    check(
        midSlot === midBeam && Math.abs(midAlong) <= 0.21 && midMode === 0 && midStress >= 1.0 && y0 > 2.5 && y1 > 2.5,
        `mid-span bending fracture (mode=0, stress_mid=${midStress.toFixed(2)}) transfers structural end joints (y0=${y0.toFixed(2)}, y1=${y1.toFixed(2)})`,
    );

    x.phys_reset(h);
    const splitBeam = x.phys_box(h, 0, 3.0, 0, 0, 0, 0, 1, 2.0, 0.2, 0.2, 600, 0.5, 50000);
    x.phys_weld(h, -1, splitBeam, -1.9, 3.0, 0, 60000, 60000, 0);
    x.phys_weld(h, -1, splitBeam, 1.9, 3.0, 0, 9000, 9000, 0);
    const strongHalf = x.phys_chunk(h, splitBeam, -1.0, 0, 0, 0.96, 0.192, 0.192, 600, 0, 0);
    const weakHalf = x.phys_chunk(h, splitBeam, 1.0, 0, 0, 0.96, 0.192, 0.192, 600, 0, 0);
    x.phys_transfer_joints(h, splitBeam, strongHalf, weakHalf, 0, 0);
    x.phys_remove(h, splitBeam);
    for (let i = 0; i < 40; i++) x.phys_step(h);
    const yStrong = place(strongHalf, 3)[1], yWeak = place(weakHalf, 3)[1];
    check(
        yStrong > 2.5 && yWeak < 2.0,
        `phys_transfer_joints keeps >=10 kN joints (y=${yStrong.toFixed(2)}) and drops <10 kN joints (y=${yWeak.toFixed(2)})`,
    );

    // Compressive crush (mode=1) on a supported cube + phys_chunk outward spall velocity.
    x.phys_reset(h);
    const cube = x.phys_box(h, 0, 0.5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5, 1800, 0.7, 5000);
    x.phys_ball(h, 0, 1.7, 0, 0, -15, 0, 0.5, 7000, 0);
    let compSlot = -1, compMode = NaN;
    for (let i = 0; i < 20 && compSlot < 0; i++) {
        x.phys_step(h);
        into(crushedBuf);
        const n = x.phys_crushed(h);
        for (let k = 0; k < n; k++) {
            if (Math.round(crushedBuf[k * 3]) === cube) {
                compSlot = cube;
                compMode = crushedBuf[k * 3 + 2];
                break;
            }
        }
    }
    x.phys_reset(h);
    const spallParent = x.phys_box(h, 0, 5.0, 0, 0, 0, 0, 1, 1.0, 1.0, 1.0, 1800, 0.7, 0);
    const spallL = x.phys_chunk(h, spallParent, -0.5, 0, 0, 0.45, 0.45, 0.45, 1800, 0, 1.8);
    const spallR = x.phys_chunk(h, spallParent, 0.5, 0, 0, 0.45, 0.45, 0.45, 1800, 0, 1.8);
    x.phys_remove(h, spallParent);
    x.phys_step(h);
    const xL = place(spallL, 3)[0], xR = place(spallR, 3)[0];
    check(
        compSlot === cube && compMode === 1 && xL < -0.525 && xR > 0.525,
        `compressive crush emits mode=1 and phys_chunk adds outward spall (xL=${xL.toFixed(3)}, xR=${xR.toFixed(3)})`,
    );
    return results;
}

/** What a graphics module must do: order passes, keep shadows behind the camera, sort panes back to front, layout 22-float instances, and support multiple viewports. */
async function drawing({ graphics: choice }) {
    const results = [], check = (ok, text) => results.push([ok, text]);
    const makeTrackedGl = () => {
        const draws = [], attribsEnabled = new Set(), divisors = new Map(), pointers = new Map();
        const enabledCaps = new Set();
        const state = { draws, attribsEnabled, divisors, pointers, enabledCaps, uploaded: new Float32Array(0), prog: null, fb: 0, depthMask: true, lastViewport: null };
        const programs = new Map();
        const gl = fakeGl();
        gl.createProgram = () => { const p = { id: programs.size + 1 }; programs.set(p.id, p); return p; };
        gl.useProgram = (p) => { state.prog = p?.id ?? null; };
        gl.bufferSubData = (_t, _off, data, srcOff = 0, len = data.length - srcOff) => { state.uploaded = Float32Array.from(data.subarray(srcOff, srcOff + len)); };
        gl.drawArraysInstanced = (_m, first, _count, n) => draws.push({ prog: state.prog, first, n });
        gl.enableVertexAttribArray = (i) => attribsEnabled.add(i);
        gl.vertexAttribDivisor = (i, d) => divisors.set(i, d);
        gl.vertexAttribPointer = (i, size, _type, _norm, stride, offset) => pointers.set(i, { size, stride, offset });
        gl.bindFramebuffer = (_t, fb) => { state.fb = fb ? fb.id : 0; };
        gl.enable = (cap) => enabledCaps.add(cap);
        gl.disable = (cap) => enabledCaps.delete(cap);
        gl.depthMask = (flag) => { state.depthMask = !!flag; };
        gl.viewport = (x, y, w, h) => { state.lastViewport = [x, y, w, h]; };
        return { gl, state };
    };
    const newGfx = async (gl) => loadGraphics(await moduleFor("graphics", choice), gl);

    const { gl, state } = makeTrackedGl();
    const g = await newGfx(gl);

    // Clear with 0 things does not draw anything and keeps mesh static upload.
    g.frame(new Float32Array(0), 0, Float32Array.of(0, 3, 14), Float32Array.of(0, 0, -1), { width: 800, height: 600, sky: [0.5, 0.6, 0.7], paint: [0.1, 0.2, 0.3] });
    check(state.draws.length === 0, "an empty scene issues no draws");

    // 21-float Thing: pos(3), turn(4), half(3), shade(1), shape(1), look(1), stress_neg(3), stress_pos(3), stress_mid(1), damage(1)
    const put = (arr, idx, x, y, z, shade, shape, look, sNeg = [-1, -1, -1], sPos = [-1, -1, -1], sMid = 0, dmg = 0) =>
        arr.set([x, y, z, 0, 0, 0, 1, 0.5, 0.5, 0.5, shade, shape, look, ...sNeg, ...sPos, sMid, dmg], idx * THING);
    const things = new Float32Array(7 * THING);
    put(things, 0, 0, 1, 0, 1, 0, 9);
    put(things, 1, 0, 1, 25, 1, 0, 1);
    put(things, 2, 0, 1, 6, 1, 0, 4);
    put(things, 3, 0, 1, 0, 1, 0, 4);
    put(things, 4, 1, 1, 0, 1, 1, 7);
    put(things, 5, 0, 1, 25, 1, 0, 4);
    put(things, 6, -1, 1, 0, 1, 0, 1, [0.1, 0.2, 0.3], [0.4, 0.5, 0.6], 0.7, 0.8);

    state.draws.length = 0;
    g.frame(things, 7, Float32Array.of(0, 3, 14), Float32Array.of(0, 0, -1), { width: 800, height: 600, sky: [0.5, 0.6, 0.7], paint: [0.6, 0.06, 0.1] });
    // Expect 2 shadow draws (3 boxes: visible+hidden, 1 ball), 2 solid draws (2 boxes, 1 ball), 1 glass draw (2 panes, hidden omitted).
    check(state.draws.length === 5 && state.draws[0].n === 3 && state.draws[1].n === 1 && state.draws[2].n === 2 && state.draws[3].n === 1 && state.draws[4].n === 2, "culls view, keeps offscreen shadows, and skips offscreen glass");

    // Verify 22-float (88-byte) instance attributes at locations 2..7 with divisor 1.
    const expectedAttrs = [[2, 3, 0], [3, 4, 12], [4, 3, 28], [5, 4, 40], [6, 4, 56], [7, 4, 72]];
    check(
        expectedAttrs.every(([loc, size, off]) => {
            const p = state.pointers.get(loc);
            return state.attribsEnabled.has(loc) && state.divisors.get(loc) === 1 && p && p.size === size && p.stride === 88 && (p.offset % 88) === off;
        }),
        "binds 22-float (88-byte) instance attributes at locations 2..7 with divisor 1",
    );

    // Ordered: 0=hidden box (z=25), 1=box (0,1,0), 2=stressed box (-1,1,0), 3=ball (1,1,0), 4=far glass (0,1,0), 5=near glass (0,1,6).
    const u = state.uploaded;
    check(u.length === 6 * INST && Math.abs(u[0 * INST + 2] - 25) < 1e-4 && Math.abs(u[4 * INST + 2] - 0) < 1e-4 && Math.abs(u[5 * INST + 2] - 6) < 1e-4, "draws far glass before near glass");
    check([1.1, 0.22, 0.15, -1].every((v, i) => Math.abs(u[INST + 10 + i] - v) < 1e-4), "marks opaque cloth for the woven pattern");
    // Stressed timber box keeps base timber RGBA (1.12, 0.92, 0.68, 1.0) in iColour and packs (neg.xyz, mid) at 14..17 and (pos.xyz, dmg) at 18..21.
    const stressedBase = u.subarray(2 * INST + 10, 2 * INST + 14);
    const stressedPacked = u.subarray(2 * INST + 14, 2 * INST + 22);
    const unstressedPacked = u.subarray(1 * INST + 14, 1 * INST + 22);
    check(
        Math.abs(stressedBase[0] - 1.12) < 1e-4 && Math.abs(stressedBase[1] - 0.92) < 1e-4 && Math.abs(stressedBase[2] - 0.68) < 1e-4 && Math.abs(stressedBase[3] - 1.0) < 1e-4
        && [0.1, 0.2, 0.3, 0.7, 0.4, 0.5, 0.6, 0.8].every((v, i) => Math.abs(stressedPacked[i] - v) < 1e-5)
        && [-1, -1, -1, 0, -1, -1, -1, 0].every((v, i) => unstressedPacked[i] === v),
        "keeps base material colour in iColour and packs (neg.xyz, mid) and (pos.xyz, dmg) into iStressNeg/iStressPos",
    );
    check(Math.abs(u[3 * INST + 10] - (0.15 + 0.6 * 0.85)) < 1e-3 && Math.abs(u[4 * INST + 13] - 0.38) < 1e-3, "applies shot paint and glass alpha");
    const cleanExit = (st) => st.fb === 0 && st.depthMask === true && !st.enabledCaps.has(GL_BLEND) && !st.enabledCaps.has(GL_POLYGON_OFFSET_FILL) && st.enabledCaps.has(GL_DEPTH_TEST) && st.enabledCaps.has(GL_CULL_FACE);
    check(cleanExit(state), "leaves clean GL exit state at end of frame");
    const [cx, cy] = g.place(0, 3, 4);
    check(Math.abs(cx - 0.5) < 1e-4 && Math.abs(cy - 0.5) < 1e-4, "projects the point ahead to the centre of the screen");

    // Multi-viewport independence: 4 independent handles with distinct viewport sizes and cameras.
    const specs = [
        { width: 1280, height: 720, eye: Float32Array.of(0, 3, 14), dir: Float32Array.of(0, 0, -1), probe: [0, 3, 4] },
        { width: 640, height: 400, eye: Float32Array.of(4, 3, 14), dir: Float32Array.of(0, 0, -1), probe: [4, 3, 4] },
        { width: 390, height: 422, eye: Float32Array.of(-4, 3, 14), dir: Float32Array.of(0, 0, -1), probe: [-4, 3, 4] },
        { width: 400, height: 300, eye: Float32Array.of(0, 5, 14), dir: Float32Array.of(0, 0, -1), probe: [0, 5, 4] },
    ];
    const handles = await Promise.all(specs.map(async () => {
        const tracked = makeTrackedGl();
        return { ...tracked, gfx: await newGfx(tracked.gl) };
    }));
    handles.forEach((h, i) => {
        const sp = specs[i];
        h.gfx.frame(things, 7, sp.eye, sp.dir, { width: sp.width, height: sp.height, sky: [0.5, 0.6, 0.7], paint: [0.6, 0.06, 0.1] });
    });
    const multiOk = handles.every((h, i) => {
        const sp = specs[i];
        const [px, py] = h.gfx.place(...sp.probe);
        const vp = h.state.lastViewport;
        return vp && vp[0] === 0 && vp[1] === 0 && vp[2] === sp.width && vp[3] === sp.height
            && cleanExit(h.state) && Math.abs(px - 0.5) < 1e-4 && Math.abs(py - 0.5) < 1e-4;
    });
    check(multiOk, "supports 4 independent graphics handles with distinct viewports and clean GL exit state");
    return results;
}

async function independent({ language }) {
    const games = await Promise.all([0, 1, 2, 3].map(() => newGame(language, language)));
    games.forEach((g, i) => g.start(i));
    const before = games.map(g => JSON.stringify(g.state()));
    settle(games[0]);
    games[0].move(1, 1);
    const fired = games[0].fire();
    step(games[0], 10);
    return [[fired && games.slice(1).every((g, i) => JSON.stringify(g.state()) === before[i + 1]),
        "firing in one viewport leaves three other games and worlds unchanged"]];
}

const CHECKS = { independent, trace, rules, room, stands, rests, world, drawing };

if (!isMainThread) {
    parentPort.on("message", async (job) => {
        try {
            parentPort.postMessage({ result: await CHECKS[job.check](job) });
        } catch (error) {
            parentPort.postMessage({ error: error.message });
        }
    });
} else {
    const jobs = [], groups = [];
    const compare = (title, choices) => ALL_PLAYS.forEach((play, index) => {
        const group = { title: `${title}: ${play.name}`, play, runs: choices.map((c) => ({ check: "trace", play: index, ...c })) };
        groups.push(group);
        jobs.push(...group.runs);
    });
    compare("Games on C++ physics", WASM.map((game) => ({ name: NAMES[game], game, physics: "cpp" })));
    compare("Physics", WASM.map((physics) => ({ name: NAMES[physics], game: "cpp", physics })));
    compare("Graphics", WASM.map((graphics) => ({ name: NAMES[graphics], game: "cpp", physics: "cpp", graphics })));
    // Each JS configuration gets a replay of its own. Only Wasm groups compare hashes.
    for (const [game, physics] of [["js", "cpp"], ["cpp", "js"], ["js", "js"]])
        compare(`${NAMES[game]} on ${NAMES[physics]}`, [{ game, physics, name: "Replay" }]);
    const single = (title, list) => list.length && (groups.push({ title, runs: list }), jobs.push(...list));
    for (const language of PARTS.game) single(`${NAMES[language]} split screen`, [{ check: "independent", language }]);
    for (const game of PARTS.game) single(`${NAMES[game]} game`, [{ check: "rules", game }, { check: "room", game }]);
    for (const physics of PARTS.physics) single(`${NAMES[physics]} physics world`, [{ check: "world", physics }]);
    single("Physics rules", [...LEVELS.map((_, level) => ({ check: "stands", physics: "cpp", level })), ...[0, 1, 2].map((level) => ({ check: "rests", physics: "cpp", level, shots: [0, 1, 3, 4] })), ...[3, 4].flatMap((level) => [0, 1, 3, 4].map((shot) => ({ check: "rests", physics: "cpp", level, shots: [shot] })))]);
    for (const graphics of PARTS.graphics) single(`${NAMES[graphics]} graphics`, [{ check: "drawing", graphics }]);

    // Longest first, so that no core is left with a long job at the end.
    const waiting = [...new Set(jobs)].sort((a, b) => (b.level ?? ALL_PLAYS[b.play]?.level ?? 0) - (a.level ?? ALL_PLAYS[a.play]?.level ?? 0));
    const work = async () => {
        const worker = new Worker(new URL(import.meta.url));
        for (let job; (job = waiting.shift());) {
            const from = performance.now();
            const answer = await new Promise((resolve) => {
                worker.once("message", resolve);
                worker.postMessage(job);
            });
            Object.assign(job, answer, { seconds: (performance.now() - from) / 1000 });
        }
        await worker.terminate();
    };
    await Promise.all(Array.from({ length: Math.ceil(availableParallelism() / 2) }, work));

    // JS replays can differ from Wasm. Save them in script order so a change
    // in the solver can be checked against the previous JS implementation.
    if (process.env.JS_TRACES && !jobs.some(j => j.error)) {
        const traces = jobs.filter(j => j.check === "trace" && (j.game === "js" || j.physics === "js"));
        const lines = traces.map(j => JSON.stringify([j.game, j.physics, j.play, j.result]));
        await writeFile(process.env.JS_TRACES, lines.join("\n") + "\n");
    }

    if (process.env.TIMES) for (const j of [...new Set(jobs)].sort((a, b) => b.seconds - a.seconds).slice(0, 12)) console.log(`${j.seconds.toFixed(1)} s  ${j.check} ${j.game ?? ""} ${j.physics ?? ""} ${j.play ?? j.level ?? ""}`);
    let failures = 0;
    const report = (ok, text) => {
        if (!ok) failures++;
        console.log(`${ok ? "ok  " : "FAIL"} ${text}`);
    };
    for (const { title, play, runs } of groups) {
        console.log(`\n${title}`);
        for (const run of runs) if (run.error) report(false, `${run.name ?? run.check}: ${run.error}`);
        if (runs.some((r) => r.error)) continue;
        if (!play) {
            for (const run of runs) for (const [ok, text] of run.result) report(ok, text);
            continue;
        }
        const [first, ...others] = runs, end = first.result.end;
        console.log(`     score ${end.score.toFixed(3)}, ${end.parts} parts, ${end.broken} joints broken, ${end.cracked} cracked, ${end.down} of ${end.dummies} dummies down`);
        report(end.score > 0.01 && end.score < 0.99, "something fell, and rubble still counts");
        for (const other of others) {
            const at = first.result.hashes.findIndex((v, i) => v !== other.result.hashes[i]);
            report(at < 0 && JSON.stringify(end) === JSON.stringify(other.result.end), `${other.name} ${at < 0 ? `matches ${first.name} for ${play.steps} steps` : `differs from ${first.name} at step ${at}`}`);
        }
    }
    console.log(failures ? `\n${failures} failed` : "\nEverything agrees.");
    process.exitCode = failures ? 1 : 0;
}
