// Plays the same games in every implementation and checks that they agree to the last bit, then checks the rules in
// ../CONTRACT.md one at a time. Usage: node tools/conformance.mjs
import { readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { createGraphics } from "../web/graphics.js";
import { LEVELS, NAMES, PARTS, PHASE, SHOTS, loadGame, loadGraphics, loadPhysics } from "../web/load.js";
import { PLAYS } from "../web/plays.js";

const MAX_SLOTS = 12000;
const files = {};
const wasm = (name) => (files[name] ??= readFile(new URL(`../dist/${name}.wasm`, import.meta.url)).then((bytes) => WebAssembly.compile(bytes)));
const newPhysics = async (choice) => loadPhysics(await wasm(`physics-${choice}`));
const nothing = { frame() {} };
const newGame = async (choice, physics, graphics = nothing, play) => loadGame(await wasm(`game-${choice}`), typeof physics === "string" ? await newPhysics(physics) : physics, graphics, play);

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
const settle = (game) => { while (game.read("phase") === PHASE.settling) step(game); };
function shoot(game, shot, target) {
    game.pick(shot);
    game.aimAt(...target);
    return game.fire();
}

// Plays one scripted game and keeps the hash after every step.
async function trace({ game: language, physics, graphics, play: index }) {
    const play = PLAYS[index], record = recorder();
    let screen = record.graphics;
    if (graphics) {
        const gl = fakeGl(record.add, record.floats, record.str);
        screen = await loadGraphics(await wasm(`graphics-${graphics}`), gl);
    }
    const game = await newGame(language, physics, screen, record.play);
    game.start(play.level);
    const hashes = [];
    for (let i = 0; i < play.steps; i++) {
        for (const [at, shot, target] of play.shots) if (at === i && !shoot(game, shot, target)) throw new Error(`could not fire at step ${i}`);
        step(game);
        game.draw({ width: i % 2 ? 1280 : 390, height: i % 2 ? 720 : 844, stress: i % 2 === 1, sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] });
        if (graphics) {
            record.floats(Float32Array.from(screen.place(0, 1, 0)));
            record.floats(Float32Array.from(screen.place(game.read("ringX"), game.read("ringY"), game.read("ringZ"))));
        }
        hashes.push(record.value());
    }
    return { hashes, end: game.state() };
}

// Every check answers with a list of [passed, what it checked].

/** The rules of the game, on one kind of physics. */
async function rules({ game: language }) {
    const results = [], check = (ok, text) => results.push([ok, text]);
    const game = await newGame(language, "box3d");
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

    game.start(2);
    settle(game);
    shoot(game, SHOTS.indexOf("Bouncy ball"), [0, 2, 2.2]);
    step(game, 200);
    check(game.read("moving") > 0 && game.read("cracked") === 0, "a bouncy ball cracks nothing");

    game.start(1, true);
    settle(game);
    let fired = 0;
    for (let i = 0; i < 5; i++) {
        game.pick(2);
        if (game.fire()) fired++;
        step(game, 60);
    }
    check(fired === 5 && game.read("shots") === 2 && game.read("bombs") === 1, "free play never runs out");

    // Both numbers come from outside, so every version has to treat a strange one the same way.
    game.start(3);
    const siege = game.read("parts"), strange = [-1, LEVELS.length, 99];
    check(strange.every((n) => (game.start(n), game.read("parts") === siege)), "an unknown level is the siege");
    settle(game);
    const ring = (shot) => (game.pick(shot), step(game), `${game.read("ringY")} ${game.read("ringZ")}`);
    check(ring(0) !== ring(3) && [-1, SHOTS.length, 99].every((n) => ring(n) === ring(0)), "an unknown shot is an iron ball");
    return results;
}

/** What happens when the physics has room for only so many more balls. */
async function room({ game: language }) {
    const results = [];
    for (const [spare, expected] of [[0, 0], [5, 5], [40, 40]]) {
        const real = await newPhysics("box3d");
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
    check(slot === MAX_SLOTS - 1 && x.phys_ball(h, 0, 1, 0, 0, 0, 0, 0.1, 1000, 0) === -1 && x.phys_chunk(h, 0, 0, 0, 0, 0.1, 0.1, 0.1, 1000) === -1, `there is room for ${MAX_SLOTS} parts and no more`);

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

    x.phys_reset(h);
    box([0, 1, 0], [1, 1, 0.5]);
    const point = new Float32Array(3);
    into(point);
    check(x.phys_ray(h, 0, 1, 10, 0, 1, -10) === 1 && Math.abs(point[2] - 0.5) < 1e-3, "a ray stops at the first thing in its way");
    into(point);
    check(x.phys_ray(h, 3, 1, 10, 3, -1, -10) === 1 && Math.abs(point[1]) < 1e-3, "or at the ground");
    check(x.phys_ray(h, 3, 1, 10, 3, 1, -10) === 0, "or nowhere");
    return results;
}

/** What a graphics module must do: order passes, keep shadows behind the camera, sort panes back to front, and project points. */
async function drawing({ graphics: choice }) {
    const results = [], check = (ok, text) => results.push([ok, text]);
    const draws = [];
    let uploaded = new Float32Array(0), prog = null;
    const programs = new Map();
    const gl = fakeGl();
    gl.createProgram = () => { const p = { id: programs.size + 1 }; programs.set(p.id, p); return p; };
    gl.useProgram = (p) => { prog = p?.id ?? null; };
    gl.bufferSubData = (_t, _off, data, srcOff = 0, len = data.length - srcOff) => { uploaded = Float32Array.from(data.subarray(srcOff, srcOff + len)); };
    gl.drawArraysInstanced = (_m, first, _count, n) => draws.push({ prog, first, n });
    const g = choice === "js" ? createGraphics(gl) : await loadGraphics(await wasm(`graphics-${choice}`), gl);

    // Clear with 0 things does not draw anything and keeps mesh static upload.
    g.frame(new Float32Array(0), 0, Float32Array.of(0, 3, 14), Float32Array.of(0, 0, -1), { width: 800, height: 600, sky: [0.5, 0.6, 0.7], paint: [0.1, 0.2, 0.3] });
    check(draws.length === 0, "an empty scene issues no draws");

    // 0: box in view, 1: box behind camera, 2: near glass (z=6), 3: far glass (z=0), 4: shot (paint), 5: glass behind camera, 6: stressed box
    const put = (arr, idx, x, y, z, shade, shape, look, stress) => arr.set([x, y, z, 0, 0, 0, 1, 0.5, 0.5, 0.5, shade, shape, look, stress], idx * 14);
    const things = new Float32Array(7 * 14);
    put(things, 0, 0, 1, 0, 1, 0, 1, -1);
    put(things, 1, 0, 1, 25, 1, 0, 1, -1);
    put(things, 2, 0, 1, 6, 1, 0, 4, -1);
    put(things, 3, 0, 1, 0, 1, 0, 4, -1);
    put(things, 4, 1, 1, 0, 1, 1, 7, -1);
    put(things, 5, 0, 1, 25, 1, 0, 4, -1);
    put(things, 6, -1, 1, 0, 1, 0, 1, 1);

    draws.length = 0;
    g.frame(things, 7, Float32Array.of(0, 3, 14), Float32Array.of(0, 0, -1), { width: 800, height: 600, sky: [0.5, 0.6, 0.7], paint: [0.6, 0.06, 0.1] });
    // Expect 2 shadow draws (3 boxes: visible+hidden, 1 ball), 2 solid draws (2 boxes, 1 ball), 1 glass draw (2 panes, hidden omitted).
    check(draws.length === 5 && draws[0].n === 3 && draws[1].n === 1 && draws[2].n === 2 && draws[3].n === 1 && draws[4].n === 2, "culls view, keeps offscreen shadows, and skips offscreen glass");
    // Ordered: 0=hidden box (z=25), 1=box (0), 2=stressed box (-1,1,0), 3=ball (1,1,0), 4=far glass (0,1,0), 5=near glass (0,1,6).
    check(Math.abs(uploaded[0 * 14 + 2] - 25) < 1e-4 && Math.abs(uploaded[4 * 14 + 2] - 0) < 1e-4 && Math.abs(uploaded[5 * 14 + 2] - 6) < 1e-4, "draws far glass before near glass");
    check(Math.abs(uploaded[2 * 14 + 10] - 0.78) < 1e-3 && Math.abs(uploaded[3 * 14 + 10] - (0.15 + 0.6 * 0.85)) < 1e-3 && Math.abs(uploaded[4 * 14 + 13] - 0.38) < 1e-3, "applies stress heat, shot paint and glass alpha");
    const [cx, cy] = g.place(0, 3, 4);
    check(Math.abs(cx - 0.5) < 1e-4 && Math.abs(cy - 0.5) < 1e-4, "projects the point ahead to the centre of the screen");
    return results;
}

const CHECKS = { trace, rules, room, stands, rests, world, drawing };

if (!isMainThread) {
    parentPort.on("message", async (job) => {
        try {
            parentPort.postMessage({ result: await CHECKS[job.check](job) });
        } catch (error) {
            parentPort.postMessage({ error: error.message });
        }
    });
} else {
    // Games play on Box3D and on one of ours. Our physics and graphics are compared by playing the C++ game on each.
    const ours = PARTS.physics.filter((p) => p !== "box3d");
    const ourGraphics = PARTS.graphics.filter((g) => g !== "js");
    const jobs = [], groups = [];
    const compare = (title, choices) => PLAYS.forEach((play, index) => {
        const group = { title: `${title}: ${play.name}`, play, runs: choices.map((c) => ({ check: "trace", play: index, ...c })) };
        groups.push(group);
        jobs.push(...group.runs);
    });
    for (const physics of ["box3d", ...ours.slice(0, 1)]) compare(`Games on ${NAMES[physics]}${physics === "box3d" ? "" : " physics"}`, PARTS.game.map((game) => ({ name: NAMES[game], game, physics })));
    if (ours.length > 1) compare("Our physics", ours.map((physics) => ({ name: NAMES[physics], game: "cpp", physics })));
    if (ourGraphics.length > 1) compare("Our graphics", ourGraphics.map((graphics) => ({ name: NAMES[graphics], game: "cpp", physics: "box3d", graphics })));
    const single = (title, list) => list.length && (groups.push({ title, runs: list }), jobs.push(...list));
    for (const game of PARTS.game) single(`${NAMES[game]} game`, [{ check: "rules", game }, { check: "room", game }]);
    for (const physics of ["box3d", ...ours.slice(0, 1)]) single(`${NAMES[physics]} physics`, [{ check: "world", physics }, ...LEVELS.map((_, level) => ({ check: "stands", physics, level })), ...[0, 1, 2].map((level) => ({ check: "rests", physics, level, shots: [0, 1, 3, 4] })), ...[3, 4].flatMap((level) => [0, 1, 3, 4].map((shot) => ({ check: "rests", physics, level, shots: [shot] })))]);
    for (const graphics of PARTS.graphics) single(`${NAMES[graphics]} graphics`, [{ check: "drawing", graphics }]);

    // Longest first, so that no core is left with a long job at the end.
    const waiting = [...new Set(jobs)].sort((a, b) => (b.level ?? PLAYS[b.play]?.level ?? 0) - (a.level ?? PLAYS[a.play]?.level ?? 0));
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
