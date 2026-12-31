// Plays the same games in every implementation and checks that they agree to the last bit.
// Usage: node tools/conformance.mjs [language...]
import { readFile } from "node:fs/promises";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { LANGUAGES, LEVELS, PHASE, SHOTS, load } from "../web/load.js";
import { PLAYS } from "../web/plays.js";

// FNV-1a over the raw bits of everything the game hands to the page, drawn or played.
function recorder() {
    let hash = 0x811c9dc5;
    const add = (n) => (hash = Math.imul(hash ^ n, 0x01000193) >>> 0);
    const floats = (a) => {
        const words = new Uint32Array(a.buffer, a.byteOffset, a.length);
        for (let i = 0; i < words.length; i++) add(words[i]);
        for (const v of a) if (!Number.isFinite(v)) throw new Error("drew a number that is not finite");
    };
    const gl = {
        mesh: floats,
        instances: floats,
        beginShadow: floats,
        beginMain: (...all) => all.forEach(floats),
        draw: (...all) => all.forEach(add),
    };
    const play = (sound, ...floats32) => (add(sound), floats(Float32Array.from(floats32)));
    return { gl, play, value: () => hash };
}

const step = (game) => (game.physics(), game.rules());
const settle = (game) => { while (game.read("phase") === PHASE.settling) step(game); };

// Plays one scripted game and keeps the hash after every step.
async function trace(wasm, play) {
    const rec = recorder();
    const game = await load(wasm, rec.gl, rec.play);
    game.start(play.level);
    const hashes = [rec.value()];
    for (let i = 0; i < play.steps; i++) {
        for (const [at, shot, target] of play.shots) {
            if (at !== i) continue;
            game.pick(shot);
            game.aimAt(...target);
            if (!game.fire()) throw new Error(`${play.name}: could not fire at step ${i}`);
        }
        step(game);
        game.draw(i % 2 ? 0.46 : 1.78);
        hashes.push(rec.value());
    }
    return { hashes, end: game.state() };
}

// Checks the rules in CONTRACT.md one at a time.
async function rules(wasm) {
    const results = [];
    const check = (ok, text) => results.push([ok, text]);
    const game = await load(wasm, recorder().gl);

    for (let level = 0; level < LEVELS.length; level++) {
        game.start(level);
        const before = game.read("parts");
        if (level === 0) check(!game.fire(), "no firing while the level settles");
        settle(game);
        for (let i = 0; i < 300; i++) step(game);
        const s = game.state();
        check(s.phase === PHASE.playing && s.score < 0.005 && s.broken === 0 && s.parts === before, `${LEVELS[level]} stands on its own`);
    }

    // Both numbers come from outside, so every version has to treat a strange one the same way.
    game.start(3);
    const siege = game.read("parts");
    check([-1, 4, 99].every((n) => (game.start(n), game.read("parts") === siege)), "an unknown level is the siege");
    const ring = (shot) => (game.pick(shot), game.draw(1), game.read("ringY"));
    check(ring(0) !== ring(3) && [-1, 4, 99].every((n) => ring(n) === ring(0)), "an unknown shot is an iron ball");

    game.start(0);
    settle(game);
    const shots = game.read("shots");
    game.pick(SHOTS.indexOf("Bomb"));
    game.aimAt(0, 1, 2);
    check(game.fire() && game.read("shots") === shots - 1 && game.read("bombs") === 0, "a bomb uses the bomb and one shot");
    game.draw(1); // Traps if the new shot has no position yet.
    check(!game.fire(), "no firing while reloading");
    for (let i = 0; i < 60; i++) step(game);
    check(!game.fire(), "only one bomb each try");
    game.pick(0);
    for (let left = shots - 1; left > 0; left--) {
        check(game.fire() && game.read("shots") === left - 1, `an iron ball leaves ${left - 1}`);
        for (let i = 0; i < 60; i++) step(game);
    }
    check(!game.fire() && game.read("shots") === 0, "no shots left means no firing");
    let steps = 0;
    while (game.read("phase") !== PHASE.finished && steps < 1000) step(game), steps++;
    check(steps <= 401, "the level finishes");

    game.start(2);
    settle(game);
    game.pick(SHOTS.indexOf("Bouncy ball"));
    game.aimAt(0, 2, 2.2);
    game.fire();
    for (let i = 0; i < 200; i++) step(game);
    check(game.read("moving") > 0 && game.read("cracked") === 0, "a bouncy ball cracks nothing");

    // A post with many boards once kept joints that could not break, which threw its boards about for ever.
    let restless = 0;
    for (const shot of [0, 1, 3]) {
        game.start(0, true);
        settle(game);
        for (const x of [-2.2, 0.2, 2.2]) {
            game.pick(shot);
            game.aimAt(x, 1.6, 2);
            game.fire();
            for (let i = 0; i < 60; i++) step(game);
        }
        for (let i = 0; i < 1500; i++) step(game);
        if (game.read("moving") > 0) restless++;
    }
    check(restless === 0, `a wrecked cottage comes to rest${restless ? ` (${restless} of 3 did not)` : ""}`);

    game.start(1, true);
    settle(game);
    let fired = 0;
    for (let i = 0; i < 5; i++) {
        game.pick(2);
        if (game.fire()) fired++;
        for (let k = 0; k < 60; k++) step(game);
    }
    check(fired === 5 && game.read("shots") === 2 && game.read("bombs") === 1, "free play never runs out");
    return results;
}

if (!isMainThread) {
    const wasm = await readFile(new URL(`../dist/${workerData}.wasm`, import.meta.url));
    const traces = [];
    for (const play of PLAYS) traces.push(await trace(wasm, play));
    parentPort.postMessage({ traces, rules: await rules(wasm) });
} else {
    const languages = process.argv.length > 2 ? process.argv.slice(2) : LANGUAGES;
    const run = (language) => new Promise((resolve, reject) => {
        new Worker(new URL(import.meta.url), { workerData: language }).once("message", resolve).once("error", (e) => reject(new Error(`${language}: ${e.message}`, { cause: e })));
    });
    const results = await Promise.all(languages.map(run));
    let failures = 0;
    const report = (ok, text) => {
        if (!ok) failures++;
        console.log(`${ok ? "ok  " : "FAIL"} ${text}`);
    };
    PLAYS.forEach((play, p) => {
        const reference = results[0].traces[p];
        const e = reference.end;
        console.log(`\n${play.name}: score ${e.score.toFixed(3)}, ${e.parts} parts, ${e.broken} joints broken, ${e.cracked} blocks cracked`);
        report(e.score < 0.99, "rubble still counts for something");
        for (let i = 1; i < languages.length; i++) {
            const other = results[i].traces[p];
            const at = reference.hashes.findIndex((v, k) => v !== other.hashes[k]);
            report(at < 0, `${languages[i]} ${at < 0 ? "matches" : `differs at step ${at} from`} ${languages[0]}${at < 0 ? ` for ${play.steps} steps` : ""}`);
            if (JSON.stringify(e) !== JSON.stringify(other.end)) report(false, `${languages[i]} ends with ${JSON.stringify(other.end)}`);
        }
    });
    languages.forEach((language, i) => {
        console.log(`\n${language}`);
        for (const [ok, text] of results[i].rules) report(ok, text);
    });
    console.log(failures ? `\n${failures} failed` : "\nEverything agrees.");
    process.exitCode = failures ? 1 : 0;
}
