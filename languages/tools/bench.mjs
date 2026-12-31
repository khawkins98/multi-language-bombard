// Times every implementation in Node and prints a table. Usage: node tools/bench.mjs [rounds]
import { readFile } from "node:fs/promises";
import { cpus } from "node:os";
import { gzipSync } from "node:zlib";
import { MEASURES, compare } from "../web/bench.js";
import { LANGUAGES } from "../web/load.js";

const rounds = Number(process.argv[2] ?? 9);
const files = Object.fromEntries(await Promise.all(LANGUAGES.map(async (l) => [l, await readFile(new URL(`../dist/${l}.wasm`, import.meta.url))])));
const modules = Object.fromEntries(await Promise.all(LANGUAGES.map(async (l) => [l, await WebAssembly.compile(files[l])])));
const results = await compare(modules, rounds);

console.log(`Node ${process.version}, ${cpus()[0].model}, ${rounds} rounds. Fastest round (median).`);
const row = (name, cells) => console.log(name.padEnd(24) + cells.map((c) => c.padEnd(20)).join(""));
row("", LANGUAGES);
for (const { key, name, unit } of MEASURES) {
    row(`${name}, ${unit}`, LANGUAGES.map((l) => {
        const { best, median } = results[l][key];
        return `${best.toPrecision(3)} (${median.toPrecision(3)})`;
    }));
}
row("Memory, MB", LANGUAGES.map((l) => (results[l].memory / 1048576).toFixed(1)));
row("File, KB", LANGUAGES.map((l) => (files[l].length / 1000).toFixed(0)));
row("File gzipped, KB", LANGUAGES.map((l) => (gzipSync(files[l], { level: 9 }).length / 1000).toFixed(0)));
