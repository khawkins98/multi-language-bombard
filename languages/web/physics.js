// The same physics interface as the Wasm modules. Reports go directly to the
// Float32Array selected by into(), including views into a Wasm game's memory.
import { Vec, Quat } from "./matrix.js";
import { World } from "./world.js";

const MAX_REPORTS = 256;

export function createPhysics() {
    const h = new World();
    let out = new Float32Array(0);
    const knocks = [];
    function put(i, p) { out[i] = p.x; out[i + 1] = p.y; out[i + 2] = p.z; }

    const x = {
        phys_new: () => new World(),
        phys_reset: (w) => w.reset(),
        phys_hold(w, on) { w.held = !!on; },
        phys_box(w, x, y, z, qx, qy, qz, qw, hx, hy, hz, density, friction, strength) {
            const slot = w.add(new Vec(x, y, z), new Quat(qx, qy, qz, qw), new Vec(hx, hy, hz), density, friction, strength);
            if (slot < 0) throw new RangeError("No room for box");
            return slot;
        },
        phys_chunk(w, from, ox, oy, oz, hx, hy, hz, density, strength, spall) {
            return w.chunk(from, new Vec(ox, oy, oz), new Vec(hx, hy, hz), density, strength, spall);
        },
        phys_transfer_joints: (w, parent, a, b, axis, split) => w.transfer(parent, a, b, axis, split),
        phys_ball(w, x, y, z, vx, vy, vz, r, density, bounce) {
            return w.add(new Vec(x, y, z), new Quat(), new Vec(r, r, r), density, 0.6, 0, new Vec(vx, vy, vz), true, bounce);
        },
        phys_remove: (w, slot) => w.remove(slot),
        phys_weld: (w, a, b, x, y, z, force, torque, turn) => w.join(a, b, new Vec(x, y, z), force, torque, turn, 0, -1),
        phys_limb: (w, a, b, x, y, z, force, torque, bend, figure) => w.join(a, b, new Vec(x, y, z), force, torque, 0, bend, figure),
        phys_blast: (w, x, y, z, radius, impulse) => w.blast(new Vec(x, y, z), radius, impulse),
        phys_step: (w) => w.step(),
        phys_awake(w) {
            let count = 0;
            for (const b of w.bodies) if (b.awake) count++;
            return count;
        },
        phys_broken: (w) => w.broken,
        phys_hits(w) {
            let n = 0;
            for (let i = 0; i < w.solver.meetingCount && n < MAX_REPORTS; i++) {
                const m = w.solver.meetings[i];
                if (m.a.ball === m.b.ball) continue;
                const p = 6 * n++;
                put(p, m.place);
                out[p + 3] = m.speed;
                out[p + 4] = (m.a.ball ? m.a : m.b).id - 1;
                out[p + 5] = m.a.id ? 1 : 0;
            }
            return n;
        },
        phys_knocks(w, count) {
            // Stable insertion keeps only the loudest requested knocks.
            const limit = Math.min(count, MAX_REPORTS);
            let n = 0;
            for (let i = 0; i < w.solver.meetingCount; i++) {
                const m = w.solver.meetings[i], a = m.a, b = m.b;
                if (!b.live) continue;
                const mass = !a.id || !a.live ? b.mass : b.mass * a.mass / (b.mass + a.mass);
                m.energy = 0.5 * mass * m.speed * m.speed;
                let k = n;
                while (k && knocks[k - 1].energy < m.energy) {
                    if (k < limit) knocks[k] = knocks[k - 1];
                    k--;
                }
                if (k < limit) knocks[k] = m;
                if (n < limit) n++;
            }
            for (let i = 0; i < n; i++) {
                const p = 6 * i, m = knocks[i];
                put(p, m.place);
                out[p + 3] = m.energy;
                out[p + 4] = m.b.id - 1;
                out[p + 5] = m.a.id - 1;
            }
            return n;
        },
        phys_snapped(w) { put(0, w.snappedAt); return w.snapped; },
        phys_crushed(w) {
            if (w.held) return 0;
            let n = 0;
            for (let i = 1; i < w.bodies.length && n < MAX_REPORTS; i++) {
                const b = w.bodies[i];
                if (!b.live || !b.awake || b.strength <= 0) continue;
                const health = Math.max(1 - b.fatigue, 0.05);
                const crush = b.load / b.strength / health, flex = b.bendStress / health;
                if (crush < 1 && flex < 1 && b.fatigue < 1) continue;
                const p = 3 * n++;
                out[p] = i - 1;
                out[p + 1] = crush >= flex ? b.peakAlong : b.bendAlong;
                out[p + 2] = crush >= flex ? 1 : 0;
            }
            return n;
        },
        phys_poses(w) {
            for (let i = 1; i < w.bodies.length; i++) {
                const b = w.bodies[i], p = 7 * (i - 1);
                put(p, b.at);
                put(p + 3, b.turn);
                out[p + 6] = b.turn.w;
            }
            return w.bodies.length - 1;
        },
        phys_stress(w) {
            for (let i = 1; i < w.bodies.length; i++) {
                const b = w.bodies[i], p = 8 * (i - 1);
                if (!b.live) { out.fill(0, p, p + 8); continue; }
                const health = Math.max(1 - b.fatigue, 0.05);
                for (let k = 0; k < 6; k++) out[p + k] = Math.max(b.strength > 0 ? b.faces[k] / b.strength / health : 0, b.strain[k]);
                out[p + 6] = b.strength > 0 ? b.bendStress / health : 0;
                out[p + 7] = Math.max(b.damage, b.fatigue);
            }
            return w.bodies.length - 1;
        },
        phys_ray: (w, ax, ay, az, bx, by, bz) => w.ray(new Vec(ax, ay, az), new Vec(bx, by, bz), out),
    };
    return { x, h, into: (array) => (out = array), step: () => h.step(), memory: () => h.memory() };
}
