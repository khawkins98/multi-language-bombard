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
const FRAME_BATCH = 500;
const REPEATS = 3;
const VIEW = { width: 1280, height: 800, stress: false, sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] };
const silent = { frame() {} };

/**
 * What the physics is timed on. The first shot is at step 160. The steps before it, when a level settles and then
 * sleeps, run but do not count, and they give the browser time to optimise the code.
 */
export const COLLAPSES = {
    small: { play: PLAYS[6], stages: { collapse: [150, 500], rubble: [500, 900] } },
    manor: { play: PLAYS[7], stages: { collapse: [150, 500] } },
    great: { play: PLAYS[8], stages: { collapse: [150, 300] } },
};

export const MEASURES = [
    { key: "whole", name: "Whole game", unit: "ms", note: "each step of a siege on Box3D, nearly all of it physics" },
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
// Lets the page draw and answer between blocks.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

// `unused` rounds come first and are thrown away, for work that does not warm up by itself.
async function runSeries({ names, rounds, unused, runOne, summarise, progress, step }) {
    if (!(rounds >= 2)) throw new Error("The timing needs at least two rounds.");
    const kept = Object.fromEntries(names.map((n) => [n, []]));
    for (let r = 0; r < unused + rounds; r++) {
        for (let i = 0; i < names.length; i++) {
            const name = names[(i + r) % names.length], result = await runOne(name);
            if (r >= unused) kept[name].push(result);
            await progress();
        }
    }
    return Object.fromEntries(names.map((name) => {
        const all = kept[name], figures = summarise(all);
        const odd = summarise(all.filter((_, i) => i % 2 === 0)), even = summarise(all.filter((_, i) => i % 2 === 1));
        const spread = Object.fromEntries(Object.keys(figures).map((k) => {
            const block = sum(all[0].blocks[k]) / all[0].blocks[k].length;
            return [k, figures[k] > 0 && block > 0 ? Math.abs(odd[k] - even[k]) / figures[k] + step / block : 1];
        }));
        return [name, { ...figures, spread, parts: all[0].parts, memory: Math.max(...all.map((r) => r.memory)) }];
    }));
}

// Plays a scripted game up to step `to`, and times it in blocks from step `from`. What `onStep` returns is added up as `extra`.
async function playShots(game, play, [from, to], onStep, clock) {
    const blocks = [];
    let t = clock(), extra = 0;
    for (let i = 0; i < to; i++) {
        for (const [at, shot, target] of play.shots) {
            if (at !== i) continue;
            game.pick(shot);
            game.aimAt(...target);
            game.fire();
        }
        extra += onStep(i) ?? 0;
        if ((i + 1) % BLOCK_STEPS !== 0) continue;
        if (i >= from) blocks.push({ total: clock() - t, extra });
        await breathe();
        extra = 0;
        t = clock();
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

    for (const b of await playShots(game, SIEGE, [0, SIEGE.steps], () => {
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
 * Times games on one physics engine. Runs `rounds` timed rounds (at least two) after an unused one, and returns for
 * each language the figures in MEASURES plus `parts`, `memory` and `spread`: how far apart the odd and even rounds
 * are, as a fraction of each figure, plus one step of the clock for each block. `modules` maps a language to its game, compiled.
 * `physics` is missing when the clock is too coarse to time it. `progress()` may return a promise, and `clock`
 * answers in milliseconds. The other functions here work the same way.
 */
export async function compare(modules, physicsModule, rounds, progress = () => {}, clock = () => performance.now()) {
    const step = clockStep(clock), timePhysics = step < 0.2;
    const out = await runSeries({
        names: Object.keys(modules), rounds, unused: 1, summarise: estimate, progress, step,
        runOne: (name) => round(modules[name], physicsModule, timePhysics, clock),
    });
    if (!timePhysics) for (const v of Object.values(out)) delete v.physics;
    return out;
}

/** Times physics engines under one game, whose rules are included. Gives milliseconds a step for each stage. */
export async function comparePhysics(physicsModules, gameModule, { play, stages }, rounds, progress = () => {}, clock = () => performance.now()) {
    const first = Math.min(...Object.values(stages).map(([from]) => from)), last = Math.max(...Object.values(stages).map(([, to]) => to));
    return runSeries({
        names: Object.keys(physicsModules), rounds, unused: 0, progress, step: clockStep(clock),
        runOne: async (name) => {
            const world = await loadPhysics(physicsModules[name]), game = await loadGame(gameModule, world, silent);
            game.start(play.level);
            const times = (await playShots(game, play, [first, last], () => (game.step(), game.rules(), 0), clock)).map((b) => b.total);
            const blocks = Object.fromEntries(Object.entries(stages).map(([stage, ends]) => [stage, times.slice(...ends.map((at) => (at - first) / BLOCK_STEPS))]));
            return { blocks, parts: game.read("parts"), memory: world.memory() };
        },
        summarise: (all) => Object.fromEntries(Object.entries(stages).map(([stage, [from, to]]) => [stage, sum(minBlocks(all, stage)) / (to - from)])),
    });
}

/** Takes every WebGL call and does nothing, so that only a graphics module's own work and its calls are timed. */
export function idleWebGl() {
    const nothing = () => {}, make = () => ({}), gl = { VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, LINK_STATUS: 0x8b82, getProgramParameter: () => true };
    for (const name of ["Shader", "Program", "Texture", "Framebuffer", "Buffer", "VertexArray"]) gl[`create${name}`] = make;
    gl.getUniformLocation = make;
    for (const name of [
        "shaderSource", "compileShader", "attachShader", "linkProgram", "bindTexture", "texStorage2D", "texParameteri", "bindFramebuffer", "framebufferTexture2D",
        "bindVertexArray", "bindBuffer", "bufferData", "bufferSubData", "enableVertexAttribArray", "vertexAttribPointer", "vertexAttribDivisor", "activeTexture",
        "viewport", "enable", "disable", "polygonOffset", "clearColor", "clear", "useProgram", "uniform1i", "uniform3f", "uniformMatrix4fv", "blendFunc", "depthMask",
        "drawArraysInstanced",
    ]) gl[name] = nothing;
    return gl;
}

/** Times graphics modules on one moment of the siege, in milliseconds a frame. `graphics` maps a name to a module that draws on `idleWebGl()`. */
export async function compareGraphics(graphics, gameModule, physicsModule, rounds, progress = () => {}, clock = () => performance.now()) {
    let seen = null;
    const keep = { frame: (things, count, eye, direction, options) => (seen = [things.slice(), count, eye.slice(), direction.slice(), options]) };
    const world = await loadPhysics(physicsModule), game = await loadGame(gameModule, world, keep);
    game.start(SIEGE.level);
    await playShots(game, SIEGE, [0, 300], () => (game.step(), game.rules(), 0), clock);
    game.draw(VIEW);
    return runSeries({
        names: Object.keys(graphics), rounds, unused: 1, progress, step: clockStep(clock),
        runOne: async (name) => {
            const g = graphics[name], frame = [];
            for (let r = 0; r < REPEATS; r++) {
                const t = clock();
                for (let i = 0; i < FRAME_BATCH; i++) g.frame(...seen);
                frame.push(clock() - t);
                await breathe();
            }
            return { blocks: { frame }, parts: seen[1], memory: g.memory?.() ?? 0 };
        },
        summarise: (all) => ({ frame: Math.min(...minBlocks(all, "frame")) / FRAME_BATCH }),
    });
}

/** Times `{ game, physics, graphics }` together while the small manor comes down, in milliseconds for a step and a frame. */
export async function compareMixes(mixes, rounds, progress = () => {}, clock = () => performance.now()) {
    const { play, stages: { collapse } } = COLLAPSES.small;
    return runSeries({
        names: Object.keys(mixes), rounds, unused: 0, progress, step: clockStep(clock),
        runOne: async (name) => {
            const { game: gameModule, physics, graphics } = mixes[name];
            const world = await loadPhysics(physics), game = await loadGame(gameModule, world, graphics);
            game.start(play.level);
            const whole = (await playShots(game, play, collapse, () => (game.step(), game.rules(), game.draw(VIEW), 0), clock)).map((b) => b.total);
            return { blocks: { whole }, parts: game.read("parts"), memory: game.memory() + world.memory() + (graphics.memory?.() ?? 0) };
        },
        summarise: (all) => ({ whole: sum(minBlocks(all, "whole")) / (collapse[1] - collapse[0]) }),
    });
}
