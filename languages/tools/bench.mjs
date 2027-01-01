// Times every part in Node and prints tables.
// Usage: node tools/bench.mjs [rounds, at least 2] [game] [physics] [manors] [graphics] [mixes]
// For a separate JS memory sample run node --expose-gc tools/bench.mjs 4 heap.
// Naming some sections runs only those. Run them one after another, never at once.
import { readFile } from "node:fs/promises";
import { cpus } from "node:os";
import { gzipSync } from "node:zlib";
import { COLLAPSES, MEASURES, compare, compareGraphics, compareMixes, comparePhysics, idleWebGl, playShots } from "../web/bench.js";
import { JS_FILES, LEVELS, NAMES, PARTS, loadGame, loadPhysics, loadGraphics } from "../web/load.js";

const rounds = Number(process.argv[2] ?? 4), wanted = process.argv.slice(3);
const code = {}, zipped = {};
for (const [part, choices] of Object.entries(PARTS)) {
    code[part] = {};
    for (const choice of choices) {
        if (choice === "js") {
            code[part].js = "js";
            let total = 0;
            for (const file of JS_FILES[part]) {
                const bytes = await readFile(new URL(`../web/${file}`, import.meta.url));
                total += gzipSync(bytes, { level: 9 }).length;
            }
            zipped[`${part}-js`] = total;
            continue;
        }
        const bytes = await readFile(new URL(`../dist/${part}-${choice}.wasm`, import.meta.url));
        code[part][choice] = await WebAssembly.compile(bytes);
        zipped[`${part}-${choice}`] = gzipSync(bytes, { level: 9 }).length;
    }
}
const screens = {};
for (const [choice, module] of Object.entries(code.graphics)) screens[choice] = await loadGraphics(module, idleWebGl());

// This thread's own processor time, which leaves out time spent waiting for other programs.
const clock = () => {
    const { user, system } = process.threadCpuUsage();
    return (user + system) / 1000;
};
const pass = () => {};
const row = (name, cells) => console.log(name.padEnd(28) + cells.map((c) => String(c).padEnd(16)).join(""));
const head = (title, choices) => { console.log(`\n${title}`); row("", choices.map((c) => NAMES[c])); };
const figures = (results, choices, key, scale = 1) => choices.map(c => {
    const value = results[c][key];
    if (value === undefined) return "n/a (clock)";
    return `${(value * scale).toPrecision(3)} (${Math.round(results[c].spread[key] * 100)}%)`;
});
const megabytes = (results, choices) => choices.map((c) => c === "js" ? "-" : (results[c].memory / 1048576).toFixed(1));
const kilobytes = (part, choices) => choices.map((c) => (zipped[`${part}-${c}`] / 1000).toFixed(1));

async function physics({ play, stages }) {
    const results = await comparePhysics(code.physics, code.game.cpp, { play, stages }, rounds, pass, clock);
    head(`Physics as the ${LEVELS[play.level].toLowerCase()} comes down, with the C++ game's rules`, PARTS.physics);
    for (const [stage, [from, to]] of Object.entries(stages)) row(`Steps ${from} to ${to}, ms each`, figures(results, PARTS.physics, stage));
    row("Wasm memory, MiB", megabytes(results, PARTS.physics));
}

const SECTIONS = {
    async game() {
        const results = await compare(code.game, code.physics.cpp, rounds, pass, clock);
        head("Game, on C++ physics", PARTS.game);
        for (const { key, name, unit } of MEASURES) row(`${name}, ${unit}`, figures(results, PARTS.game, key));
        row("Compressed, KB", kilobytes("game", PARTS.game));
    },
    async physics() {
        await physics(COLLAPSES.small);
        row("Compressed, KB", kilobytes("physics", PARTS.physics));
    },
    async manors() {
        await physics(COLLAPSES.manor);
        await physics(COLLAPSES.great);
    },
    async graphics() {
        const results = await compareGraphics(screens, code.game.cpp, code.physics.cpp, rounds, pass, clock);
        head(`Graphics, ${results.js.parts.toLocaleString("en")} things, without WebGL's share`, PARTS.graphics);
        row("Frame, µs", figures(results, PARTS.graphics, "frame", 1000));
        row("Compressed, KB", kilobytes("graphics", PARTS.graphics));
    },
    async mixes() {
        const mixes = Object.fromEntries(PARTS.game.map((l) => [l, { game: code.game[l], physics: code.physics[l], graphics: screens[l] }]));
        const results = await compareMixes(mixes, rounds, pass, clock);
        head("All three parts in one language, small manor", PARTS.game);
        row("Step and frame, ms", figures(results, PARTS.game, "whole"));
        row("Wasm memory, MiB", megabytes(results, PARTS.game));
        row("Compressed total, KB", PARTS.game.map(c =>
            (Object.keys(PARTS).reduce((sum, part) => sum + zipped[`${part}-${c}`], 0) / 1000).toFixed(1)));
    },
};

// Linear memory cannot describe JS objects. Take a separate, untimed sample
// after a warm-up, retaining the whole world until after the second collection.
async function heap() {
    if (!global.gc) throw new Error("Run the heap sample with node --expose-gc.");
    const { play, stages: { collapse } } = COLLAPSES.small;
    async function replay() {
        const world = await loadPhysics("js");
        const game = await loadGame("js", world, await loadGraphics("js", idleWebGl()));
        game.start(play.level);
        const view = { width: 1280, height: 800, stress: false, sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] };
        await playShots(game, play, collapse, () => { game.step(); game.rules(); game.draw(view); }, clock);
        return game;
    }
    await replay();
    // Let the promise holding the warm-up game leave the microtask queue.
    await new Promise(setImmediate);
    global.gc();
    const before = process.memoryUsage();
    const game = await replay();
    global.gc();
    const after = process.memoryUsage();
    console.log(`JavaScript, Small manor after ${collapse[1]} steps, ${game.read("parts")} live parts`);
    for (const key of ["heapUsed", "arrayBuffers"])
        console.log(`${key} change: ${((after[key] - before[key]) / 1048576).toFixed(2)} MiB`);
}

console.log(`Node ${process.version}, ${cpus()[0].model}`);
if (!wanted.length || wanted.some(name => name !== "heap"))
    console.log(`${rounds} rounds. In brackets: how far apart two halves of the rounds are, plus one clock step.`);
for (const name of wanted.length ? wanted : Object.keys(SECTIONS)) {
    if (name === "heap") { await heap(); continue; }
    if (!SECTIONS[name]) throw new Error(`No section called ${name}. There are: ${Object.keys(SECTIONS).join(", ")}.`);
    await SECTIONS[name]();
}
