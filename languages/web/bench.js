// Times every implementation on the same work. Runs in the page and in Node.
//
// Browser clocks can be as coarse as one millisecond, so nothing short is timed alone: each figure is a long batch
// divided by its size. Rounds rotate the order, so no language always runs first or on a warmer machine.
//
// Every round does exactly the same work, so anything else on the computer can only make a round slower. The fastest
// round is therefore the best estimate; the median shows how disturbed the run was.
import { PHASE, load } from "./load.js";
import { SIEGE } from "./plays.js";

const BATCH = 500;
const silent = { mesh() {}, instances() {}, beginShadow() {}, beginMain() {}, draw() {} };

export const MEASURES = [
    { key: "start", name: "Load", unit: "ms", note: "make a game and build the siege" },
    { key: "whole", name: "Whole game", unit: "ms", note: "physics and rules, for each step of a siege" },
    { key: "physics", name: "Physics", unit: "ms", note: "the shared part, for each step" },
    { key: "rules", name: "Rules", unit: "µs", note: "one tick with the rubble at rest" },
    { key: "draw", name: "Drawing list", unit: "µs", note: "build one frame, without the graphics card" },
];

// Returns the milliseconds spent in physics.
function playSiege(game) {
    let physics = 0;
    game.start(SIEGE.level);
    for (let i = 0; i < SIEGE.steps; i++) {
        for (const [at, shot, target] of SIEGE.shots) {
            if (at !== i) continue;
            game.pick(shot);
            game.aimAt(...target);
            game.fire();
        }
        const before = performance.now();
        game.physics();
        physics += performance.now() - before;
        game.rules();
    }
    return physics;
}

async function measureOnce(module) {
    const clock = () => performance.now();
    let t = clock();
    const game = await load(module, silent);
    game.start(SIEGE.level);
    const start = clock() - t;

    t = clock();
    const physics = playSiege(game) / SIEGE.steps;
    const whole = (clock() - t) / SIEGE.steps;
    if (game.read("phase") !== PHASE.finished) throw new Error("The scripted siege did not finish.");

    t = clock();
    for (let i = 0; i < BATCH; i++) game.rules();
    const rules = ((clock() - t) / BATCH) * 1000;

    t = clock();
    for (let i = 0; i < BATCH; i++) game.draw(1.5);
    const draw = ((clock() - t) / BATCH) * 1000;
    return { start, whole, physics, rules, draw, parts: game.read("parts"), memory: game.memory() };
}

const median = (list) => {
    const s = [...list].sort((a, b) => a - b), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Runs `rounds` timed rounds after one warm-up round.
 * `modules` maps a language to a compiled WebAssembly.Module. `progress(done, total)` may return a promise.
 */
export async function compare(modules, rounds, progress = () => {}) {
    const names = Object.keys(modules);
    const samples = Object.fromEntries(names.map((n) => [n, []]));
    const total = (rounds + 1) * names.length;
    let done = 0;
    for (let r = 0; r <= rounds; r++) {
        for (let i = 0; i < names.length; i++) {
            const name = names[(i + r) % names.length];
            const sample = await measureOnce(modules[name]);
            if (r > 0) samples[name].push(sample);
            await progress(++done, total);
        }
    }
    return Object.fromEntries(names.map((name) => {
        const out = { parts: samples[name][0].parts, memory: Math.max(...samples[name].map((s) => s.memory)) };
        for (const { key } of MEASURES) {
            const values = samples[name].map((s) => s[key]);
            out[key] = { best: Math.min(...values), median: median(values) };
        }
        return [name, out];
    }));
}
