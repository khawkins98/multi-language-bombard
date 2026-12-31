// Counts the code in each implementation. Usage: node tools/measure.mjs
//
// Lines leave out blanks and comments. Words are names, keywords, numbers and strings, so they do not depend on how
// the code is laid out. "Glue" is what the language needs to talk to the other parts and to the page. Build settings
// are left out.
import { readFile } from "node:fs/promises";

const FILES = {
    blood: { game: ["math", "game/levels", "game/rules", "game/sound", "game/draw"], glue: ["game/phys", "game/page", "game/main"], path: (f) => `blood/${f}.blood` },
    cpp: {
        game: ["math.hpp", "game/game.hpp", "game/levels.cpp", "game/rules.cpp", "game/sound.cpp", "game/draw.hpp", "game/draw.cpp"],
        glue: ["game/phys.hpp", "game/page.hpp", "game/exports.cpp"],
        path: (f) => `cpp/${f}`,
    },
    rust: { game: ["math/src/lib", "game/src/levels", "game/src/rules", "game/src/sound", "game/src/draw"], glue: ["game/src/phys", "game/src/page", "game/src/lib"], path: (f) => `rust/${f}.rs` },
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
