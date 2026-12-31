// Times every part and full language mix in Node and prints tables. Usage: node tools/bench.mjs [rounds, at least 2]
import { readFile } from "node:fs/promises";
import { cpus } from "node:os";
import { gzipSync } from "node:zlib";
import { createGraphics } from "../web/graphics.js";
import { MEASURES, compare, compareGraphics, compareMixes, comparePhysics } from "../web/bench.js";
import { PARTS, loadGraphics } from "../web/load.js";

const rounds = Number(process.argv[2] ?? 6);
const read = (name) => readFile(new URL(`../dist/${name}.wasm`, import.meta.url));
const compile = async (name) => {
    const bytes = await read(name);
    return { bytes, module: await WebAssembly.compile(bytes) };
};

const games = {}, physics = {}, gfxFiles = {};
for (const l of PARTS.game) games[l] = await compile(`game-${l}`);
for (const p of PARTS.physics) physics[p] = await compile(`physics-${p}`);
for (const g of PARTS.graphics) if (g !== "js") gfxFiles[g] = await compile(`graphics-${g}`);

// Stub WebGL context so graphics timing isolates CPU + WASM/JS boundary work.
function noopGl() {
    let next = 0;
    const obj = () => ({ id: ++next });
    return {
        VERTEX_SHADER: 0x8B31, FRAGMENT_SHADER: 0x8B30, LINK_STATUS: 0x8B82,
        createShader: obj, shaderSource() {}, compileShader() {},
        createProgram: obj, attachShader() {}, linkProgram() {},
        getProgramParameter: () => true, getProgramInfoLog: () => "",
        getUniformLocation: obj,
        createTexture: obj, createFramebuffer: obj, createBuffer: obj, createVertexArray: obj,
        bindTexture() {}, texStorage2D() {}, texParameteri() {}, bindFramebuffer() {}, framebufferTexture2D() {},
        bindVertexArray() {}, bindBuffer() {}, bufferData() {}, bufferSubData() {},
        enableVertexAttribArray() {}, vertexAttribPointer() {}, vertexAttribDivisor() {},
        activeTexture() {}, viewport() {}, enable() {}, disable() {}, polygonOffset() {},
        clearColor() {}, clear() {}, useProgram() {}, uniform1i() {}, uniform3f() {}, uniformMatrix4fv() {},
        blendFunc() {}, depthMask() {}, drawArraysInstanced() {},
    };
}

const clock = () => {
    const { user, system } = process.threadCpuUsage();
    return (user + system) / 1000;
};

const fmt = (value, spread) => `${value.toPrecision(3)} (${Math.round(spread * 100)}%)`;
const row = (name, cells) => console.log(name.padEnd(26) + cells.map((c) => String(c).padEnd(18)).join(""));

console.log(`Node ${process.version}, ${cpus()[0].model}, ${rounds} rounds. Brackets show odd/even spread plus one clock step.`);

const gameRes = await compare(Object.fromEntries(PARTS.game.map((l) => [l, games[l].module])), physics.box3d.module, rounds, undefined, clock);
console.log("\nGame (on Box3D)");
row("", PARTS.game);
for (const { key, name, unit } of MEASURES) {
    if (gameRes.blood[key] === undefined) continue;
    row(`${name}, ${unit}`, PARTS.game.map((l) => fmt(gameRes[l][key], gameRes[l].spread[key])));
}
row("Memory, MB", PARTS.game.map((l) => (gameRes[l].memory / 1048576).toFixed(1)));
row("File, KB", PARTS.game.map((l) => (games[l].bytes.length / 1000).toFixed(0)));
row("File gzipped, KB", PARTS.game.map((l) => (gzipSync(games[l].bytes, { level: 9 }).length / 1000).toFixed(0)));

const physRes = await comparePhysics(Object.fromEntries(PARTS.physics.map((p) => [p, physics[p].module])), games.cpp.module, rounds, undefined, clock);
console.log("\nPhysics (Small manor, 200 steps; Box3D uses SIMD, ours are scalar)");
row("", PARTS.physics);
row("Step, ms", PARTS.physics.map((p) => fmt(physRes[p].physics, physRes[p].spread.physics)));
row("Memory, MB", PARTS.physics.map((p) => (physRes[p].memory / 1048576).toFixed(1)));
row("File gzipped, KB", PARTS.physics.map((p) => (gzipSync(physics[p].bytes, { level: 9 }).length / 1000).toFixed(0)));

const gfxFactories = Object.fromEntries(PARTS.graphics.map((g) => [g, g === "js" ? async () => createGraphics(noopGl()) : () => loadGraphics(gfxFiles[g].module, noopGl())]));
const gfxRes = await compareGraphics(gfxFactories, games.cpp.module, physics.box3d.module, rounds, undefined, clock);
console.log("\nGraphics (Siege mid-collapse, stub GL)");
row("", PARTS.graphics);
row("Frame, µs", PARTS.graphics.map((g) => fmt(gfxRes[g].frame * 1000, gfxRes[g].spread.frame)));
row("Memory, MB", PARTS.graphics.map((g) => (gfxRes[g].memory / 1048576).toFixed(1)));
row("File gzipped, KB", PARTS.graphics.map((g) => g === "js" ? "-" : (gzipSync(gfxFiles[g].bytes, { level: 9 }).length / 1000).toFixed(0)));

const mixes = Object.fromEntries(PARTS.game.map((l) => [l, {
    game: games[l].module,
    physics: physics[l].module,
    graphics: () => loadGraphics(gfxFiles[l].module, noopGl()),
}]));
const mixRes = await compareMixes(mixes, rounds, undefined, clock);
console.log("\nFull language mix (Small manor, 50 steps)");
row("", PARTS.game);
row("Step, ms", PARTS.game.map((l) => fmt(mixRes[l].whole, mixRes[l].spread.whole)));
row("Memory, MB", PARTS.game.map((l) => (mixRes[l].memory / 1048576).toFixed(1)));
row("All files gzipped, KB", PARTS.game.map((l) => ((gzipSync(games[l].bytes, { level: 9 }).length + gzipSync(physics[l].bytes, { level: 9 }).length + gzipSync(gfxFiles[l].bytes, { level: 9 }).length) / 1000).toFixed(0)));
