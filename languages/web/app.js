// The page: input, timing, and swapping the parts of the game.
import { COLLAPSES, MEASURES, compare, compareGraphics, compareMixes, comparePhysics, idleWebGl } from "./bench.js";
import { createGraphics, openWebGl } from "./graphics.js";
import { LEVELS, NAMES, PARTS, PHASE, SHOTS, loadGame, loadGraphics, loadPhysics } from "./load.js";
import { createSpeaker, prepare } from "./sound.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const STEP = 1000 / 60;
const BOMB = SHOTS.indexOf("Bomb");
// Longest silent replay when the player swaps the game's language, in milliseconds. Past this the shots are fired again in view.
const PATIENCE = 1500;
// The world takes on the colour of the language that runs the game: sky, then shots.
const COLOURS = {
    blood: { sky: [0.87, 0.66, 0.65], paint: [0.6, 0.06, 0.1] },
    cpp: { sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] },
    rust: { sky: [0.9, 0.77, 0.58], paint: [0.6, 0.27, 0.02] },
};
const element = (tag, props = {}, ...children) => {
    const e = Object.assign(document.createElement(tag), props);
    e.append(...children);
    return e;
};

const say = (title, detail = "") => {
    $("message").hidden = !title;
    $("message").replaceChildren(...(title ? [element("strong", {}, title), detail] : []));
};
const fail = (error) => {
    stopped = true;
    console.error(error);
    say("The game stopped", `${error.message ?? error} Reload the page to start again.`);
};

let stopped = false, swapping = false;
let game = null, physics = null;
const chosen = { game: "blood", physics: "box3d", graphics: "js" };
const graphics = {}; // Each kind once it has been used.
let level = 0, endless = false, shot = 0;
// Everything the player did since the level started, so that it can be done again. Other physics takes longer or shorter to
// settle, so each action has two times: steps since the level was built, and steps since play began.
let steps = 0, began = null, firstShot = 0, log = [];
let script = null; // What is still to be done again.

// ---------------------------------------------------------------- sound

let audio = null, speaker = null, settling = true;
// Browsers allow sound only after a touch, click or key.
function wakeSound() {
    if (!$("sound").checked || !("AudioContext" in window)) return;
    audio ??= new AudioContext();
    speaker ??= createSpeaker(audio);
    if (audio.state !== "running") audio.resume();
}
function play(...event) {
    // Catching up after a swap, and a level settling, are silent.
    if (swapping || settling || !$("sound").checked || audio?.state !== "running") return;
    speaker.play(...event);
}
for (const type of ["pointerdown", "pointerup", "keydown"]) addEventListener(type, wakeSound, { capture: true });
$("stress").addEventListener("change", (e) => ($("scale").hidden = !e.target.checked));
$("sound").addEventListener("change", (e) => (e.target.checked ? wakeSound() : audio?.suspend()));

// ---------------------------------------------------------------- loading and swapping

const files = {};
const fetchPart = (part, choice) => (files[`${part}-${choice}`] ??= (async () => {
    const name = `${part}-${choice}.wasm`, response = await fetch(name);
    if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
    const bytes = await response.arrayBuffer();
    return { size: bytes.byteLength, zipped: await zippedSize(bytes), module: await WebAssembly.compile(bytes) };
})());

async function zippedSize(bytes) {
    if (!("CompressionStream" in window)) return null;
    return (await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()).byteLength;
}

let drawing = 0; // Time spent in the graphics module during the last frame.
async function graphicsFor(choice) {
    let g = graphics[choice];
    if (!g) {
        g = choice === "js" ? createGraphics(webgl) : await loadGraphics((await fetchPart("graphics", choice)).module, webgl);
        graphics[choice] = g;
    }
    return {
        frame(...args) {
            const from = performance.now();
            g.frame(...args);
            drawing = performance.now() - from;
        },
        place: g.place,
    };
}
let webgl, screen;

function act(name, ...args) {
    log.push({ step: steps, since: began === null ? 0 : steps - began, name, args });
    if (name === "pick") shot = args[0];
    if (name === "fire" && script) say("");
    return game[name](...args);
}
/** Something the player does, which ends any replay. */
function player(name, ...args) {
    if (script) say("");
    script = null;
    return act(name, ...args);
}

function step(times) {
    while (script?.length && began !== null && script[0].since <= steps - began) {
        const { name, args } = script.shift();
        act(name, ...args);
    }
    if (script?.length === 0) script = null;
    const a = performance.now();
    game.step();
    const b = performance.now();
    game.rules();
    if (times) {
        times.steps++;
        times.physics += b - a;
        times.game += performance.now() - b;
    }
    steps++;
    if (began === null && game.read("phase") !== PHASE.settling) began = steps;
}

const fired = (list) => list.some(({ name }) => name === "fire");

function start() {
    steps = 0;
    began = null;
    log = [];
    script = null;
    firstShot = shot;
    game.start(level, endless);
    game.pick(shot);
    recent.length = 0;
    say("Settling");
    showControls();
}

/** Starts the level over and does everything again at the same moments. */
function again() {
    const past = [...log, ...(script ?? [])];
    shot = firstShot;
    start();
    // Without a shot there is nothing to watch, so only keep the aim.
    script = fired(past) ? past : past.map((action) => ({ ...action, since: 0 }));
}

/** Plays everything so far on `next`, unseen, which brings it to exactly the same moment. */
async function catchUp(next) {
    const target = steps, past = log;
    next.start(level, endless);
    next.pick(firstShot);
    let pause = performance.now();
    for (let at = 0, i = 0; ; at++) {
        for (; past[i]?.step === at; i++) next[past[i].name](...past[i].args);
        if (at === target) return;
        next.step();
        next.rules();
        if (performance.now() - pause > 40) {
            await new Promise((r) => setTimeout(r));
            pause = performance.now();
        }
    }
}

async function choose(part, choice) {
    if (swapping || chosen[part] === choice) return;
    swapping = true;
    chosen[part] = choice;
    showChoices();
    try {
        if (part === "graphics") {
            screen = await graphicsFor(choice);
            game.drawWith(screen);
        } else {
            await newGame();
            // The same physics gives the same collapse, so another language can carry on where the last one was. Other
            // physics gives another collapse, which is worth watching from the start.
            if (part === "game" && steps * (mean("physics") + mean("game")) < PATIENCE) await catchUp(game);
            else again();
        }
    } finally {
        swapping = false;
    }
    recent.length = 0;
    last = 0;
}

async function newGame() {
    const [g, p] = await Promise.all([fetchPart("game", chosen.game), fetchPart("physics", chosen.physics)]);
    physics = await loadPhysics(p.module);
    game = await loadGame(g.module, physics, screen, play);
}

// ---------------------------------------------------------------- frames

const recent = [];
let last = 0, carry = 0, shown = 0;

function frame(now) {
    if (stopped) return;
    try {
        tick(now);
    } catch (e) {
        return fail(e);
    }
    requestAnimationFrame(frame);
}

function tick(now) {
    if (!game || swapping || $("compare").open) {
        last = 0;
        return;
    }
    const passed = last ? now - last : STEP, from = performance.now();
    last = now;
    const times = { frame: passed, steps: 0, physics: 0, game: 0, graphics: 0 };
    settling = game.read("phase") === PHASE.settling;
    if (settling) {
        for (let i = 0; i < 5 && game.read("phase") === PHASE.settling && performance.now() - from < 30; i++) step();
        if (began !== null) say(script && fired(script) ? "Same shots again" : "");
        carry = 0;
    } else {
        carry = Math.min(carry + passed, 50);
        while (carry >= STEP * 0.98) {
            step(times);
            carry -= STEP;
            // A device that cannot keep up plays in slow motion, so the controls still answer.
            if (performance.now() - from > 12) carry = 0;
        }
        carry = Math.max(carry, 0);
        if (recent.push(times) > 90) recent.shift();
    }
    const a = performance.now();
    game.draw({ width: canvas.width, height: canvas.height, stress: $("stress").checked, ...COLOURS[chosen.game] });
    times.graphics = drawing;
    times.game += performance.now() - a - drawing;
    placeRing();
    if (now - shown > 250) {
        shown = now;
        showLive();
        showControls();
    }
}

function placeRing() {
    const [x, y] = screen.place(game.read("ringX"), game.read("ringY"), game.read("ringZ"));
    const playing = game.read("phase") === PHASE.playing;
    $("ring").hidden = !playing || !(x > 0 && x < 1 && y > 0 && y < 1);
    $("ring").style.transform = `translate(${x * innerWidth}px, ${y * innerHeight}px)`;
}

function mean(key) { return recent.reduce((sum, t) => sum + t[key], 0) / (recent.length || 1); }

function showLive() {
    if (recent.length < 10) return;
    const s = game.state(), stepped = recent.reduce((n, t) => n + t.steps, 0) || 1, speed = (mean("steps") * STEP) / mean("frame");
    const per = { physics: (mean("physics") * recent.length) / stepped, game: mean("game"), graphics: mean("graphics") };
    for (const [part, ms] of Object.entries(per)) $(`time-${part}`).textContent = `${ms.toFixed(ms < 10 ? 2 : 1)} ms`;
    const facts = [`${Math.round(1000 / mean("frame"))} fps`, `${s.parts.toLocaleString("en")} parts`];
    if (s.dummies) facts.push(`${s.down} of ${s.dummies} dummies down`);
    if (speed < 0.93 && recent.length > 45) facts.push(`${Math.round(speed * 100)}% speed`);
    $("live").replaceChildren(...facts.map((text) => element("span", {}, text)));
}

function showControls() {
    const s = game.state();
    $("fire").disabled = s.phase !== PHASE.playing || (shot === BOMB && s.bombs === 0);
    const left = endless ? "" : `${s.shots} left`;
    if ($("fire").dataset.left !== left) {
        $("fire").dataset.left = left;
        $("fire").replaceChildren("Fire", element("small", {}, left));
    }
    [...$("shots").children].forEach((b, i) => {
        b.setAttribute("aria-pressed", i === shot);
        b.disabled = i === BOMB && s.bombs === 0;
    });
    $("again").disabled = !fired(log);
    if (s.phase === PHASE.finished) {
        const down = `${Math.floor(s.score * 100)}% brought down`;
        say(s.stars ? "★".repeat(s.stars) + "☆".repeat(3 - s.stars) : "Still standing", down);
    }
}

function showChoices() {
    document.body.dataset.running = chosen.game;
    for (const b of $("parts").querySelectorAll("button")) b.setAttribute("aria-pressed", chosen[b.dataset.part] === b.dataset.choice);
}

// ---------------------------------------------------------------- input

function fire() {
    if (!game || swapping || !player("fire")) return;
    showControls();
}
function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
}
const ready = () => game && !swapping;

let drag = null;
canvas.addEventListener("pointerdown", (e) => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId || !ready()) return;
    const k = 0.9 / Math.min(innerWidth, innerHeight);
    player("turn", (e.clientX - drag.x) * k, (drag.y - e.clientY) * k);
    drag.x = e.clientX;
    drag.y = e.clientY;
});
for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, (e) => { if (drag?.id === e.pointerId) drag = null; });

$("fire").addEventListener("pointerdown", (e) => { if (e.button === 0) fire(); });
$("fire").addEventListener("click", (e) => { if (e.detail === 0) fire(); }); // Keyboard and assistive technology.
addEventListener("keydown", (e) => {
    if ($("compare").open || !ready() || e.target.matches("button, select, input")) return;
    const turn = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.015], ArrowDown: [0, -0.015] }[e.key];
    if (turn) player("turn", ...turn);
    else if (e.key === " " && !e.repeat) fire();
    else return;
    e.preventDefault();
});

for (const [part, title] of [["game", "Game"], ["physics", "Physics"], ["graphics", "Graphics"]]) {
    const choices = PARTS[part].map((choice) => {
        const b = element("button", { ariaLabel: NAMES[choice] }, choice === "js" ? "JS" : NAMES[choice]);
        b.dataset.part = part;
        b.dataset.choice = choice;
        b.addEventListener("click", () => choose(part, choice).catch(fail));
        return b;
    });
    const name = element("span", { id: `name-${part}`, className: "name" }, title), group = element("div", { className: "choices" }, ...choices);
    group.setAttribute("role", "group");
    group.setAttribute("aria-labelledby", name.id);
    $("parts").append(name, group, element("span", { id: `time-${part}`, className: "time" }));
}
LEVELS.forEach((name, i) => $("level").append(new Option(name, i)));
$("level").addEventListener("change", (e) => {
    level = Number(e.target.value);
    if (ready()) start();
});
$("restart").addEventListener("click", () => { if (ready()) start(); });
$("again").addEventListener("click", () => { if (ready()) again(); });
$("endless").addEventListener("change", (e) => {
    endless = e.target.checked;
    if (ready()) start();
});
SHOTS.forEach((name, i) => {
    const b = element("button", {}, name);
    b.addEventListener("click", () => {
        if (!ready()) return;
        player("pick", i);
        showControls();
    });
    $("shots").append(b);
});
addEventListener("resize", resize);
document.addEventListener("visibilitychange", () => { last = 0; });
document.addEventListener("contextmenu", (e) => { if (!$("compare").open) e.preventDefault(); });

// ---------------------------------------------------------------- the comparison

const kb = (n) => (n === null ? "" : `${Math.round(n / 1000)} KB`);
const row = (name, note, cells) => element("tr", {}, element("th", { scope: "row" }, name, element("span", {}, note)), ...cells.map((text) => element("td", {}, text)));

async function openCompare() {
    $("compare").showModal();
    const langs = PARTS.game;
    const [games, phys, gfx, box3d] = await Promise.all([
        Promise.all(langs.map((c) => fetchPart("game", c))),
        Promise.all(langs.map((c) => fetchPart("physics", c))),
        Promise.all(langs.map((c) => fetchPart("graphics", c))),
        fetchPart("physics", "box3d"),
    ]);
    if ($("results").children.length === 0) {
        $("results").append(
            row("Game download", "compressed WebAssembly", games.map((f) => kb(f.zipped ?? f.size))),
            row("Physics download", `compressed (Box3D: ${kb(box3d.zipped ?? box3d.size)})`, phys.map((f) => kb(f.zipped ?? f.size))),
            row("Graphics download", "compressed (JavaScript is in the page)", gfx.map((f) => kb(f.zipped ?? f.size))),
        );
    }
}

async function runCompare() {
    const run = $("run");
    run.disabled = true;
    $("how").textContent = "Timing. Leave this page open and in view.";
    const langs = PARTS.game, code = {};
    for (const part of ["game", "physics", "graphics"]) {
        code[part] = {};
        for (const choice of PARTS[part]) if (choice !== "js") code[part][choice] = (await fetchPart(part, choice)).module;
    }
    // The graphics draw on nothing here. The live figure at the top of the page has the browser's share in it.
    const screens = { js: createGraphics(idleWebGl()) };
    for (const l of langs) screens[l] = await loadGraphics(code.graphics[l], idleWebGl());
    const runs = 4 * langs.length + 2 * PARTS.physics.length + 3 * PARTS.graphics.length + 2 * langs.length;
    let done = 0;
    const tick = () => { run.textContent = `${Math.round((++done / runs) * 100)}% done`; };

    const played = await compare(code.game, code.physics.box3d, 3, tick);
    const fell = await comparePhysics(code.physics, code.game.cpp, COLLAPSES.small, 2, tick);
    const drawn = await compareGraphics(screens, code.game.cpp, code.physics.box3d, 2, tick);
    const mixed = await compareMixes(Object.fromEntries(langs.map((l) => [l, { game: code.game[l], physics: code.physics[l], graphics: screens[l] }])), 2, tick);

    while ($("results").children.length > 3) $("results").lastChild.remove();
    const short = (n) => (n < 100 ? n.toPrecision(2) : n.toFixed(0));
    // One row, with how far apart repeats of the least steady language were.
    const add = (name, note, figures, key, unit, scale = 1) => $("results").append(row(
        `${name} ±${Math.ceil(Math.max(...langs.map((l) => figures[l].spread[key])) * 100)}%`, note, langs.map((l) => `${short(figures[l][key] * scale)} ${unit}`),
    ));
    for (const { key, name, unit, note } of MEASURES) {
        if (played.blood[key] !== undefined) add(name, note, played, key, unit); // Missing when this browser's clock is too coarse for it.
    }
    add("Own physics, collapse", `each step as the small manor comes down (Box3D: ${short(fell.box3d.collapse)} ms)`, fell, "collapse", "ms");
    add("Own physics, rubble", `each step once it is down (Box3D: ${short(fell.box3d.rubble)} ms)`, fell, "rubble", "ms");
    add("Own graphics", `one frame, without WebGL's share (JavaScript: ${short(drawn.js.frame * 1000)} µs)`, drawn, "frame", "µs", 1000);
    add("All three", "one step and one frame as the small manor comes down", mixed, "whole", "ms");
    $("results").append(row("Memory", "all three, after that", langs.map((l) => `${(mixed[l].memory / 1048576).toFixed(1)} MB`)));
    $("how").textContent = "Lower is better. At 60 frames a second, a frame has 16.7 ms. ± is how far apart repeats of the same test were, so ignore gaps smaller than that.";
    run.textContent = "Time them again";
    run.disabled = false;
    window.results = { played, fell, drawn, mixed };
}
$("open").addEventListener("click", () => openCompare().catch(fail));
$("run").addEventListener("click", () => runCompare().catch((e) => {
    $("how").textContent = `The timed run stopped: ${e.message}`;
    $("run").disabled = false;
}));
$("close").addEventListener("click", () => $("compare").close());

// ---------------------------------------------------------------- go

try {
    resize();
    showChoices();
    webgl = openWebGl(canvas);
    canvas.addEventListener("webglcontextlost", () => fail(new Error("The browser took back the graphics card.")));
    say("Loading");
    screen = await graphicsFor(chosen.graphics);
    await newGame();
    start();
    requestAnimationFrame(frame);
    window.bombard = { act: (...a) => player(...a), state: () => game.state(), chosen, busy: () => swapping, replaying: () => script?.length ?? 0, steps: () => steps, audio: () => audio?.state };
    for (const [part, choices] of Object.entries(PARTS)) for (const choice of choices) if (choice !== "js") await fetchPart(part, choice); // So that swapping is quick.
    await prepare();
} catch (e) {
    fail(e);
}
