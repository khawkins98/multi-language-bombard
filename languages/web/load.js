// Loads the three parts of the game and joins them. The page, the conformance check and the benchmark all use this file.
//
// Each Wasm module has its own memory. JavaScript uses the same typed records
// directly. Each load creates an independent instance, including in split screen.

import { WEAPONS } from "./weapons.js";
import { SHADERS } from "./shaders.js";

export const NAMES = { blood: "Blood", cpp: "C++", rust: "Rust", zig: "Zig", js: "JavaScript" };
export const WASM = ["blood", "cpp", "rust", "zig"];
const choices = [...WASM, "js"];
export const PARTS = { game: choices, physics: choices, graphics: choices };
export const JS_FILES = {
    game: ["game.js", "levels.js"],
    physics: ["physics.js", "world.js", "shapes.js", "solver.js", "matrix.js"],
    graphics: ["graphics.js"],
};
export const LEVELS = ["Cottage", "Footbridge", "Watchtower", "Siege", "Small manor", "Manor", "Great manor", "Roman fort", "Square keep", "Round castle", "Star fort"];
export const SHOTS = ["Iron ball", "Boulder", "Bomb", "Bouncy ball", "Grapeshot"];
export const SOUNDS = ["fire", "timber", "stone", "ground", "bounce", "snap", "crack", "blast", "glass"];
export const PHASE = { settling: 0, playing: 1, ending: 2, finished: 3 };
export const THING = 21;
const READ = ["phase", "score", "stars", "shots", "bombs", "reload", "parts", "moving", "broken", "cracked", "ringX", "ringY", "ringZ", "dummies", "down", "eyeX", "eyeY", "eyeZ", "yaw", "pitch", "flying"];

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
    if (wasm === "js") return (await import("./physics.js")).createPhysics();
    let target = new Float32Array(0);
    const { x, size } = await open(wasm, ({ floats }) => ({
        phys_out: (ptr, len) => target.set(floats(ptr, Math.min(len, target.length))),
    }));
    const h = x.phys_new();
    return { x, h, memory: size, into: (array) => (target = array), step: () => x.phys_step(h) };
}

const REPORTS = { phys_hits: 6, phys_knocks: 6, phys_crushed: 3, phys_poses: 7, phys_stress: 8 };
const ORDERS = ["phys_reset", "phys_hold", "phys_box", "phys_chunk", "phys_transfer_joints", "phys_ball", "phys_remove", "phys_weld", "phys_limb", "phys_blast", "phys_awake", "phys_broken"];

/**
 * A game that runs on a physics module and draws through `graphics.frame(things, count, eye, direction, options)`.
 * `things` is a view into the game's memory: use it before returning, and do not keep it.
 * `play(sound, energy, x, y, z)` receives the sounds; `sound` is an index into SOUNDS.
 */
export async function loadGame(wasm, physics, graphics, play = () => {}) {
    if (wasm === "js") return (await import("./game.js")).createGame(physics, graphics, play, READ);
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
        gfx_weapon: (shot, loaded, ptr, capacity) => {
            const model = loaded ? WEAPONS[shot].loaded : WEAPONS[shot].empty;
            if (model.length > capacity * THING) throw new RangeError("Weapon exceeds drawing buffer");
            floats(ptr, model.length).set(model);
            return model.length / THING;
        },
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
        jump: (toggle = false) => x.game_jump(h, toggle ? 1 : 0),
        move: (f, r, up = 0) => x.game_move(h, f, r, up),
        aimAt: (px, py, pz) => x.game_aim_at(h, px, py, pz),
        pick: (shot) => x.game_pick(h, shot),
        fire: () => x.game_fire(h) !== 0,
        read: (name) => read(READ.indexOf(name)),
        state: () => Object.fromEntries(READ.map((name, i) => [name, read(i)])),
        memory: size,
    };
}

const utf8 = new TextDecoder();

/** A graphics module driving a WebGL 2 context (or anything offering the same methods). */
export async function loadGraphics(wasm, gl) {
    if (wasm === "js") return (await import("./graphics.js")).createGraphics(gl);
    let current = null;
    const placed = new Float32Array(2);
    const objs = [null], kinds = [null], put = (obj, kind = null) => (kinds.push(kind), objs.push(obj) - 1);
    const { x, size } = await open(wasm, ({ floats, bytes }) => ({
        gfx_in: (ptr, len) => {
            const dst = floats(ptr, len);
            dst.set(current.eye, 0);
            dst.set(current.dir, 3);
            dst.set(current.options.sky, 6);
            dst.set(current.options.paint, 9);
            dst.set(current.things, 12);
        },
        gfx_out: (ptr, len) => placed.set(floats(ptr, Math.min(len, placed.length))),
        gl_program: (vs, fs) => {
            const compile = (type, source) => {
                const s = gl.createShader(type);
                gl.shaderSource(s, source);
                gl.compileShader(s);
                return s;
            };
            const p = gl.createProgram();
            gl.attachShader(p, compile(gl.VERTEX_SHADER, SHADERS[vs]));
            gl.attachShader(p, compile(gl.FRAGMENT_SHADER, SHADERS[fs]));
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`The shaders do not link. ${gl.getProgramInfoLog(p)}`);
            return put(p, "program");
        },
        gl_uniform: (prog, ptr, len) => {
            const loc = gl.getUniformLocation(objs[prog], utf8.decode(bytes(ptr, len)));
            return loc ? put(loc) : -1;
        },
        gl_create_texture: () => put(gl.createTexture(), "texture"),
        gl_create_framebuffer: () => put(gl.createFramebuffer(), "framebuffer"),
        gl_create_buffer: () => put(gl.createBuffer(), "buffer"),
        gl_create_vertex_array: () => put(gl.createVertexArray(), "vao"),
        gl_bind_texture: (target, tex) => gl.bindTexture(target, objs[tex]),
        gl_tex_storage_2d: (target, levels, format, w, h) => gl.texStorage2D(target, levels, format, w, h),
        gl_tex_parameter_i: (target, pname, param) => gl.texParameteri(target, pname, param),
        gl_bind_framebuffer: (target, fb) => gl.bindFramebuffer(target, objs[fb]),
        gl_framebuffer_texture_2d: (target, att, tt, tex, level) => gl.framebufferTexture2D(target, att, tt, objs[tex], level),
        gl_bind_vertex_array: (vao) => gl.bindVertexArray(objs[vao]),
        gl_bind_buffer: (target, buf) => gl.bindBuffer(target, objs[buf]),
        gl_buffer_alloc: (target, len, usage) => gl.bufferData(target, len >>> 0, usage),
        gl_buffer_data: (target, ptr, len, usage) => gl.bufferData(target, floats(ptr, len), usage),
        gl_buffer_sub_data: (target, offset, ptr, len) => gl.bufferSubData(target, offset >>> 0, floats(ptr, len)),
        gl_enable_vertex_attrib_array: (i) => gl.enableVertexAttribArray(i),
        gl_vertex_attrib_pointer: (i, count, type, norm, stride, off) => gl.vertexAttribPointer(i, count, type, norm !== 0, stride, off),
        gl_vertex_attrib_divisor: (i, divisor) => gl.vertexAttribDivisor(i, divisor),
        gl_active_texture: (tex) => gl.activeTexture(tex),
        gl_viewport: (vx, vy, w, h) => gl.viewport(vx, vy, w, h),
        gl_enable: (cap) => gl.enable(cap),
        gl_disable: (cap) => gl.disable(cap),
        gl_polygon_offset: (factor, units) => gl.polygonOffset(factor, units),
        gl_clear_color: (r, g, b, a) => gl.clearColor(r, g, b, a),
        gl_clear: (mask) => gl.clear(mask),
        gl_use_program: (p) => gl.useProgram(objs[p]),
        gl_uniform_1i: (loc, v) => gl.uniform1i(objs[loc], v),
        gl_uniform_3f: (loc, vx, vy, vz) => gl.uniform3f(objs[loc], vx, vy, vz),
        gl_uniform_matrix_4fv: (loc, transpose, ptr, len) => gl.uniformMatrix4fv(objs[loc], transpose !== 0, floats(ptr, len)),
        gl_blend_func: (s, d) => gl.blendFunc(s, d),
        gl_depth_mask: (flag) => gl.depthMask(flag !== 0),
        gl_draw_arrays_instanced: (mode, first, count, n) => gl.drawArraysInstanced(mode, first, count, n),
    }));
    const h = x.gfx_new();
    return {
        frame(things, count, eye, direction, options) {
            current = { things, eye, dir: direction, options };
            x.gfx_frame(h, count, options.width, options.height);
        },
        place(px, py, pz) {
            x.gfx_place(h, px, py, pz);
            return [placed[0], placed[1]];
        },
        dispose() {
            for (let i = 1; i < objs.length; i++) {
                const o = objs[i], k = kinds[i];
                if (!o || !k) continue;
                if (k === "program") gl.deleteProgram?.(o);
                else if (k === "texture") gl.deleteTexture?.(o);
                else if (k === "framebuffer") gl.deleteFramebuffer?.(o);
                else if (k === "buffer") gl.deleteBuffer?.(o);
                else if (k === "vao") gl.deleteVertexArray?.(o);
                objs[i] = null;
            }
        },
        memory: size,
    };
}
