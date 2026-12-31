// Loads the three parts of the game and joins them. The page, the conformance check and the benchmark all use this file.
//
// Each part is a WebAssembly file with memory of its own, so records that pass between them are copied here. Every
// mix of languages pays for the same copies.

export const NAMES = { blood: "Blood", cpp: "C++", rust: "Rust", box3d: "Box3D", js: "JavaScript" };
/** What each part can be. All but the JavaScript graphics are files called <part>-<choice>.wasm. */
export const PARTS = { game: ["blood", "cpp", "rust"], physics: ["box3d", "cpp", "rust", "blood"], graphics: ["js"] };
export const LEVELS = ["Cottage", "Footbridge", "Watchtower", "Siege", "Small manor", "Manor", "Great manor"];
export const SHOTS = ["Iron ball", "Boulder", "Bomb", "Bouncy ball", "Grapeshot"];
export const SOUNDS = ["fire", "timber", "stone", "ground", "bounce", "snap", "crack", "blast", "glass"];
export const PHASE = { settling: 0, playing: 1, ending: 2, finished: 3 };
export const THING = 14;
const READ = ["phase", "score", "stars", "shots", "bombs", "reload", "parts", "moving", "broken", "cracked", "ringX", "ringY", "ringZ", "dummies", "down"];

/** Starts a module from its bytes or a compiled WebAssembly.Module. `imports` receives a function that reads its memory as floats. */
export async function open(wasm, imports) {
    let memory;
    const floats = (ptr, len) => new Float32Array(memory.buffer, ptr >>> 0, len);
    const bytes = (ptr, len) => new Uint8Array(memory.buffer, ptr >>> 0, len);
    // The C and C++ libraries ask for these, whether or not the game ever uses them.
    const library = { emscripten_notify_memory_growth: () => {} };
    const wasi_snapshot_preview1 = {
        clock_time_get: (_id, _precision, out) => {
            new DataView(memory.buffer).setBigUint64(out >>> 0, BigInt(Math.round(performance.now() * 1e6)), true);
            return 0;
        },
        fd_write: () => 0,
    };
    const result = await WebAssembly.instantiate(wasm, { env: { ...library, ...imports({ floats, bytes }) }, wasi_snapshot_preview1 });
    const x = (result.instance ?? result).exports;
    memory = x.memory;
    (x._initialize ?? x.__wasm_call_ctors)?.();
    return { x, floats, bytes, size: () => memory.buffer.byteLength };
}

/** A physics module. Its reports go to whatever was last named with `into`. */
export async function loadPhysics(wasm) {
    let target = new Float32Array(0);
    const { x, size } = await open(wasm, ({ floats }) => ({
        phys_out: (ptr, len) => target.set(floats(ptr, Math.min(len, target.length))),
    }));
    const h = x.phys_new();
    return { x, h, memory: size, into: (array) => (target = array), step: () => x.phys_step(h) };
}

const REPORTS = { phys_hits: 6, phys_knocks: 6, phys_crushed: 1, phys_poses: 7, phys_stress: 1 };
const ORDERS = ["phys_reset", "phys_hold", "phys_box", "phys_chunk", "phys_ball", "phys_remove", "phys_weld", "phys_limb", "phys_blast", "phys_awake", "phys_broken"];

/**
 * A game that runs on a physics module and draws through `graphics.frame(things, count, eye, direction, options)`.
 * `things` is a view into the game's memory: use it before returning, and do not keep it.
 * `play(sound, energy, x, y, z)` receives the sounds; `sound` is an index into SOUNDS.
 */
export async function loadGame(wasm, physics, graphics, play = () => {}) {
    const { x: p, h: world } = physics;
    const seat = { graphics, options: {} };
    const { x, size } = await open(wasm, ({ floats }) => ({
        ...Object.fromEntries(ORDERS.map((name) => [name, (...args) => p[name](world, ...args)])),
        ...Object.fromEntries(Object.entries(REPORTS).map(([name, width]) => [name, (ptr, count) => {
            physics.into(floats(ptr, count * width));
            return name === "phys_knocks" ? p[name](world, count) : p[name](world);
        }])),
        phys_snapped: (ptr) => (physics.into(floats(ptr, 3)), p.phys_snapped(world)),
        phys_ray: (ax, ay, az, bx, by, bz, ptr) => (physics.into(floats(ptr, 3)), p.phys_ray(world, ax, ay, az, bx, by, bz)),
        gfx_frame: (things, count, camera) => seat.graphics.frame(floats(things, count * THING), count, floats(camera, 3), floats(camera + 12, 3), seat.options),
        snd_play: play,
    }));
    const h = x.game_new();
    const read = (i) => x.game_read(h, i);
    return {
        start: (level, freePlay = false) => x.game_start(h, level, freePlay ? 1 : 0),
        step: physics.step,
        rules: () => x.game_rules(h),
        /** `stress` colours each part by its load. The rest goes on to the graphics: width, height, sky and paint. */
        draw(options) {
            seat.options = options;
            x.game_draw(h, options.stress ? 1 : 0);
        },
        drawWith: (other) => (seat.graphics = other),
        turn: (dx, dy) => x.game_turn(h, dx, dy),
        aimAt: (px, py, pz) => x.game_aim_at(h, px, py, pz),
        pick: (shot) => x.game_pick(h, shot),
        fire: () => x.game_fire(h) !== 0,
        read: (name) => read(READ.indexOf(name)),
        state: () => Object.fromEntries(READ.map((name, i) => [name, read(i)])),
        memory: size,
    };
}
