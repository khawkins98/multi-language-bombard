// The page: input, timing, presets, split-screen comparison and swapping the parts of the game.
import { COLLAPSES, MEASURES, compare, compareGraphics, compareMixes, comparePhysics, idleWebGl } from "./bench.js";
import { shotsIn } from "./levels.js";
import { openWebGl } from "./graphics.js";
import { JS_FILES, LEVELS, NAMES, PARTS, PHASE, SHOTS, loadGame, loadGraphics, loadPhysics } from "./load.js";
import { createSpeaker, prepare } from "./sound.js";

const $ = (id) => document.getElementById(id);
const dialogOpen = () => $("compare").open || $("scenarios").open;
const stage = $("stage");
const STEP = 1000 / 60;
const BOMB = SHOTS.indexOf("Bomb");
// Longest silent replay when the player swaps the game's language, in milliseconds. Past this the shots are fired again in view.
const PATIENCE = 1500;
// The world takes on the colour of the language that runs the game: sky, then shots.
const COLOURS = {
    blood: { sky: [0.87, 0.66, 0.65], paint: [0.6, 0.06, 0.1] },
    cpp: { sky: [0.63, 0.75, 0.88], paint: [0.06, 0.28, 0.58] },
    zig: { sky: [0.61, 0.81, 0.73], paint: [0.02, 0.38, 0.27] },
    js: { sky: [0.77, 0.71, 0.92], paint: [0.39, 0.16, 0.67] },
    rust: { sky: [0.9, 0.77, 0.58], paint: [0.6, 0.27, 0.02] },
};
const PRESETS = [
    ...PARTS.game.map(id => ({
        id, label: id === "js" ? "All JS" : `All ${NAMES[id]}`, stack: { game: id, physics: id, graphics: id },
    })),
    { id: "blood-js", label: "Blood + JS", stack: { game: "blood", physics: "blood", graphics: "js" } },
];
const usesJS = p => p.chosen.game === "js" || p.chosen.physics === "js";
const sameStack = (a, b) => a.game === b.game && a.physics === b.physics && a.graphics === b.graphics;
const presetFor = (stack) => PRESETS.find((p) => sameStack(p.stack, stack)) ?? null;
const stackLabel = (stack) => {
    const preset = presetFor(stack);
    if (preset) return preset.label;
    return `${NAMES[stack.game]} / ${NAMES[stack.physics]} / ${stack.graphics === "js" ? "JS" : NAMES[stack.graphics]}`;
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
let panes = []; // 1 to 4 independent game + physics + graphics + WebGL contexts.
let customOpen = false;
let level = 0, endless = false, shot = 0;
// Everything the player did since the level started, so that it can be done again. Other physics takes longer or shorter to
// settle, so each action has two times: steps since the level was built, and steps since play began.
let steps = 0, began = null, firstShot = 0, log = [];
let script = null; // What is still to be done again.
const keys = new Set(); // Held WASD keys.

const primary = () => panes[0];
// A JS world may settle on a different tick. Hold the first shot and the replay
// clock until every viewport can accept the same input.
const settling = () => panes.some(p => p.game.read("phase") === PHASE.settling);

// ---------------------------------------------------------------- sound

let audio = null, speaker = null;
// Browsers allow sound only after a touch, click or key.
function wakeSound() {
    if (!$("sound").checked || !("AudioContext" in window)) return;
    audio ??= new AudioContext();
    speaker ??= createSpeaker(audio);
    if (audio.state !== "running") audio.resume();
}
function play(...event) {
    // Catching up after a swap, and a level settling, are silent.
    const p = primary();
    if (!p || swapping || p.settling || !$("sound").checked || audio?.state !== "running") return;
    speaker.play(...event);
}
function syncListener() {
    const p = primary();
    if (!speaker || !p?.game) return;
    speaker.setListener(p.game.read("eyeX"), p.game.read("eyeY"), p.game.read("eyeZ"), p.game.read("yaw"));
}
for (const type of ["pointerdown", "pointerup", "keydown"]) addEventListener(type, wakeSound, { capture: true });
$("stress").addEventListener("change", (e) => ($("scale").hidden = !e.target.checked));
$("sound").addEventListener("change", (e) => (e.target.checked ? wakeSound() : audio?.suspend()));

// ---------------------------------------------------------------- loading and panes

const files = {};
const fetchPart = (part, choice) => (files[`${part}-${choice}`] ??= (async () => {
    if (choice === "js") {
        const downloads = await Promise.all(JS_FILES[part].map(async name => {
            const bytes = await download(name);
            return { size: bytes.byteLength, zipped: await zippedSize(bytes) };
        }));
        const sum = key => downloads.reduce((n, d) => n + d[key], 0);
        return { module: "js", size: sum("size"), zipped: downloads[0].zipped === null ? null : sum("zipped") };
    }
    const bytes = await download(`${part}-${choice}.wasm`);
    return { size: bytes.byteLength, zipped: await zippedSize(bytes), module: await WebAssembly.compile(bytes) };
})());

async function moduleFor(part, choice) {
    return choice === "js" ? "js" : (await fetchPart(part, choice)).module;
}

async function download(name) {
    const response = await fetch(name);
    if (!response.ok) throw new Error(`Could not load ${name} (${response.status}).`);
    return response.arrayBuffer();
}

async function zippedSize(bytes) {
    if (!("CompressionStream" in window)) return null;
    return (await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()).byteLength;
}

async function graphicsFor(pane, choice) {
    let g = pane.graphicsCache[choice];
    if (!g) {
        g = await loadGraphics(await moduleFor("graphics", choice), pane.gl);
        pane.graphicsCache[choice] = g;
    }
    return {
        frame(...args) {
            const from = performance.now();
            g.frame(...args);
            pane.drawing = performance.now() - from;
        },
        place: g.place,
    };
}

function createPaneDom(index) {
    const canvas = element("canvas", { className: "pane-view", tabIndex: index === 0 ? 0 : -1 });
    if (index === 0) {
        canvas.id = "view";
        canvas.setAttribute("aria-label", "Cannon view. Drag or use arrow keys to aim, WASD to move, right-click or Space to fire, wheel to change shot.");
    }
    const ring = element("div", { className: "ring", hidden: true });
    if (index === 0) ring.id = "ring";

    const select = element("select", { className: "pane-stack", ariaLabel: `Pane ${index + 1} stack` });
    for (const preset of PRESETS) select.append(new Option(preset.label, preset.id));
    select.append(new Option("Custom", "custom"));

    const timesEl = element("span", { className: "pane-times" }, "");
    const hud = element("div", { className: "pane-hud", hidden: panes.length < 2 }, select, timesEl);
    const root = element("div", { className: "pane" }, canvas, ring, hud);
    return { root, canvas, ring, hud, select, timesEl };
}

async function createPane(index, stack, withSound) {
    const dom = createPaneDom(index);
    stage.append(dom.root);
    const gl = openWebGl(dom.canvas);
    const onLost = () => fail(new Error("The browser took back the graphics card."));
    dom.canvas.addEventListener("webglcontextlost", onLost);
    const pane = {
        index,
        ...dom,
        gl,
        onLost,
        graphicsCache: {},
        screen: null,
        physics: null,
        game: null,
        chosen: { ...stack },
        drawing: 0,
        recent: [],
        settling: true,
        withSound,
    };
    pane.root.dataset.lang = pane.chosen.game;
    dom.select.addEventListener("change", (e) => {
        const preset = PRESETS.find((p) => p.id === e.target.value);
        if (!preset) return;
        setPaneStack(pane, preset.stack).catch(fail);
    });
    pane.screen = await graphicsFor(pane, pane.chosen.graphics);
    await loadPaneEngine(pane);
    syncPaneHud(pane);
    return pane;
}

async function loadPaneEngine(pane) {
    const [g, p] = await Promise.all([moduleFor("game", pane.chosen.game), moduleFor("physics", pane.chosen.physics)]);
    pane.physics = await loadPhysics(p);
    pane.game = await loadGame(g, pane.physics, pane.screen, pane.withSound ? play : () => {});
}

function disposePane(pane) {
    pane.canvas.removeEventListener("webglcontextlost", pane.onLost);
    for (const g of Object.values(pane.graphicsCache)) g.dispose?.();
    pane.graphicsCache = {};
    pane.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    pane.root.remove();
    pane.game = null;
    pane.physics = null;
    pane.screen = null;
    pane.gl = null;
}

function syncPaneHud(pane) {
    pane.root.dataset.lang = pane.chosen.game;
    const preset = presetFor(pane.chosen);
    const customOpt = pane.select.querySelector('option[value="custom"]');
    if (customOpt) {
        customOpt.hidden = !!preset;
        customOpt.textContent = preset ? "Custom" : stackLabel(pane.chosen);
    }
    pane.select.value = preset ? preset.id : "custom";
    pane.hud.hidden = panes.length < 2;
}

function syncStageLayout() {
    stage.dataset.panes = String(panes.length);
    document.body.dataset.split = String(panes.length > 1);
    for (const b of $("split").querySelectorAll("button")) b.setAttribute("aria-pressed", Number(b.dataset.panes) === panes.length);
    for (const p of panes) syncPaneHud(p);
    // Defer resize until layout has applied so getBoundingClientRect returns exact tile dimensions.
    resize();
}

function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    for (const p of panes) {
        const w = Math.max(1, Math.round((p.canvas.clientWidth || innerWidth) * dpr));
        const h = Math.max(1, Math.round((p.canvas.clientHeight || innerHeight) * dpr));
        if (p.canvas.width !== w || p.canvas.height !== h) {
            p.canvas.width = w;
            p.canvas.height = h;
        }
    }
}

function nextDistinctStack(used) {
    for (const preset of PRESETS) {
        if (!used.some((s) => sameStack(s, preset.stack))) return { ...preset.stack };
    }
    return { ...PRESETS[0].stack };
}

/** Plays everything so far on `next`, unseen, which brings it to exactly the same moment. */
async function catchUp(next, target = steps, past = log) {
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

async function setPaneCount(count) {
    if (swapping || count === panes.length || count < 1 || count > 4) return;
    swapping = true;
    try {
        if (count < panes.length) {
            while (panes.length > count) disposePane(panes.pop());
        } else {
            const p0 = primary();
            const recentSteps = p0.recent.reduce((sum, t) => sum + t.steps, 0) || 1;
            const stepMs = ((mean(p0.recent, "physics") + mean(p0.recent, "game")) * p0.recent.length) / recentSteps;
            const canCatchUp = (!fired(log) || !panes.some(usesJS)) && (count - panes.length) * steps * stepMs < PATIENCE;
            const used = panes.map((p) => p.chosen);
            while (panes.length < count) {
                const stack = nextDistinctStack(used);
                used.push(stack);
                const pane = await createPane(panes.length, stack, false);
                panes.push(pane);
                if (canCatchUp) {
                    await catchUp(pane.game);
                    pane.settling = pane.game.read("phase") === PHASE.settling;
                }
            }
            if (!canCatchUp) again();
        }
        syncStageLayout();
        showChoices();
        last = 0;
        carry = 0;
        for (const p of panes) p.recent.length = 0;
    } finally {
        swapping = false;
    }
}

async function setPaneStack(pane, nextStack) {
    if (swapping || sameStack(pane.chosen, nextStack)) return;
    const prev = { ...pane.chosen };
    swapping = true;
    pane.chosen = { ...nextStack };
    syncPaneHud(pane);
    if (pane === primary()) showChoices();
    try {
        if (prev.graphics !== nextStack.graphics) {
            pane.screen = await graphicsFor(pane, nextStack.graphics);
            pane.game.drawWith(pane.screen);
        }
        const needEngine = prev.game !== nextStack.game || prev.physics !== nextStack.physics;
        if (needEngine) {
            await loadPaneEngine(pane);
            const p0 = primary();
            const canCatchUp = prev.physics === nextStack.physics
                && (!fired(log) || (prev.game !== "js" && !usesJS(pane)))
                && steps * (mean(p0.recent, "physics") + mean(p0.recent, "game")) < PATIENCE;
            if (canCatchUp) {
                await catchUp(pane.game);
                pane.settling = pane.game.read("phase") === PHASE.settling;
            } else {
                again();
            }
        }
    } finally {
        swapping = false;
    }
    for (const p of panes) p.recent.length = 0;
    last = 0;
}

async function choose(part, choice) {
    const p = primary();
    if (!p || swapping || p.chosen[part] === choice) return;
    await setPaneStack(p, { ...p.chosen, [part]: choice });
}

// ---------------------------------------------------------------- actions and stepping

function act(name, ...args) {
    log.push({ step: steps, since: began === null ? 0 : steps - began, name, args });
    if (name === "pick") shot = args[0];
    if (name === "fire" && script) say("");
    let result = false;
    for (const p of panes) {
        const r = p.game[name](...args);
        if (p === primary()) result = r;
    }
    return result;
}
/** Something the player does, which ends any replay. */
function player(name, ...args) {
    if (script) say("");
    script = null;
    return act(name, ...args);
}

function step(allTimes, readInput) {
    while (script?.length && began !== null && script[0].since <= steps - began) {
        const { name, args } = script.shift();
        act(name, ...args);
    }
    if (script?.length === 0) script = null;
    if (readInput && keys.size > 0) {
        const forward = (keys.has("w") ? 1 : 0) - (keys.has("s") ? 1 : 0);
        const right = (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0);
        if (forward !== 0 || right !== 0) player("move", forward, right);
    }
    for (let i = 0; i < panes.length; i++) {
        const p = panes[i];
        const a = performance.now();
        p.game.step();
        const b = performance.now();
        p.game.rules();
        if (allTimes) {
            const t = allTimes[i];
            t.steps++;
            t.physics += b - a;
            t.game += performance.now() - b;
        }
    }
    steps++;
    if (began === null && !settling()) began = steps;
}

const fired = (list) => list.some(({ name }) => name === "fire");

function start() {
    steps = 0;
    began = null;
    log = [];
    script = null;
    firstShot = shot;
    $("live").replaceChildren();
    for (const time of $("custom-matrix").querySelectorAll(".time")) time.textContent = "";
    for (const p of panes) {
        p.timesEl.textContent = "";
        p.game.start(level, endless);
        p.game.pick(shot);
        p.recent.length = 0;
        p.settling = true;
    }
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

// ---------------------------------------------------------------- frames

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
    if (!panes.length || swapping || dialogOpen()) {
        last = 0;
        return;
    }
    const passed = last ? now - last : STEP, from = performance.now();
    last = now;
    const allTimes = panes.map(() => ({ frame: passed, steps: 0, physics: 0, game: 0, graphics: 0 }));
    for (const p of panes) p.settling = p.game.read("phase") === PHASE.settling;
    if (settling()) {
        for (let i = 0; i < 5 && settling() && performance.now() - from < 30; i++) {
            step(null, false);
        }
        if (began !== null) say(script && fired(script) ? "Same shots again" : "");
        carry = 0;
    } else {
        carry = Math.min(carry + passed, 50);
        while (carry >= STEP * 0.98) {
            step(allTimes, true);
            carry -= STEP;
            // A device that cannot keep up plays in slow motion, so the controls still answer.
            if (performance.now() - from > 12) carry = 0;
        }
        carry = Math.max(carry, 0);
        for (let i = 0; i < panes.length; i++) {
            if (panes[i].recent.push(allTimes[i]) > 90) panes[i].recent.shift();
        }
    }
    syncListener();
    const stress = $("stress").checked;
    for (let i = 0; i < panes.length; i++) {
        const p = panes[i];
        const a = performance.now();
        p.game.draw({ width: p.canvas.width, height: p.canvas.height, stress, ...COLOURS[p.chosen.game] });
        allTimes[i].graphics = p.drawing;
        allTimes[i].game += performance.now() - a - p.drawing;
        placeRing(p);
    }
    if (now - shown > 250) {
        shown = now;
        showLive();
        showControls();
    }
}

function placeRing(p) {
    const [x, y] = p.screen.place(p.game.read("ringX"), p.game.read("ringY"), p.game.read("ringZ"));
    const playing = p.game.read("phase") === PHASE.playing;
    p.ring.hidden = !playing || !(x > 0 && x < 1 && y > 0 && y < 1);
    p.ring.style.transform = `translate(${x * p.canvas.clientWidth}px, ${y * p.canvas.clientHeight}px)`;
}

function mean(list, key) { return list.reduce((sum, t) => sum + t[key], 0) / (list.length || 1); }

const fmtMs = (ms) => `${ms.toFixed(ms < 10 ? 2 : 1)} ms`;

function showLive() {
    const p0 = primary();
    if (!p0 || p0.recent.length < 10) return;
    const s = p0.game.state();
    const stepped = p0.recent.reduce((n, t) => n + t.steps, 0) || 1;
    const speed = (mean(p0.recent, "steps") * STEP) / mean(p0.recent, "frame");
    const per = {
        physics: (mean(p0.recent, "physics") * p0.recent.length) / stepped,
        game: mean(p0.recent, "game"),
        graphics: mean(p0.recent, "graphics"),
    };
    for (const [part, ms] of Object.entries(per)) $(`time-${part}`).textContent = fmtMs(ms);
    const facts = [`${Math.round(1000 / mean(p0.recent, "frame"))} fps`, `${s.parts.toLocaleString("en")} parts`];
    if (s.dummies) facts.push(`${s.down} of ${s.dummies} dummies down`);
    if (speed < 0.93 && p0.recent.length > 45) facts.push(`${Math.round(speed * 100)}% speed`);
    $("live").replaceChildren(...facts.map((text) => element("span", {}, text)));

    if (panes.length > 1) {
        for (const p of panes) {
            if (p.recent.length < 5) continue;
            const n = p.recent.reduce((sum, t) => sum + t.steps, 0) || 1;
            const stepMs = ((mean(p.recent, "physics") + mean(p.recent, "game")) * p.recent.length) / n;
            const drawMs = mean(p.recent, "graphics");
            p.timesEl.textContent = `step ${fmtMs(stepMs)} · draw ${fmtMs(drawMs)}`;
        }
    }
}

function showControls() {
    const p0 = primary();
    if (!p0) return;
    const s = p0.game.state();
    $("fire").disabled = settling() || s.phase !== PHASE.playing || (shot === BOMB && s.bombs === 0);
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
    const p0 = primary();
    if (!p0) return;
    document.body.dataset.running = p0.chosen.game;
    const active = presetFor(p0.chosen);
    for (const b of $("preset-bar").querySelectorAll("button[data-preset]")) {
        b.setAttribute("aria-pressed", active?.id === b.dataset.preset);
    }
    $("toggle-custom").setAttribute("aria-expanded", String(customOpen));
    $("custom-matrix").hidden = !customOpen;
    for (const b of $("custom-matrix").querySelectorAll("button")) {
        b.setAttribute("aria-pressed", p0.chosen[b.dataset.part] === b.dataset.choice);
    }
    syncPaneHud(p0);
}

// ---------------------------------------------------------------- input

function fire() {
    if (!ready() || settling() || !player("fire")) return;
    showControls();
}
const ready = () => panes.length > 0 && !swapping;

let drag = null;
stage.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".pane-hud")) return;
    if (!ready()) return;
    if (e.button === 2) {
        e.preventDefault();
        fire();
        return;
    }
    if (e.button !== 0 && e.pointerType === "mouse") return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    stage.setPointerCapture(e.pointerId);
});
stage.addEventListener("pointermove", (e) => {
    if (drag?.id !== e.pointerId || !ready()) return;
    const k = 0.9 / Math.min(innerWidth, innerHeight);
    player("turn", (e.clientX - drag.x) * k, (drag.y - e.clientY) * k);
    drag.x = e.clientX;
    drag.y = e.clientY;
});
for (const type of ["pointerup", "pointercancel"]) stage.addEventListener(type, (e) => { if (drag?.id === e.pointerId) drag = null; });

let wheelAccum = 0, lastWheel = 0;
stage.addEventListener("wheel", (e) => {
    if (e.target.closest(".pane-hud")) return;
    if (!ready() || dialogOpen()) return;
    e.preventDefault();
    if (e.deltaY === 0) return;
    const now = performance.now();
    if (now - lastWheel > 150) wheelAccum = 0;
    lastWheel = now;
    wheelAccum += e.deltaY;
    if (e.deltaMode === 0 && Math.abs(wheelAccum) < 4) return;
    const dir = wheelAccum > 0 ? 1 : -1;
    wheelAccum = 0;
    let next = (shot + dir + SHOTS.length) % SHOTS.length;
    if (next === BOMB && primary().game.read("bombs") === 0) next = (next + dir + SHOTS.length) % SHOTS.length;
    player("pick", next);
    showControls();
}, { passive: false });

$("fire").addEventListener("pointerdown", (e) => { if (e.button === 0) fire(); });
$("fire").addEventListener("click", (e) => { if (e.detail === 0) fire(); }); // Keyboard and assistive technology.

addEventListener("keydown", (e) => {
    if (dialogOpen() || !ready() || e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "w" || k === "a" || k === "s" || k === "d") {
        if (e.target.matches('select, textarea, input:not([type="checkbox"])')) return;
        keys.add(k);
        e.preventDefault();
        return;
    }
    if (e.target.matches("button, select, input, textarea")) return;
    const turn = { ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, 0.015], ArrowDown: [0, -0.015] }[e.key];
    if (turn) player("turn", ...turn);
    else if (e.key === " " && !e.repeat) fire();
    else return;
    e.preventDefault();
});
addEventListener("keyup", (e) => {
    const k = e.key.toLowerCase();
    if (k === "w" || k === "a" || k === "s" || k === "d") keys.delete(k);
});
addEventListener("blur", () => keys.clear());

// Preset buttons + Custom matrix toggle
for (const preset of PRESETS) {
    const b = element("button", {}, preset.label);
    b.dataset.preset = preset.id;
    b.addEventListener("click", () => {
        if (!ready()) return;
        setPaneStack(primary(), preset.stack).catch(fail);
    });
    $("preset-bar").append(b);
}
const customToggle = element("button", { id: "toggle-custom" }, "Custom");
customToggle.setAttribute("aria-expanded", "false");
customToggle.setAttribute("aria-controls", "custom-matrix");
customToggle.addEventListener("click", () => {
    customOpen = !customOpen;
    showChoices();
});
$("preset-bar").append(customToggle);

// Use the same column order for all three parts.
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
    $("custom-matrix").append(name, group, element("span", { id: `time-${part}`, className: "time" }));
}

// Split-screen selector (1, 2, 3, 4)
for (const [count, label] of [[1, "Single view"], [2, "2-way split"], [3, "3-way split"], [4, "4-way split"]]) {
    const b = element("button", { ariaLabel: label, title: label }, String(count));
    b.dataset.panes = String(count);
    b.addEventListener("click", () => setPaneCount(count).catch(fail));
    $("split").append(b);
}

// Lay out the forts first without renumbering the original replay scripts.
const scenarios = $("scenarios");
const cards = LEVELS.map((name, i) => {
    const preview = element("span", { className: "preview" });
    preview.style.backgroundPositionY = `${100 * i / (LEVELS.length - 1)}%`;
    const card = element("button", {}, preview, element("strong", {}, name), element("small"));
    card.addEventListener("click", () => {
        scenarios.close();
        if (level === i) return;
        level = i;
        showLevel();
        start();
    });
    return card;
});
$("forts").append(...cards.slice(7));
$("buildings").append(...cards.slice(0, 7));

function showLevel() {
    $("level").textContent = LEVELS[level];
    $("level").setAttribute("aria-label", `Scenarios, current layout: ${LEVELS[level]}`);
    cards.forEach((card, i) => {
        card.setAttribute("aria-current", String(i === level));
        card.querySelector("small").textContent = endless ? "Endless" : `${shotsIn[i]} shots`;
    });
}
showLevel();
$("level").addEventListener("click", () => {
    if (!ready()) return;
    keys.clear();
    drag = null;
    scenarios.showModal();
    scenarios.scrollTop = 0;
});
$("resume").addEventListener("click", () => scenarios.close());
// Keep arrows and Space in the game after Resume, Escape or any card.
scenarios.addEventListener("close", () => $("view").focus());
$("restart").addEventListener("click", () => { if (ready()) start(); });
$("again").addEventListener("click", () => { if (ready()) again(); });
$("endless").addEventListener("change", (e) => {
    endless = e.target.checked;
    showLevel();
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
if ("ResizeObserver" in window) new ResizeObserver(resize).observe(stage);
document.addEventListener("visibilitychange", () => { last = 0; keys.clear(); });
document.addEventListener("contextmenu", (e) => { if (!dialogOpen()) e.preventDefault(); });

// ---------------------------------------------------------------- the comparison

const kb = (n) => (n === null ? "" : `${Math.round(n / 1000)} KB`);
const row = (name, note, cells) => element("tr", {}, element("th", { scope: "row" }, name, element("span", {}, note)), ...cells.map((text) => element("td", {}, text)));

async function openCompare() {
    keys.clear();
    $("compare").showModal();
    const langs = PARTS.game;
    const [games, phys, gfx] = await Promise.all([
        Promise.all(langs.map((c) => fetchPart("game", c))),
        Promise.all(langs.map((c) => fetchPart("physics", c))),
        Promise.all(langs.map((c) => fetchPart("graphics", c))),
    ]);
    if ($("results").children.length === 0) {
        const sizeNote = games[0].zipped === null ? "uncompressed" : "gzip, per file";
        $("results").append(
            row("Game download", sizeNote, games.map((f) => kb(f.zipped ?? f.size))),
            row("Physics download", sizeNote, phys.map((f) => kb(f.zipped ?? f.size))),
            row("Graphics download", sizeNote, gfx.map((f) => kb(f.zipped ?? f.size))),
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
        for (const choice of PARTS[part]) code[part][choice] = await moduleFor(part, choice);
    }
    // The graphics draw on nothing here. The live figure at the top of the page has the browser's share in it.
    const screens = {};
    for (const l of langs) screens[l] = await loadGraphics(code.graphics[l], idleWebGl());
    const runs = 4 * langs.length + 2 * PARTS.physics.length + 3 * PARTS.graphics.length + 2 * langs.length;
    let done = 0;
    const tick = () => { run.textContent = `${Math.round((++done / runs) * 100)}% done`; };

    const played = await compare(code.game, code.physics.cpp, 3, tick);
    const fell = await comparePhysics(code.physics, code.game.cpp, COLLAPSES.small, 2, tick);
    const drawn = await compareGraphics(screens, code.game.cpp, code.physics.cpp, 2, tick);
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
    add("Physics, collapse", "each step as the small manor comes down", fell, "collapse", "ms");
    add("Physics, rubble", "each step once it is down", fell, "rubble", "ms");
    add("Graphics", "one frame, without WebGL's share", drawn, "frame", "µs", 1000);
    add("All three", "one step and one frame as the small manor comes down", mixed, "whole", "ms");
    $("results").append(row("Wasm memory", "all three modules, excluding the JS heap", langs.map((l) => l === "js" ? "—" : `${(mixed[l].memory / 1048576).toFixed(1)} MiB`)));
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
    say("Loading");
    const first = await createPane(0, PRESETS[0].stack, true);
    panes.push(first);
    syncStageLayout();
    showChoices();
    start();
    requestAnimationFrame(frame);
    window.bombard = {
        act: (...a) => player(...a),
        state: () => primary().game.state(),
        get chosen() { return primary().chosen; },
        busy: () => swapping,
        replaying: () => script?.length ?? 0,
        steps: () => steps,
        audio: () => audio?.state,
        panes: () => panes.length,
        setPanes: (n) => setPaneCount(n),
        paneStates: () => panes.map((p) => ({ chosen: { ...p.chosen }, state: p.game.state() })),
    };
    for (const [part, choices] of Object.entries(PARTS)) for (const choice of choices) if (choice !== "js") await fetchPart(part, choice); // So that swapping is quick.
    await prepare();
} catch (e) {
    fail(e);
}
