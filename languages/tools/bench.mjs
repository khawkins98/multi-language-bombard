// Times every part in Node and prints tables.
// Usage: node tools/bench.mjs [rounds, at least 2] [game] [physics] [manors] [graphics] [mixes]
// Naming some sections runs only those. Run them one after another, never at once.
import { readFile } from "node:fs/promises";
import { cpus } from "node:os";
import { gzipSync } from "node:zlib";
import { COLLAPSES, MEASURES, compare, compareGraphics, compareMixes, comparePhysics, idleWebGl } from "../web/bench.js";
import { createGraphics } from "../web/graphics.js";
import { LEVELS, NAMES, PARTS, loadGraphics } from "../web/load.js";

const rounds = Number(process.argv[2] ?? 4), wanted = process.argv.slice(3);
const code = {}, zipped = {};
for (const [part, choices] of Object.entries(PARTS)) {
    code[part] = {};
    for (const choice of choices) {
        if (choice === "js") continue;
        const bytes = await readFile(new URL(`../dist/${part}-${choice}.wasm`, import.meta.url));
        code[part][choice] = await WebAssembly.compile(bytes);
        zipped[`${part}-${choice}`] = gzipSync(bytes, { level: 9 }).length;
    }
}
const screens = { js: createGraphics(idleWebGl()) };
for (const [choice, module] of Object.entries(code.graphics)) screens[choice] = await loadGraphics(module, idleWebGl());

// This thread's own processor time, which leaves out time spent waiting for other programs.
const clock = () => {
    const { user, system } = process.threadCpuUsage();
    return (user + system) / 1000;
};
const pass = () => {};
const row = (name, cells) => console.log(name.padEnd(28) + cells.map((c) => String(c).padEnd(16)).join(""));
const head = (title, choices) => { console.log(`\n${title}`); row("", choices.map((c) => NAMES[c])); };
const figures = (results, choices, key, scale = 1) => choices.map((c) => `${(results[c][key] * scale).toPrecision(3)} (${Math.round(results[c].spread[key] * 100)}%)`);
const megabytes = (results, choices) => choices.map((c) => (results[c].memory / 1048576).toFixed(1));
const kilobytes = (part, choices) => choices.map((c) => (c === "js" ? "-" : (zipped[`${part}-${c}`] / 1000).toFixed(0)));

async function physics({ play, stages }) {
    const results = await comparePhysics(code.physics, code.game.cpp, { play, stages }, rounds, pass, clock);
    head(`Physics as the ${LEVELS[play.level].toLowerCase()} comes down, with the C++ game's rules`, PARTS.physics);
    for (const [stage, [from, to]] of Object.entries(stages)) row(`Steps ${from} to ${to}, ms each`, figures(results, PARTS.physics, stage));
    row("Memory, MB", megabytes(results, PARTS.physics));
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
        row("Memory, MB", megabytes(results, PARTS.game));
    },
};

console.log(`Node ${process.version}, ${cpus()[0].model}, ${rounds} rounds. In brackets: how far apart two halves of the rounds are, plus one clock step.`);
for (const name of wanted.length ? wanted : Object.keys(SECTIONS)) {
    if (!SECTIONS[name]) throw new Error(`No section called ${name}. There are: ${Object.keys(SECTIONS).join(", ")}.`);
    await SECTIONS[name]();
}
