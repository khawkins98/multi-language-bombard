// Times every implementation on the same work. Runs in the page and in Node.
//
// Every round does exactly the same work, so anything else on the computer can only make it slower. The work is cut
// into short blocks, and each block keeps its fastest time over all the rounds. A disturbance then only counts if it
// hits the same block every time. Rounds rotate the order, so no language always runs first or on a warmer machine.
//
// Browser clocks can be as coarse as one millisecond, so blocks are long enough for one step to matter little, and
// the reported spread allows for it.
import { PHASE, loadGame, loadPhysics } from "./load.js";
import { PLAYS, SIEGE } from "./plays.js";

const BLOCK_STEPS = 50;
const RULES_BATCH = 1000;
const DRAW_BATCH = 3000;
const GFX_BATCH = 10;
const GFX_REPEATS = 2;
const REPEATS = 3;
const PHYS_STEPS = 200;
const MIX_STEPS = 50;
const MANOR = PLAYS[6];
const silent = { frame() {} };

export const MEASURES = [
    { key: "whole", name: "Whole game", unit: "ms", note: "each step of a siege, nearly all of it physics" },
    { key: "physics", name: "Physics", unit: "ms", note: "the shared part of that" },
    { key: "rules", name: "Rules", unit: "µs", note: "one tick at rest, mostly spent asking the shared physics" },
    { key: "draw", name: "Drawing list", unit: "µs", note: "one frame, nearly all of it the language's own work" },
    { key: "start", name: "Start", unit: "ms", note: "make a game and build the siege" },
];

// The smallest step the clock can show, in milliseconds.
function clockStep(clock) {
    let smallest = Infinity;
    for (let i = 0; i < 5; i++) {
        const a = clock();
        let b = a;
        while (b === a) b = clock();
        smallest = Math.min(smallest, b - a);
    }
    return smallest;
}

const minBlocks = (rounds, key) => rounds[0].blocks[key].map((_, i) => Math.min(...rounds.map((r) => r.blocks[key][i])));
const sum = (list) => list.reduce((a, b) => a + b, 0);

async function runSeries(names, rounds, runOne, summarise, progress, step) {
    if (!(rounds >= 2)) throw new Error("The timing needs at least two rounds.");
    const kept = Object.fromEntries(names.map((n) => [n, []]));
    const total = (rounds + 1) * names.length;
    let done = 0;
    for (let r = 0; r <= rounds; r++) {
        for (let i = 0; i < names.length; i++) {
            const name = names[(i + r) % names.length];
            const result = await runOne(name);
            if (r > 0) kept[name].push(result);
            await progress(++done, total);
        }
    }
    return Object.fromEntries(names.map((name) => {
        const all = kept[name], figures = summarise(all);
        const odd = summarise(all.filter((_, i) => i % 2 === 0)), even = summarise(all.filter((_, i) => i % 2 === 1));
        const spread = Object.fromEntries(Object.keys(figures).map((k) => {
            const block = Math.min(...all[0].blocks[k]);
            return [k, Math.abs(odd[k] - even[k]) / figures[k] + step / block];
        }));
        return [name, { ...figures, spread, parts: all[0].parts, memory: Math.max(...all.map((r) => r.memory)) }];
    }));
}

function playShots(game, play, steps, onStep, clock) {
    let t = clock(), extra = 0;
    const blocks = [];
    for (let i = 0; i < steps; i++) {
        for (const [at, shot, target] of play.shots) {
            if (at !== i) continue;
            game.pick(shot);
            game.aimAt(...target);
            game.fire();
        }
        extra += onStep(i) ?? 0;
        if ((i + 1) % BLOCK_STEPS === 0) {
            const now = clock();
            blocks.push({ total: now - t, extra });
            extra = 0;
            t = now;
        }
    }
    return blocks;
}

// One round of the game benchmark on `SIEGE`.
async function round(module, physicsModule, timePhysics, clock) {
    const blocks = { whole: [], physics: [], rules: [], draw: [], start: [] };
    let t = clock();
    const world = await loadPhysics(physicsModule), game = await loadGame(module, world, silent);
    game.start(SIEGE.level);
    blocks.start.push(clock() - t);

    for (const b of playShots(game, SIEGE, SIEGE.steps, () => {
        let p = 0;
        if (timePhysics) {
            const before = clock();
            game.step();
            p = clock() - before;
        } else {
            game.step();
        }
        game.rules();
        return p;
    }, clock)) {
        blocks.whole.push(b.total);
        blocks.physics.push(b.extra);
    }
    if (game.read("phase") !== PHASE.finished) throw new Error("The scripted siege did not finish.");

    for (let r = 0; r < REPEATS; r++) {
        t = clock();
        for (let i = 0; i < RULES_BATCH; i++) game.rules();
        blocks.rules.push(clock() - t);
        t = clock();
        for (let i = 0; i < DRAW_BATCH; i++) game.draw({});
        blocks.draw.push(clock() - t);
    }
    return { blocks, parts: game.read("parts"), memory: game.memory() + world.memory() };
}

function estimate(rounds) {
    return {
        whole: sum(minBlocks(rounds, "whole")) / SIEGE.steps,
        physics: sum(minBlocks(rounds, "physics")) / SIEGE.steps,
        rules: (Math.min(...minBlocks(rounds, "rules")) / RULES_BATCH) * 1000,
        draw: (Math.min(...minBlocks(rounds, "draw")) / DRAW_BATCH) * 1000,
        start: minBlocks(rounds, "start")[0],
    };
}

/**
 * Runs `rounds` timed rounds (at least two) after one warm-up round, and returns for each language the figures in MEASURES plus
 * `parts`, `memory` and `spread`: how far apart the odd and even rounds are, as a fraction of each figure,
 * plus one step of the clock.
 */
export async function compare(modules, physicsModule, rounds, progress = () => {}, clock = () => performance.now()) {
    const step = clockStep(clock), timePhysics = step < 0.2;
    const out = await runSeries(Object.keys(modules), rounds, (name) => round(modules[name], physicsModule, timePhysics, clock), estimate, progress, step);
    if (!timePhysics) for (const v of Object.values(out)) delete v.physics;
    return out;
}

/** Times physics engines alone over `MIX_STEPS` of Small manor, in ms per step. */
export async function comparePhysics(physicsModules, gameModule, rounds, progress = () => {}, clock = () => performance.now()) {
    const step = clockStep(clock);
    return runSeries(Object.keys(physicsModules), rounds, async (name) => {
        const world = await loadPhysics(physicsModules[name]), game = await loadGame(gameModule, world, silent);
        game.start(MANOR.level);
        const blocks = playShots(game, MANOR, PHYS_STEPS, () => (game.step(), game.rules(), 0), clock).map((b) => b.total);
        return { blocks: { physics: blocks }, parts: game.read("parts"), memory: world.memory() };
    }, (all) => ({ physics: sum(minBlocks(all, "physics")) / PHYS_STEPS }), progress, step);
}

/** Times graphics backends alone on a mid-collapse snapshot of `SIEGE`, in ms per frame. */
export async function compareGraphics(graphicsFactories, gameModule, physicsModule, rounds, progress = () => {}, clock = () => performance.now()) {
    let snap = null;
    const capture = { frame: (things, count, eye, direction, options) => (snap = { things: Float32Array.from(things), count, eye: Float32Array.from(eye), direction: Float32Array.from(direction), options }) };
    const world = await loadPhysics(physicsModule), game = await loadGame(gameModule, world, capture);
    game.start(SIEGE.level);
    for (let i = 0; i < 300; i++) {
        for (const [at, shot, target] of SIEGE.shots) if (at === i) { game.pick(shot); game.aimAt(...target); game.fire(); }
        game.step();
        game.rules();
    }
    game.draw({ width: 1280, height: 800, stress: false, sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] });

    const instances = {};
    for (const [name, create] of Object.entries(graphicsFactories)) instances[name] = await create();
    const step = clockStep(clock);
    return runSeries(Object.keys(instances), rounds, async (name) => {
        const gfx = instances[name], list = [];
        for (let r = 0; r < GFX_REPEATS; r++) {
            const t = clock();
            for (let i = 0; i < GFX_BATCH; i++) gfx.frame(snap.things, snap.count, snap.eye, snap.direction, snap.options);
            list.push(clock() - t);
            await new Promise((res) => setTimeout(res, 0));
        }
        return { blocks: { frame: list }, parts: snap.count, memory: gfx.memory?.() ?? 0 };
    }, (all) => ({ frame: Math.min(...minBlocks(all, "frame")) / GFX_BATCH }), progress, step);
}

/** Times full stacks (`{ game, physics, graphics }`) end to end over `MIX_STEPS` of Small manor, in ms per step. */
export async function compareMixes(mixes, rounds, progress = () => {}, clock = () => performance.now()) {
    const step = clockStep(clock);
    const drawOpts = { width: 1280, height: 800, stress: false, sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] };
    return runSeries(Object.keys(mixes), rounds, async (name) => {
        const { game: gm, physics: pm, graphics: createGfx } = mixes[name];
        const world = await loadPhysics(pm), gfx = await createGfx(), game = await loadGame(gm, world, gfx);
        game.start(MANOR.level);
        const blocks = playShots(game, MANOR, MIX_STEPS, () => (game.step(), game.rules(), game.draw(drawOpts), 0), clock).map((b) => b.total);
        return { blocks: { whole: blocks }, parts: game.read("parts"), memory: game.memory() + world.memory() + (gfx.memory?.() ?? 0) };
    }, (all) => ({ whole: sum(minBlocks(all, "whole")) / MIX_STEPS }), progress, step);
}
