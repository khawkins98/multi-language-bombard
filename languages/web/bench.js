// Times every implementation on the same work. Runs in the page and in Node.
//
// Every round does exactly the same work, so anything else on the computer can only make it slower. The work is cut
// into short blocks, and each block keeps its fastest time over all the rounds. A disturbance then only counts if it
// hits the same block every time. Rounds rotate the order, so no language always runs first or on a warmer machine.
//
// Browser clocks can be as coarse as one millisecond, so blocks are long enough for one step to matter little, and
// the reported spread allows for it.
import { PHASE, loadGame, loadPhysics } from "./load.js";
import { SIEGE } from "./plays.js";

const BLOCK_STEPS = 50;
const RULES_BATCH = 1000;
const DRAW_BATCH = 3000;
const REPEATS = 3;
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

// One round. Each measure gives a list of block times; the same block does the same work in every round.
async function round(module, physicsModule, timePhysics, clock) {
    const blocks = { whole: [], physics: [], rules: [], draw: [], start: [] };
    let t = clock();
    const world = await loadPhysics(physicsModule), game = await loadGame(module, world, silent);
    game.start(SIEGE.level);
    blocks.start.push(clock() - t);

    let physics = 0;
    t = clock();
    for (let i = 0; i < SIEGE.steps; i++) {
        for (const [at, shot, target] of SIEGE.shots) {
            if (at !== i) continue;
            game.pick(shot);
            game.aimAt(...target);
            game.fire();
        }
        if (timePhysics) {
            const before = clock();
            game.step();
            physics += clock() - before;
        } else {
            game.step();
        }
        game.rules();
        if ((i + 1) % BLOCK_STEPS === 0) {
            const now = clock();
            blocks.whole.push(now - t);
            blocks.physics.push(physics);
            physics = 0;
            t = now;
        }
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
    const fastest = (key) => rounds[0].blocks[key].map((_, i) => Math.min(...rounds.map((r) => r.blocks[key][i])));
    const sum = (list) => list.reduce((a, b) => a + b, 0);
    return {
        whole: sum(fastest("whole")) / SIEGE.steps,
        physics: sum(fastest("physics")) / SIEGE.steps,
        rules: (Math.min(...fastest("rules")) / RULES_BATCH) * 1000,
        draw: (Math.min(...fastest("draw")) / DRAW_BATCH) * 1000,
        start: fastest("start")[0],
    };
}

/**
 * Runs `rounds` timed rounds (at least two) after one warm-up round, and returns for each language the figures in MEASURES plus
 * `parts`, `memory` and `spread`: how far apart the odd and even rounds are, as a fraction of each figure,
 * plus one step of the clock.
 * `physics` is missing when the clock is too coarse to time it. `modules` maps a language to its
 * game, compiled; `physicsModule` is what they all run on. `progress(done, total)` may return a promise. `clock` answers in milliseconds.
 */
export async function compare(modules, physicsModule, rounds, progress = () => {}, clock = () => performance.now()) {
    if (!(rounds >= 2)) throw new Error("The timing needs at least two rounds.");
    const names = Object.keys(modules);
    const step = clockStep(clock), timePhysics = step < 0.2;
    const kept = Object.fromEntries(names.map((n) => [n, []]));
    const total = (rounds + 1) * names.length;
    let done = 0;
    for (let r = 0; r <= rounds; r++) {
        for (let i = 0; i < names.length; i++) {
            const name = names[(i + r) % names.length];
            const result = await round(modules[name], physicsModule, timePhysics, clock);
            if (r > 0) kept[name].push(result);
            await progress(++done, total);
        }
    }
    return Object.fromEntries(names.map((name) => {
        const all = kept[name], figures = estimate(all);
        const odd = estimate(all.filter((_, i) => i % 2 === 0)), even = estimate(all.filter((_, i) => i % 2 === 1));
        const spread = Object.fromEntries(Object.keys(figures).map((k) => {
            const block = Math.min(...all[0].blocks[k]);
            return [k, Math.abs(odd[k] - even[k]) / figures[k] + step / block];
        }));
        if (!timePhysics) delete figures.physics;
        return [name, { ...figures, spread, parts: all[0].parts, memory: Math.max(...all.map((r) => r.memory)) }];
    }));
}
