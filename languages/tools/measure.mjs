// Counts the code in each implementation. Usage: node tools/measure.mjs
//
// Lines leave out blanks and comments. Words are names, keywords, numbers and strings, so they do not depend on how
// the code is laid out. "Game" is the part every version writes for itself; "glue" is what the language needs to
// talk to C and to the page.
import { readFile } from "node:fs/promises";

const FILES = {
    blood: { game: ["math", "levels", "rules", "sound", "draw"].map((f) => `blood/${f}.blood`), glue: ["blood/phys.blood", "blood/main.blood", "blood/package.blood"] },
    cpp: { game: ["math.hpp", "game.hpp", "levels.cpp", "rules.cpp", "sound.cpp", "draw.hpp", "draw.cpp"].map((f) => `cpp/${f}`), glue: ["cpp/exports.cpp"] },
    rust: {
        game: ["math", "levels", "rules", "sound", "draw"].map((f) => `rust/src/${f}.rs`),
        glue: ["rust/src/phys.rs", "rust/src/lib.rs", "rust/src/alloc.rs", "rust/build.rs", "rust/Cargo.toml", "rust/.cargo/config.toml"],
    },
};
const count = async (files) => {
    let lines = 0, words = 0;
    for (const file of files) {
        const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
        const code = text.replace(/"(?:[^"\\\n]|\\.)*"|\/\*[\s\S]*?\*\/|\/\/.*/g, (m) => (m[0] === '"' ? m : ""));
        lines += code.split("\n").filter((l) => l.trim()).length;
        words += (code.match(/"(?:[^"\\\n]|\\.)*"|\d[\w.]*|\w+/g) ?? []).length;
    }
    return { lines, words };
};
console.log("            game lines  game words  glue lines  glue words");
for (const [language, { game, glue }] of Object.entries(FILES)) {
    const g = await count(game), h = await count(glue);
    console.log(language.padEnd(12) + [g.lines, g.words, h.lines, h.words].map((n) => String(n).padStart(10)).join("  "));
}
