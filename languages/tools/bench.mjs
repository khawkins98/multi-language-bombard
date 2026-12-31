// Times every implementation in Node and prints a table. Usage: node tools/bench.mjs [rounds, at least 2]
import { readFile } from "node:fs/promises";
import { cpus } from "node:os";
import { gzipSync } from "node:zlib";
import { MEASURES, compare } from "../web/bench.js";
import { PARTS } from "../web/load.js";

const rounds = Number(process.argv[2] ?? 8);
const LANGUAGES = PARTS.game;
const read = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url));
const files = Object.fromEntries(await Promise.all(LANGUAGES.map(async (l) => [l, await read(`game-${l}`)])));
const modules = Object.fromEntries(await Promise.all(LANGUAGES.map(async (l) => [l, await WebAssembly.compile(files[l])])));
// This thread's own processor time, which leaves out time spent waiting for other programs.
const clock = () => {
    const { user, system } = process.threadCpuUsage();
    return (user + system) / 1000;
};
const results = await compare(modules, await WebAssembly.compile(await read("physics-box3d")), rounds, undefined, clock);

console.log(`Node ${process.version}, ${cpus()[0].model}, ${rounds} rounds. In brackets: how far apart two halves of the rounds are, plus one clock step.`);
const row = (name, cells) => console.log(name.padEnd(24) + cells.map((c) => c.padEnd(20)).join(""));
row("", LANGUAGES);
for (const { key, name, unit } of MEASURES) {
    row(`${name}, ${unit}`, LANGUAGES.map((l) => {
        const { [key]: value, spread } = results[l];
        return `${value.toPrecision(3)} (${Math.round(spread[key] * 100)}%)`;
    }));
}
row("Memory, MB", LANGUAGES.map((l) => (results[l].memory / 1048576).toFixed(1)));
row("File, KB", LANGUAGES.map((l) => (files[l].length / 1000).toFixed(0)));
row("File gzipped, KB", LANGUAGES.map((l) => (gzipSync(files[l], { level: 9 }).length / 1000).toFixed(0)));
