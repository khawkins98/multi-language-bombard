// Loads one implementation. The page, the conformance check and the benchmark all use this file.

export const LANGUAGES = ["blood", "cpp", "rust"];
export const LEVELS = ["Cottage", "Footbridge", "Watchtower", "Siege"];
export const SHOTS = ["Iron ball", "Boulder", "Bomb", "Bouncy ball"];
export const SOUNDS = ["fire", "timber", "stone", "ground", "bounce", "snap", "crack", "blast"];
export const PHASE = { settling: 0, playing: 1, ending: 2, finished: 3 };
const READ = ["phase", "score", "stars", "shots", "bombs", "reload", "parts", "moving", "broken", "cracked", "ringX", "ringY"];

/**
 * Starts a game from wasm bytes or a compiled module. `gl` receives the drawing calls, with typed arrays in place of pointers.
 * The arrays are views into wasm memory: use them before returning, and do not keep them.
 * `play(sound, energy, x, y, z)` receives the sounds; `sound` is an index into SOUNDS.
 */
export async function load(wasm, gl, play = () => {}) {
    let memory;
    const floats = (ptr, len) => new Float32Array(memory.buffer, ptr >>> 0, len);
    const env = {
        gl_mesh: (p, n) => gl.mesh(floats(p, n)),
        gl_instances: (p, n) => gl.instances(floats(p, n * 11)),
        gl_begin_shadow: (p, n) => gl.beginShadow(floats(p, n)),
        gl_begin_main: (v, vn, l, ln, e, en) => gl.beginMain(floats(v, vn), floats(l, ln), floats(e, en)),
        gl_draw: (first, count, from, instances) => gl.draw(first, count, from, instances),
        snd_play: play,
        gl_now: () => performance.now(),
        emscripten_notify_memory_growth: () => {},
    };
    // The C++ library asks for these two under their standard names.
    const wasi_snapshot_preview1 = {
        clock_time_get: (_id, _precision, out) => {
            new DataView(memory.buffer).setBigUint64(out >>> 0, BigInt(Math.round(performance.now() * 1e6)), true);
            return 0;
        },
        fd_write: () => 0,
    };
    const result = await WebAssembly.instantiate(wasm, { env, wasi_snapshot_preview1 });
    const instance = result.instance ?? result;
    const x = instance.exports;
    memory = x.memory;
    (x._initialize ?? x.__wasm_call_ctors)?.();
    const h = x.game_new();
    return {
        start: (level, freePlay = false) => x.game_start(h, level, freePlay ? 1 : 0),
        physics: () => x.game_physics(h),
        rules: () => x.game_rules(h),
        draw: (aspect) => x.game_draw(h, aspect),
        turn: (dx, dy) => x.game_turn(h, dx, dy),
        aimAt: (px, py, pz) => x.game_aim_at(h, px, py, pz),
        pick: (shot) => x.game_pick(h, shot),
        fire: () => x.game_fire(h) !== 0,
        read: (name) => x.game_read(h, READ.indexOf(name)),
        state: () => Object.fromEntries(READ.map((name, i) => [name, x.game_read(h, i)])),
        memory: () => memory.buffer.byteLength,
    };
}
