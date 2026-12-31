// The page: input, timing, and switching between the three implementations.
import { MEASURES, compare } from "./bench.js";
import { createGl } from "./gl.js";
import { LANGUAGES, LEVELS, PHASE, SHOTS, load } from "./load.js";
import { createSpeaker, prepare } from "./sound.js";

const $ = (id) => document.getElementById(id);
const canvas = $("view");
const STEP = 1000 / 60;
// The world takes on the running language's colour: sky, then shots.
const COLOURS = {
    blood: [[0.87, 0.66, 0.65], [0.6, 0.06, 0.1]],
    cpp: [[0.63, 0.75, 0.88], [0.06, 0.28, 0.58]],
    rust: [[0.9, 0.77, 0.58], [0.6, 0.27, 0.02]],
};

const say = (title, detail = "") => {
    $("message").hidden = !title;
    $("message").replaceChildren(...(title ? [Object.assign(document.createElement("strong"), { textContent: title }), detail] : []));
};
const fail = (error) => {
    stopped = true;
    console.error(error);
    say("The game stopped", `${error.message ?? error} Reload the page to start again.`);
};

let stopped = false;
let gl;
let game = null, language = null, switching = false;
let level = 0, endless = false, shot = 0;
// Everything the player did since the level started, so another language can replay it.
let steps = 0, log = [];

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
    // Replaying the game in another language, and a level settling, are silent.
    if (switching || !$("sound").checked || audio?.state !== "running" || settling) return;
    speaker.play(...event);
}
for (const type of ["pointerdown", "pointerup", "keydown"]) addEventListener(type, wakeSound, { capture: true });
$("sound").addEventListener("change", (e) => (e.target.checked ? wakeSound() : audio?.suspend()));

// ---------------------------------------------------------------- loading and switching

const files = {};
const fetchLanguage = (name) => (files[name] ??= (async () => {
    const response = await fetch(`${name}.wasm`);
    if (!response.ok) throw new Error(`Could not load ${name}.wasm (${response.status}).`);
    const bytes = await response.arrayBuffer();
    return { size: bytes.byteLength, zipped: await zippedSize(bytes), module: await WebAssembly.compile(bytes) };
})());

async function zippedSize(bytes) {
    if (!("CompressionStream" in window)) return null;
    return (await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()).byteLength;
}

function act(name, ...args) {
    log.push([steps, name, args]);
    return game[name](...args);
}

function step(times) {
    const a = performance.now();
    game.physics();
    const b = performance.now();
    game.rules();
    if (times) {
        times.physics += b - a;
        times.rules += performance.now() - b;
    }
    steps++;
}

function start() {
    steps = 0;
    log = [];
    act("start", level, endless);
    act("pick", shot);
    recent.length = 0;
    say("Settling");
    showControls();
}

// Loads another language and replays the game so far, which brings it to exactly the same moment.
async function switchTo(name) {
    if (switching || name === language) return;
    switching = true;
    document.body.dataset.running = name;
    for (const b of $("languages").children) b.setAttribute("aria-pressed", b.dataset.language === name);
    const { module } = await fetchLanguage(name);
    const next = await load(module, gl, play);
    if (game) {
        const target = steps, actions = log;
        let at = 0, i = 0, pause = performance.now();
        for (;;) {
            for (; i < actions.length && actions[i][0] === at; i++) next[actions[i][1]](...actions[i][2]);
            if (at === target) break;
            next.physics();
            next.rules();
            at++;
            if (performance.now() - pause > 40) {
                await new Promise((r) => setTimeout(r));
                pause = performance.now();
            }
        }
    }
    const first = !game;
    game = next;
    language = name;
    gl.setColours(...COLOURS[name]);
    recent.length = 0;
    last = 0;
    switching = false;
    if (first) start();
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
    if (!game || switching || $("compare").open) {
        last = 0;
        return;
    }
    const passed = last ? now - last : STEP;
    last = now;
    const times = { frame: passed, physics: 0, rules: 0, draw: 0 };
    settling = game.read("phase") === PHASE.settling;
    if (settling) {
        for (let i = 0; i < 5 && game.read("phase") === PHASE.settling; i++) step();
        if (game.read("phase") !== PHASE.settling) say("");
        carry = 0;
    } else {
        carry = Math.min(carry + passed, 50);
        while (carry >= STEP * 0.98) {
            step(times);
            carry -= STEP;
        }
        carry = Math.max(carry, 0);
        if (recent.push(times) > 90) recent.shift();
    }
    const a = performance.now();
    game.draw(canvas.width / canvas.height);
    times.draw = performance.now() - a;
    placeRing();
    if (now - shown > 250) {
        shown = now;
        showLive();
        showControls();
    }
}

function placeRing() {
    const x = game.read("ringX"), y = game.read("ringY");
    const playing = game.read("phase") === PHASE.playing;
    $("ring").hidden = !playing || !(x > 0 && x < 1 && y > 0 && y < 1);
    $("ring").style.transform = `translate(${x * innerWidth}px, ${y * innerHeight}px)`;
}

const mean = (key) => recent.reduce((sum, t) => sum + t[key], 0) / (recent.length || 1);
function showLive() {
    if (recent.length < 10) return;
    const rows = [
        ["Frames a second", Math.round(1000 / mean("frame"))],
        ["Physics", `${mean("physics").toFixed(2)} ms`],
        ["Rules", `${mean("rules").toFixed(2)} ms`],
        ["Drawing", `${mean("draw").toFixed(2)} ms`],
        ["Parts", game.read("parts")],
    ];
    if ($("live").children.length === 0) {
        for (const [name] of rows) $("live").append(Object.assign(document.createElement("dt"), { textContent: name }), document.createElement("dd"));
    }
    rows.forEach(([, value], i) => ($("live").children[i * 2 + 1].textContent = value));
}

function showControls() {
    const s = game.state();
    const canFire = s.phase === PHASE.playing && (shot !== 2 || s.bombs > 0);
    $("fire").disabled = !canFire;
    const left = endless ? "" : `${s.shots} left`;
    if ($("fire").dataset.left !== left) {
        $("fire").dataset.left = left;
        $("fire").replaceChildren("Fire", Object.assign(document.createElement("small"), { textContent: left }));
    }
    [...$("shots").children].forEach((b, i) => {
        b.setAttribute("aria-pressed", i === shot);
        b.disabled = i === 2 && s.bombs === 0;
    });
    if (s.phase === PHASE.finished) {
        const down = `${Math.floor(s.score * 100)}% brought down`;
        say(s.stars ? "★".repeat(s.stars) + "☆".repeat(3 - s.stars) : "Still standing", down);
    }
}

// ---------------------------------------------------------------- input

function fire() {
    if (!game || switching || !act("fire")) return;
    showControls();
}
function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
}

let drag = null;
canvas.addEventListener("pointerdown", (e) => {
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId || !game || switching) return;
    const k = 0.9 / Math.min(innerWidth, innerHeight);
    act("turn", (e.clientX - drag.x) * k, (drag.y - e.clientY) * k);
    drag.x = e.clientX;
    drag.y = e.clientY;
});
for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, (e) => { if (drag?.id === e.pointerId) drag = null; });

$("fire").addEventListener("pointerdown", (e) => { if (e.button === 0) fire(); });
$("fire").addEventListener("click", (e) => { if (e.detail === 0) fire(); }); // Keyboard and assistive technology.
addEventListener("keydown", (e) => {
    if ($("compare").open || !game || switching || e.target.matches("button, select, input")) return;
    const turn = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.015], ArrowDown: [0, -0.015] }[e.key];
    if (turn) act("turn", ...turn);
    else if (e.key === " " && !e.repeat) fire();
    else return;
    e.preventDefault();
});

for (const b of $("languages").children) b.addEventListener("click", () => switchTo(b.dataset.language).catch(fail));
LEVELS.forEach((name, i) => $("level").append(new Option(name, i)));
$("level").addEventListener("change", (e) => {
    level = Number(e.target.value);
    if (game && !switching) start();
});
$("restart").addEventListener("click", () => { if (game && !switching) start(); });
$("endless").addEventListener("change", (e) => {
    endless = e.target.checked;
    if (game && !switching) start();
});
SHOTS.forEach((name, i) => {
    const b = Object.assign(document.createElement("button"), { textContent: name });
    b.addEventListener("click", () => {
        if (!game || switching) return;
        shot = i;
        act("pick", i);
        showControls();
    });
    $("shots").append(b);
});
addEventListener("resize", resize);
document.addEventListener("visibilitychange", () => { last = 0; });
document.addEventListener("contextmenu", (e) => { if (!$("compare").open) e.preventDefault(); });

// ---------------------------------------------------------------- the comparison

const kb = (n) => (n === null ? "" : `${Math.round(n / 1000)} KB`);
const row = (name, note, cells) => {
    const tr = document.createElement("tr"), th = document.createElement("th");
    th.scope = "row";
    th.append(name, Object.assign(document.createElement("span"), { textContent: note }));
    tr.append(th, ...cells.map((text) => Object.assign(document.createElement("td"), { textContent: text })));
    return tr;
};

async function openCompare() {
    $("compare").showModal();
    const loaded = await Promise.all(LANGUAGES.map(fetchLanguage));
    if ($("results").children.length === 0) $("results").append(row("Download", "compressed", loaded.map((f) => kb(f.zipped ?? f.size))));
}

async function runCompare() {
    const run = $("run");
    run.disabled = true;
    $("how").textContent = "Timing. Leave this page open and in view.";
    const modules = {};
    for (const name of LANGUAGES) modules[name] = (await fetchLanguage(name)).module;
    const results = await compare(modules, 6, (done, total) => {
        run.textContent = `${Math.round((done / total) * 100)}% done`;
        return new Promise((r) => setTimeout(r, 30));
    });
    while ($("results").children.length > 1) $("results").lastChild.remove();
    for (const { key, name, unit, note } of MEASURES) {
        if (results.blood[key] === undefined) continue; // This browser's clock is too coarse for it.
        $("results").append(row(name, note, LANGUAGES.map((l) => `${results[l][key].toPrecision(2)} ${unit}`)));
    }
    const worst = Math.max(...LANGUAGES.flatMap((l) => [results[l].spread.whole, results[l].spread.rules, results[l].spread.draw]));
    $("results").append(row("Memory", "at the end of the siege", LANGUAGES.map((l) => `${(results[l].memory / 1048576).toFixed(1)} MB`)));
    $("how").textContent = `Lower is better. At 60 frames a second, a frame has 16.7 ms. The same test repeated here differs by up to ${Math.ceil(worst * 100)}%, so ignore gaps smaller than that.`;
    run.textContent = "Time them again";
    run.disabled = false;
    window.results = results;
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
    gl = createGl(canvas);
    canvas.addEventListener("webglcontextlost", () => fail(new Error("The browser took back the graphics card.")));
    say("Loading");
    await switchTo("blood");
    requestAnimationFrame(frame);
    window.bombard = { act: (...a) => act(...a), state: () => game.state(), language: () => language, busy: () => switching, steps: () => steps, audio: () => audio?.state };
    for (const name of LANGUAGES) await fetchLanguage(name); // So that switching is instant.
    await prepare();
} catch (e) {
    fail(e);
}
