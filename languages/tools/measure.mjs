// Counts the code in each implementation. Usage: node tools/measure.mjs
//
// Lines leave out blanks and comments. Words are names, keywords, numbers and strings, so they do not depend on how
// the code is laid out. "Game" is the part every version writes for itself; "glue" is what the language needs to
// talk to the physics and to the page. Build settings are left out. C++ includes physics/phys.h as it stands, where
// Blood and Rust have to declare the same functions again.
import { readFile } from "node:fs/promises";

const FILES = {
    blood: { game: ["math", "levels", "rules", "sound", "draw"], glue: ["phys", "page", "main"], path: (f) => `blood/${f}.blood` },
    cpp: {
        game: ["math.hpp", "game.hpp", "levels.cpp", "rules.cpp", "sound.cpp", "draw.hpp", "draw.cpp"],
        glue: ["phys.hpp", "page.hpp", "exports.cpp"],
        path: (f) => `cpp/${f}`,
    },
    rust: { game: ["math", "levels", "rules", "sound", "draw"], glue: ["phys", "page", "lib", "alloc"], path: (f) => `rust/src/${f}.rs` },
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
console.log("            game lines  game words  glue lines  glue words");
for (const [language, { game, glue, path }] of Object.entries(FILES)) {
    const g = await count(game.map(path)), h = await count(glue.map(path));
    console.log(language.padEnd(12) + [g.lines, g.words, h.lines, h.words].map((n) => String(n).padStart(10)).join("  "));
}
