// The graphics module written in JavaScript. The contract is in ../CONTRACT.md.
import { SHADERS } from "./shaders.js";

const SHADOW_SIZE = 2048;
const THING = 21; // Floats in a thing the game lists.
const INST = 22; // Floats in an instance sent to the graphics card (88 bytes).
const CUBE_CORNERS = 36, RINGS = 12, SIDES = 18;
const LOOK = { glass: 4, shot: 7, cloth: 9 };
// Red, green and blue for ground, timber, brick, stone, glass, metal, dummy, shot, cart and cloth. A shot takes the paint colour instead.
// One flat list of floats, because a list of small lists makes a frame take several times as long.
const TINTS = new Float32Array([1, 1, 1, 1.12, 0.92, 0.68, 1.15, 0.62, 0.5, 1, 0.99, 0.95, 0.75, 1, 1.05, 1, 1, 1.05, 1.25, 1, 0.35, 1, 1, 1, 0.8, 0.9, 1.1, 1.1, 0.22, 0.15]);
const GLASS_ALPHA = 0.38;

// ---------------------------------------------------------------- maths, with matrices by columns as WebGL expects

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const k = 1 / Math.sqrt(dot(a, a)); return [a[0] * k, a[1] * k, a[2] * k]; };

function times(a, b) {
    const m = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) m[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return m;
}
function look(eye, dir) {
    const s = unit(cross(dir, [0, 1, 0])), u = cross(s, dir);
    return [s[0], u[0], -dir[0], 0, s[1], u[1], -dir[1], 0, s[2], u[2], -dir[2], 0, -dot(s, eye), -dot(u, eye), dot(dir, eye), 1];
}
function perspective(halfTan, aspect, near, far) {
    const f = 1 / halfTan;
    return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}
const ortho = (half, near, far) => [1 / half, 0, 0, 0, 0, 1 / half, 0, 0, 0, 0, 2 / (near - far), 0, 0, 0, (far + near) / (near - far), 1];

const SUN = unit([0.45, 0.75, 0.5]);
const LIGHT = times(ortho(34, 1, 140), look([-2 + SUN[0] * 70, 2 + SUN[1] * 70, 4 + SUN[2] * 70], SUN.map((v) => -v)));

/** The four sides of the view, and how far a thing at the edge may reach. */
function sides(m, planes) {
    for (let i = 0; i < 4; i++) {
        const row = i >> 1, sign = i % 2 ? -1 : 1, at = i * 5;
        const x = planes[at] = m[3] + sign * m[row];
        const y = planes[at + 1] = m[7] + sign * m[4 + row];
        const z = planes[at + 2] = m[11] + sign * m[8 + row];
        planes[at + 3] = m[15] + sign * m[12 + row];
        planes[at + 4] = Math.sqrt(x * x + y * y + z * z);
    }
}

function visible(planes, x, y, z, reach) {
    for (let i = 0; i < 20; i += 5) {
        if (planes[i] * x + planes[i + 1] * y + planes[i + 2] * z + planes[i + 3] < -reach * planes[i + 4]) return false;
    }
    return true;
}

// ---------------------------------------------------------------- mesh: a unit cube, then a unit sphere

function mesh() {
    const m = [];
    for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
        const p = [0, 0, 0], n = [0, 0, 0];
        p[axis] = n[axis] = s;
        p[(axis + 1) % 3] = u * s;
        p[(axis + 2) % 3] = v;
        m.push(...p, ...n);
    }
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) for (const [di, dj] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) {
        const a = (Math.PI * (i + di)) / RINGS, b = (2 * Math.PI * (j + dj)) / SIDES;
        const p = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
        m.push(...p, ...p);
    }
    return new Float32Array(m);
}

export function openWebGl(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("This browser has no WebGL 2, which the game needs to draw.");
    return gl;
}

export function createGraphics(gl) {
    const compile = (type, source) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        return s;
    };
    const link = (fragment) => {
        const p = gl.createProgram();
        gl.attachShader(p, compile(gl.VERTEX_SHADER, SHADERS[0]));
        gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fragment));
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`The shaders do not link. ${gl.getProgramInfoLog(p)}`);
        return { p, at: Object.fromEntries(["uView", "uLight", "uShadow", "uSun", "uEye", "uSky"].map((n) => [n, gl.getUniformLocation(p, n)])) };
    };
    const main = link(SHADERS[1]), depth = link(SHADERS[2]);

    const shadow = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadow);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
    for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
    ]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadow, 0);

    const corners = gl.createBuffer(), instances = gl.createBuffer(), vao = gl.createVertexArray();
    const shape = mesh(), sphereCorners = shape.length / 6 - CUBE_CORNERS;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, shape, gl.STATIC_DRAW);
    for (const [slot, at] of [[0, 0], [1, 12]]) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 24, at);
    }
    for (const slot of [2, 3, 4, 5, 6, 7]) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribDivisor(slot, 1);
    }

    let room = 0, list = new Float32Array(0), view = new Float32Array(16);
    const planes = new Float64Array(20);
    const groups = [[], [], [], [], []]; // Hidden boxes, boxes, hidden balls, balls, glass.
    let distance = new Float32Array(0);

    function draw(first, count, from, n) {
        if (n === 0) return;
        const stride = INST * 4, start = from * stride;
        gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, start);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, start + 12);
        gl.vertexAttribPointer(4, 3, gl.FLOAT, false, stride, start + 28);
        gl.vertexAttribPointer(5, 4, gl.FLOAT, false, stride, start + 40);
        gl.vertexAttribPointer(6, 4, gl.FLOAT, false, stride, start + 56);
        gl.vertexAttribPointer(7, 4, gl.FLOAT, false, stride, start + 72);
        gl.drawArraysInstanced(gl.TRIANGLES, first, count, n);
    }

    // Writes one 22-float instance: place, turn, size, base RGBA colour,
    // (-X, -Y, -Z, stress_mid), then (+X, +Y, +Z, damage).
    function put(to, things, from, paint) {
        for (let i = 0; i < 10; i++) list[to + i] = things[from + i];
        const shade = things[from + 10], kind = things[from + 12] | 0;
        if (kind === LOOK.shot) {
            for (let c = 0; c < 3; c++) list[to + 10 + c] = shade * 0.15 + paint[c] * 0.85;
        } else {
            for (let c = 0; c < 3; c++) list[to + 10 + c] = TINTS[kind * 3 + c] * shade;
        }
        list[to + 13] = kind === LOOK.glass ? GLASS_ALPHA : kind === LOOK.cloth ? -1 : 1;
        list[to + 14] = things[from + 13];
        list[to + 15] = things[from + 14];
        list[to + 16] = things[from + 15];
        list[to + 17] = things[from + 19];
        list[to + 18] = things[from + 16];
        list[to + 19] = things[from + 17];
        list[to + 20] = things[from + 18];
        list[to + 21] = things[from + 20];
    }

    return {
        /** Draws one frame. `things` holds 21 floats for each of `count` things. */
        frame(things, count, eye, direction, { width, height, sky, paint }) {
            const aspect = width / height;
            // Keep about the same width in view on a tall phone as on a wide screen, within reason.
            const halfTan = Math.min(Math.max(0.62 / aspect, 0.42), 0.85);
            view = times(perspective(halfTan, aspect, 0.1, 400), look(eye, direction));
            sides(view, planes);

            // What is out of view can still throw a shadow into it, so it is kept, ahead of its own kind in the list.
            for (const group of groups) group.length = 0;
            if (distance.length < count) distance = new Float32Array(count * 2);
            for (let i = 0; i < count; i++) {
                const k = i * THING, x = things[k], y = things[k + 1], z = things[k + 2];
                const reach = Math.sqrt(things[k + 7] ** 2 + things[k + 8] ** 2 + things[k + 9] ** 2);
                const seen = visible(planes, x, y, z, reach);
                if (things[k + 12] === LOOK.glass) {
                    if (!seen) continue;
                    distance[i] = (x - eye[0]) ** 2 + (y - eye[1]) ** 2 + (z - eye[2]) ** 2;
                    groups[4].push(i);
                } else {
                    groups[(things[k + 11] ? 2 : 0) + (seen ? 1 : 0)].push(i);
                }
            }
            groups[4].sort((a, b) => distance[b] - distance[a] || a - b); // Far panes first, so near ones tint them.
            const total = groups.reduce((n, g) => n + g.length, 0);
            if (list.length < total * INST) list = new Float32Array(total * INST * 2);
            let to = 0;
            for (const group of groups) for (const i of group) put(to++ * INST, things, i * THING, paint);
            const [hiddenBoxes, boxes, hiddenBalls, balls, glass] = groups.map((g) => g.length);
            const firstBall = hiddenBoxes + boxes, firstGlass = firstBall + hiddenBalls + balls;

            gl.bindVertexArray(vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, instances);
            room = Math.max(room, total * INST * 4);
            gl.bufferData(gl.ARRAY_BUFFER, room, gl.DYNAMIC_DRAW); // Fresh storage, so the GPU never waits.
            gl.bufferSubData(gl.ARRAY_BUFFER, 0, list, 0, total * INST);

            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D, null);
            gl.bindFramebuffer(gl.FRAMEBUFFER, target);
            gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
            gl.enable(gl.DEPTH_TEST);
            gl.enable(gl.CULL_FACE);
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(2, 4);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            gl.useProgram(depth.p);
            gl.uniformMatrix4fv(depth.at.uView, false, LIGHT);
            draw(0, CUBE_CORNERS, 0, firstBall);
            draw(CUBE_CORNERS, sphereCorners, firstBall, hiddenBalls + balls);

            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.viewport(0, 0, width, height);
            gl.disable(gl.POLYGON_OFFSET_FILL);
            gl.clearColor(sky[0], sky[1], sky[2], 1);
            gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
            gl.useProgram(main.p);
            gl.bindTexture(gl.TEXTURE_2D, shadow);
            gl.uniform1i(main.at.uShadow, 0);
            gl.uniformMatrix4fv(main.at.uView, false, view);
            gl.uniformMatrix4fv(main.at.uLight, false, LIGHT);
            gl.uniform3f(main.at.uEye, eye[0], eye[1], eye[2]);
            gl.uniform3f(main.at.uSun, SUN[0], SUN[1], SUN[2]);
            gl.uniform3f(main.at.uSky, sky[0], sky[1], sky[2]);
            draw(0, CUBE_CORNERS, hiddenBoxes, boxes);
            draw(CUBE_CORNERS, sphereCorners, firstBall + hiddenBalls, balls);

            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
            gl.depthMask(false);
            draw(0, CUBE_CORNERS, firstGlass, glass);
            gl.depthMask(true);
            gl.disable(gl.BLEND);
        },
        /** Where a point in the world was on screen in the last frame, from 0 to 1 across and down. */
        place(x, y, z) {
            const row = (i) => view[i] * x + view[i + 4] * y + view[i + 8] * z + view[i + 12], w = row(3);
            return [(row(0) / w) * 0.5 + 0.5, 0.5 - (row(1) / w) * 0.5];
        },
        dispose() {
            gl.deleteProgram?.(main.p);
            gl.deleteProgram?.(depth.p);
            gl.deleteTexture?.(shadow);
            gl.deleteFramebuffer?.(target);
            gl.deleteBuffer?.(corners);
            gl.deleteBuffer?.(instances);
            gl.deleteVertexArray?.(vao);
        },
    };
}
