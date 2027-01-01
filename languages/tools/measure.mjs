// Counts the code in each implementation. Usage: node tools/measure.mjs
//
// Lines leave out blanks and comments. Words are names, keywords, numbers and strings, so they do not depend on how
// the code is laid out. "Glue" is what the language needs to talk to the other parts and to the page. Build settings
// are left out.
import { JS_FILES } from "../web/load.js";
import { readFile } from "node:fs/promises";

const PARTS = {
    blood: {
        prefix: (f) => `blood/${f}.blood`,
        math: ["math"],
        game: ["game/levels", "game/rules", "game/sound", "game/draw"],
        game_glue: ["game/phys", "game/page", "game/main"],
        physics: ["physics/matrix", "physics/shapes", "physics/world", "physics/solver"],
        physics_glue: ["physics/main"],
        graphics: ["graphics/main", "graphics/gl"],
    },
    cpp: {
        prefix: (f) => `cpp/${f}`,
        math: ["math.hpp"],
        game: ["game/game.hpp", "game/levels.cpp", "game/rules.cpp", "game/sound.cpp", "game/draw.hpp", "game/draw.cpp"],
        game_glue: ["game/phys.hpp", "game/page.hpp", "game/exports.cpp"],
        physics: ["physics/matrix.hpp", "physics/world.hpp", "physics/shapes.cpp", "physics/world.cpp", "physics/solver.cpp"],
        physics_glue: ["physics/exports.cpp"],
        graphics: ["graphics/graphics.cpp"],
    },
    rust: {
        prefix: (f) => `rust/${f}.rs`,
        math: ["math/src/lib"],
        game: ["game/src/levels", "game/src/rules", "game/src/sound", "game/src/draw"],
        game_glue: ["game/src/phys", "game/src/page", "game/src/lib"],
        physics: ["physics/src/matrix", "physics/src/shapes", "physics/src/world", "physics/src/solver"],
        physics_glue: ["physics/src/lib"],
        graphics: ["graphics/src/lib", "graphics/src/gl"],
    },
    zig: {
        prefix: (f) => `zig/${f}.zig`,
        math: ["math"],
        game: ["game/levels", "game/rules", "game/draw"],
        game_glue: ["game", "game/io"],
        physics: ["physics/matrix", "physics/shapes", "physics/world", "physics/solver"],
        physics_glue: ["physics"],
        graphics: ["graphics", "graphics/gl"],
    },
    js: {
        prefix: (f) => `web/${f}`,
        math: [],
        game: JS_FILES.game,
        game_glue: [],
        physics: JS_FILES.physics.filter(f => f !== "physics.js"),
        physics_glue: ["physics.js"],
        graphics: JS_FILES.graphics,
    },
};

const count = async (files) => {
    let lines = 0, words = 0;
    for (const file of files) {
        const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
        const code = text.replace(/"(?:[^"\\\n]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/.*/g, (m) => (m[0] === '"' ? m : ""));
        lines += code.split("\n").filter((l) => l.trim()).length;
        words += (code.match(/"(?:[^"\\\n]|\\.)*"|\d+(?:\.\d+)?\w*|\w+/g) ?? []).length;
    }
    return { lines, words };
};

const rows = [
    ["math", "Math (shared)"],
    ["game", "Game"],
    ["game_glue", "Game glue"],
    ["physics", "Physics"],
    ["physics_glue", "Physics glue"],
    ["graphics", "Graphics (with GL)"],
];

const langs = Object.keys(PARTS);
const totals = Object.fromEntries(langs.map((l) => [l, { lines: 0, words: 0 }]));
console.log("                    " + langs.map((l) => l.padStart(18)).join(""));
console.log("                    " + langs.map(() => "lines / words".padStart(18)).join(""));
for (const [key, label] of rows) {
    const cells = [];
    for (const l of langs) {
        const c = await count(PARTS[l][key].map(PARTS[l].prefix));
        totals[l].lines += c.lines;
        totals[l].words += c.words;
        cells.push(`${c.lines} / ${c.words}`.padStart(18));
    }
    console.log(label.padEnd(20) + cells.join(""));
}
console.log("Total".padEnd(20) + langs.map((l) => `${totals[l].lines} / ${totals[l].words}`.padStart(18)).join(""));
