// One game per viewport. Physics owns the bodies. The game keeps the matching
// slots, including dead ones, so reports stay valid when a part splits.
import { WEAPONS } from "./weapons.js";
import { buildLevel, shotsIn } from "./levels.js";
import { PHASE, SOUNDS, THING } from "./load.js";

const shots = [
    { speed: 45, radius: 0.355, density: 7000, bounce: 0, crack: 2, shade: 0.16, count: 1 },
    { speed: 35, radius: 0.72, density: 2600, bounce: 0, crack: 1.2, shade: 0.5, count: 1 },
    { speed: 35, radius: 0.36, density: 1000, bounce: 0, crack: 2.5, shade: 0.3, count: 1 },
    { speed: 40, radius: 0.5, density: 1500, bounce: 0.9, crack: 0, shade: 0.7, count: 1 },
    { speed: 60, radius: 0.09, density: 7000, bounce: 0, crack: 0, shade: 0.16, count: 40 },
];
const materials = {
    timber: { density: 600, friction: 0.5, strength: 200000, shade: 0.62, look: 1 },
    cloth:  { density: 80, friction: 0.5, strength: 5000, shade: 0.9, look: 9 },
    cart:   { density: 333, friction: 0.6, strength: 400000, shade: 0.42, look: 8 },
    brick:  { density: 1800, friction: 0.7, strength: 150000, shade: 0.7, look: 2 },
    glass:  { density: 1000, friction: 0.4, strength: 5000, shade: 0.8, look: 4 },
    dummy:  { density: 900, friction: 0.6, strength: 40000, shade: 0.75, look: 6 },
    stone:  { density: 2400, friction: 0.7, strength: 500000, shade: 0.8, look: 3 },
};
const BOMB = 2, BOUNCY = 3;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const mass = ([x, y, z], density) => 8 * x * y * z * density;
const advance = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];

export function createGame(physics, graphics, play, fields) {
    const { x: p, h, into } = physics;
    const parts = [], dummies = [], fuses = [];
    const reports = new Float32Array(256 * 6), ring = new Float32Array(3);
    let poses = new Float32Array(), stress = new Float32Array(), things = new Float32Array();
    let phase = PHASE.finished, left, free, shotsLeft, bombs, reload, cracked, initial, score;
    let eye, yaw, pitch, kick, stepOffset, flying, verticalSpeed, picked = 0;

    function start(level, freePlay = false) {
        p.phys_reset(h);
        p.phys_hold(h, 1);
        parts.length = dummies.length = fuses.length = 0;
        phase = PHASE.settling;
        left = 150;
        free = freePlay;
        shotsLeft = shotsIn[level] ?? shotsIn[3];
        bombs = 1;
        reload = cracked = initial = score = kick = stepOffset = yaw = 0;
        eye = [0, 2.5, 30];
        pitch = 0.06;
        flying = false;
        verticalSpeed = 0;
        buildLevel(level, add, p.phys_weld.bind(null, h), p.phys_limb.bind(null, h), dummies);
        readPoses();
        moveRing();
    }

    function add(at, half, material, turn = [0, 0, 0, 1]) {
        const m = materials[material];
        const slot = p.phys_box(h, ...at, ...turn, ...half, m.density, m.friction, m.strength);
        if (slot !== parts.length) throw new Error("Physics refused a level part");
        const shade = m.shade + (slot * 37 % 11) * 0.012;
        parts.push({ half, material, shade, look: m.look, mass: material === "dummy" ? 0 : mass(half, m.density), live: true, gen: 0 });
        return slot;
    }

    function readPoses() {
        if (poses.length < parts.length * 7) poses = new Float32Array(parts.length * 14);
        into(poses);
        p.phys_poses(h);
    }
    const position = (i) => poses.subarray(7 * i, 7 * i + 3);
    const sound = (name, energy, at) => play(SOUNDS.indexOf(name), energy, at[0], at[1], at[2]);

    // Aim along the predicted path, allowing for gravity.
    const direction = () => [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    function base() {
        const tilt = Math.min(pitch + 0.08, 0);
        const ahead = 2.4 * Math.cos(tilt) + 1.4 * Math.sin(tilt);
        const rise = 2.4 * Math.sin(tilt) - 1.4 * Math.cos(tilt);
        return [eye[0] + ahead * Math.sin(yaw), eye[1] + rise, eye[2] - ahead * Math.cos(yaw)];
    }
    function muzzle() {
        const tip = advance(base(), direction(), 2.2);
        if (tip[1] >= 0.8) return tip;
        const scale = (eye[1] - 0.8) / (eye[1] - tip[1]);
        return eye.map((v, i) => v + (tip[i] - v) * scale);
    }
    function flight(start, d, t) {
        const at = advance(start, d, shots[picked].speed * t);
        at[1] -= 5 * t * t;
        return at;
    }
    function moveRing() {
        const start = muzzle(), d = direction();
        let from = start;
        into(ring);
        for (let i = 1; i <= 60; i++) {
            const to = flight(start, d, i * 0.05);
            if (p.phys_ray(h, from[0], from[1], from[2], to[0], to[1], to[2])) return;
            from = to;
        }
        ring.set(from);
    }
    function turn(dx, dy) {
        yaw = (yaw + dx) % (2 * Math.PI);
        if (yaw > Math.PI) yaw -= 2 * Math.PI;
        if (yaw < -Math.PI) yaw += 2 * Math.PI;
        pitch = clamp(pitch + dy, -1.42, 1.52);
        moveRing();
    }
    // Clip a vertical line against the three pairs of faces of a rotated box.
    // The projected foot radius also covers gaps between neighbouring planks.
    function clearance(x, z, rise) {
        let floor = 2.5, ceiling = 60;
        let lo, hi;
        function clip(a, b, c, dx, dz, half) {
            const offset = a * dx + c * dz;
            const extent = half + 0.28 * Math.sqrt(a * a + c * c);
            if (Math.abs(b) < 0.0001) return Math.abs(offset) <= extent;
            const centre = -offset / b, reach = extent / Math.abs(b);
            lo = Math.max(lo, centre - reach);
            hi = Math.min(hi, centre + reach);
            return lo <= hi;
        }
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (!part.live || !part.mass || part.material === "cloth") continue;
            const j = i * 7, h = part.half, dx = x - poses[j], dz = z - poses[j+2];
            const span = h[0] + h[1] + h[2] + 0.5;
            if (Math.abs(dx) > span || Math.abs(dz) > span) continue;
            const u = poses[j+3], v = poses[j+4], w = poses[j+5], t = poses[j+6];
            lo = -span;
            hi = span;
            if (!clip(1-2*(v*v+w*w), 2*(u*v+t*w), 2*(u*w-t*v), dx, dz, h[0])
                || !clip(2*(u*v-t*w), 1-2*(u*u+w*w), 2*(v*w+t*u), dx, dz, h[1])
                || !clip(2*(u*w+t*v), 2*(v*w-t*u), 1-2*(u*u+v*v), dx, dz, h[2])) continue;
            const top = poses[j+1] + hi + 2.5, bottom = poses[j+1] + lo - 0.15;
            // Debris can land inside the player. Leave a vertical escape route.
            if (x === eye[0] && z === eye[2] && bottom < eye[1] - 0.02 && top > eye[1] + rise) continue;
            if (top <= eye[1] + rise) floor = Math.max(floor, top);
            else ceiling = Math.min(ceiling, bottom);
        }
        return { floor, ceiling };
    }
    function grounded() {
        return !flying && !verticalSpeed && (eye[1] === 2.5 || clearance(eye[0], eye[2], 0.02).floor >= eye[1] - 0.02);
    }
    function vertical(target) {
        const { floor, ceiling } = clearance(eye[0], eye[2], 0.02);
        eye[1] = clamp(target, floor, Math.max(floor, ceiling));
        if (eye[1] !== target) verticalSpeed = 0;
    }
    function walk(x, z, stairs) {
        if (x === eye[0] && z === eye[2]) return;
        const { floor, ceiling } = clearance(x, z, stairs ? 0.43 : 0.02);
        const y = stairs && floor >= eye[1] - 0.43 ? floor : Math.max(floor, eye[1]);
        if (y > ceiling + 0.0001) return;
        stepOffset = clamp(stepOffset + (eye[1] - y), -0.5, Math.min(0.5, ceiling - y));
        eye = [x, y, z];
    }
    function jump(toggle = false) {
        if (toggle) {
            flying = !flying;
            verticalSpeed = 0;
        } else if (grounded()) {
            verticalSpeed = 7;
        }
    }
    function move(f, r, up = 0) {
        if (!f && !r && !(flying && up)) return;
        if (flying && up) vertical(eye[1] + clamp(up, -1, 1) * 0.2);
        const step = 0.2 / Math.max(1, Math.hypot(f, r));
        const s = Math.sin(yaw), c = Math.cos(yaw);
        const stairs = grounded();
        walk(clamp(eye[0] + (s * f + c * r) * step, -60, 60), eye[2], stairs);
        walk(eye[0], clamp(eye[2] + (s * r - c * f) * step, -60, 60), stairs);
        moveRing();
    }
    function aimAt(x, y, z) {
        yaw = Math.atan2(x - eye[0], eye[2] - z);
        if (Math.abs(pitch) > 0.75) pitch = 0.06;
        for (let i = 0; i < 4; i++) {
            const from = muzzle(), flat = Math.hypot(x - from[0], z - from[2]);
            const time = flat / (shots[picked].speed * Math.cos(pitch));
            pitch = Math.atan2(y - from[1] + 5 * time * time, flat);
        }
        moveRing();
    }
    function pick(i) {
        picked = shots[i] ? i : 0;
        moveRing();
    }
    function fire() {
        if (phase !== PHASE.playing || reload || !shotsLeft || (picked === BOMB && !bombs)) return false;
        const s = shots[picked], d = direction(), from = muzzle();
        const right = [Math.cos(yaw), 0, Math.sin(yaw)];
        const up = [-right[2] * d[1], Math.cos(pitch), right[0] * d[1]];
        for (let i = 0; i < s.count; i++) {
            // Sunflower disc, four layers deep.
            const angle = i * 2.3999631, radius = s.count === 1 ? 0 : Math.sqrt((i + 0.5) / s.count);
            const side = right.map((v, k) => radius * (v * Math.cos(angle) + up[k] * Math.sin(angle)));
            const at = advance(advance(from, side, 0.55), d, (i % 4) * 0.25);
            const speed = d.map((v, k) => v * s.speed + side[k] * 4);
            if (p.phys_ball(h, ...at, ...speed, s.radius, s.density, s.bounce) < 0) {
                if (!i) return false;
                break;
            }
            parts.push({ half: [s.radius, s.radius, s.radius], material: "shot", shade: s.shade, look: 7,
                mass: 0, live: true, gen: 0, shot: picked, spent: false });
        }
        reload = 60;
        kick = 1;
        sound("fire", 1e6, from);
        if (!free) {
            shotsLeft--;
            if (picked === BOMB) bombs--;
        }
        readPoses();
        return true;
    }

    function remove(slot) {
        p.phys_remove(h, slot);
        parts[slot].live = false;
    }
    function chunk(slot, at, half, spall, keep = false) {
        const part = parts[slot], m = materials[part.material];
        const child = p.phys_chunk(h, slot, ...at, ...half, m.density, keep ? m.strength : 0, spall);
        if (child >= 0) parts.push({
            half, material: keep ? part.material : "rubble", shade: part.shade, look: part.look,
            mass: mass(half, m.density), live: true, gen: keep ? part.gen + 1 : 2,
        });
        return child;
    }

    // Leave room between the pieces to avoid starting them under compression.
    function split(slot, nx, ny, nz, spall = 0) {
        const [x, y, z] = parts[slot].half;
        const small = [x / nx * 0.96, y / ny * 0.96, z / nz * 0.96];
        for (let i = 0; i < nx; i++)
            for (let j = 0; j < ny; j++)
                for (let k = 0; k < nz; k++)
                    chunk(slot, [(2*i+1-nx)*x/nx, (2*j+1-ny)*y/ny, (2*k+1-nz)*z/nz], small, spall);
        remove(slot);
    }
    function splitAt(slot, axis, t) {
        const part = parts[slot], length = part.half[axis];
        const resplit = !part.gen && parts.length < 10000;
        const children = [-1, 1].map((sign) => {
            const at = [0, 0, 0], half = part.half.map(v => v * 0.96);
            at[axis] = (t + sign) * length / 2;
            half[axis] *= (1 - sign * t) / 2;
            return chunk(slot, at, half, 0, resplit && Math.max(...half) >= 0.35);
        });
        p.phys_transfer_joints(h, slot, ...children, axis, t * length);
        remove(slot);
    }
    function crack(at, radius) {
        const before = cracked, n = parts.length;
        for (let i = 0; i < n; i++) {
            const part = parts[i];
            if (!part.live || (part.material !== "stone" && part.material !== "brick")) continue;
            const x = poses[i*7] - at[0], y = poses[i*7+1] - at[1], z = poses[i*7+2] - at[2];
            if (x*x + y*y + z*z > radius*radius) continue;
            if (part.material === "brick") {
                const wide = part.half[0] > part.half[2];
                split(i, wide ? 2 : 1, 1, wide ? 1 : 2);
            } else {
                for (let j = 0; j < 4; j++)
                    chunk(i, [j % 2 ? 0.11 : -0.11, j < 2 ? -0.11 : 0.11, 0], [0.1, 0.1, 0.1], 0);
                remove(i);
            }
            cracked++;
        }
        if (cracked > before) sound("crack", 20000 * (cracked - before), at);
    }

    function hits() {
        into(reports);
        const n = p.phys_hits(h);
        for (let i = 0; i < n * 6; i += 6) {
            const slot = reports[i + 4], shot = parts[slot];
            if (shot.material !== "shot" || shot.spent) continue;
            if (shot.shot === BOMB) {
                shot.spent = true;
                fuses.push({ slot, left: 90 });
            } else if (shot.shot < BOMB && reports[i + 5] && reports[i + 3] >= 10) {
                shot.spent = true;
                crack(reports.subarray(i, i + 3), shots[shot.shot].crack);
            }
        }
    }
    function crushed() {
        into(reports);
        const n = p.phys_crushed(h);
        let glass = 0, beam = 0, stone = 0, lastGlass, lastBeam, lastStone;
        for (let i = 0; i < 3 * n; i += 3) {
            const slot = reports[i], part = parts[slot];
            if (!part.live) continue;
            const [x, y, z] = part.half, axis = x >= y && x >= z ? 0 : y >= z ? 1 : 2;
            if (part.material === "glass") {
                split(slot, x > z ? 2 : 1, 3, x > z ? 1 : 2);
                glass++;
                lastGlass = slot;
            } else if (part.material === "brick" || part.material === "stone") {
                if (reports[i + 2] > 0.5 && parts.length < 10000) {
                    const thin = x <= y && x <= z ? 0 : y <= z ? 1 : 2;
                    split(slot, thin === 0 ? 1 : 2, thin === 1 ? 1 : 2, thin === 2 ? 1 : 2, 1.8);
                } else if (part.half[axis] >= 0.2) splitAt(slot, axis, reports[i + 1]);
                else continue;
                cracked++;
                stone++;
                lastStone = slot;
            } else if (part.material === "timber" && part.half[axis] >= 0.35) {
                splitAt(slot, axis, reports[i + 1]);
                beam++;
                lastBeam = slot;
            }
        }
        if (glass) sound("glass", 3000 * glass, position(lastGlass));
        if (beam) sound("snap", 5000 * beam, position(lastBeam));
        if (stone) sound("crack", 12000 * stone, position(lastStone));
    }
    function burnFuses() {
        for (let i = 0; i < fuses.length; i++) {
            const fuse = fuses[i];
            if (--fuse.left) continue;
            const at = position(fuse.slot);
            crack(at, shots[BOMB].crack);
            p.phys_blast(h, ...at, 4, 4000);
            sound("blast", 5e6, at);
            remove(fuse.slot);
            fuses.splice(i--, 1);
        }
    }

    function knocks() {
        into(reports);
        const count = p.phys_knocks(h, 4);
        for (let i = 0; i < count * 6; i += 6) {
            const energy = reports[i + 3];
            if (energy < 20) continue;
            const a = parts[reports[i + 4]], b = parts[reports[i + 5]] ?? a;
            const name = a.shot === BOUNCY || b.shot === BOUNCY ? "bounce"
                : a.look === 4 || b.look === 4 ? "glass"
                : a.look === 2 || a.look === 3 || b.look === 2 || b.look === 3 ? "stone"
                : ["timber", "cart"].includes(a.material) || ["timber", "cart"].includes(b.material) ? "timber"
                : "ground";
            sound(name, energy, reports.subarray(i, i + 3));
        }
        const snapped = p.phys_snapped(h);
        if (snapped) sound("snap", 5000 * snapped, reports);
    }

    function rules() {
        readPoses();
        knocks();
        hits();
        crushed();
        burnFuses();
        readPoses();
        if (!flying && (verticalSpeed || eye[1] > 2.5)) {
            verticalSpeed -= 0.3;
            vertical(eye[1] + verticalSpeed / 60);
        }
        stepOffset *= 0.7;
        kick *= 0.88;
        if (reload) reload--;
        let total = 0;
        for (let i = 0; i < parts.length; i++)
            if (parts[i].live) total += parts[i].mass * Math.max(0, poses[i * 7 + 1]);
        if (initial > 0) score = clamp(1 - total / initial, 0, 1);
        if (phase === PHASE.settling) {
            if (--left === 0 || !p.phys_awake(h)) {
                p.phys_hold(h, 0);
                initial = total;
                for (const dummy of dummies) dummy.height = poses[dummy.head * 7 + 1];
                phase = PHASE.playing;
            }
        } else if (phase === PHASE.playing || phase === PHASE.ending) {
            for (const dummy of dummies)
                if (poses[dummy.head * 7 + 1] < dummy.height - 0.6) dummy.down = true;
            if (phase === PHASE.playing && !shotsLeft) {
                phase = PHASE.ending;
                left = 400;
            } else if (phase === PHASE.ending && (--left === 0 || !p.phys_awake(h))) phase = PHASE.finished;
        }
        moveRing();
    }

    function weapon(model) {
        const d = direction(), mount = base();
        mount[1] += stepOffset;
        const at = advance(mount, d, -kick / 2);
        const cy = Math.cos(-yaw / 2), sy = Math.sin(-yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
        const q = [cy * sp, sy * cp, -sy * sp, cy * cp];
        const right = [Math.cos(yaw), 0, Math.sin(yaw)];
        const up = [-right[2] * d[1], Math.cos(pitch), right[0] * d[1]];
        things.set([0, -1, 0, 0, 0, 0, 1, 150, 1, 150, 0.66, 0, 0]);
        things.set(model, THING);
        for (let i = 0; i < model.length; i += THING) {
            const t = THING + i;
            for (let k = 0; k < 3; k++) {
                things[t+k] = at[k] + right[k] * model[i] + up[k] * model[i+1] + d[k] * model[i+2];
            }
            const s = model[i+5], c = model[i+6];
            things[t+3] = q[0]*c + q[1]*s;
            things[t+4] = q[1]*c - q[0]*s;
            things[t+5] = q[3]*s + q[2]*c;
            things[t+6] = q[3]*c - q[2]*s;
        }
        const axle = advance(at, d, 0.5);
        axle[1] = mount[1] - 0.5;
        let count = 1 + model.length / THING;
        for (const side of [0.55, -0.55]) {
            things.set([...advance(axle, right, side), 0, sy, 0, cy, 0.08, 0.6, 0.6, 0.4, 1, 7,
                -1, -1, -1, -1, -1, -1, 0, 0], count++ * THING);
        }
        return count;
    }

    function draw(options) {
        const loaded = !reload && shotsLeft && (picked !== BOMB || bombs);
        const model = loaded ? WEAPONS[picked].loaded : WEAPONS[picked].empty;
        if (stress.length < parts.length * 8) stress = new Float32Array(parts.length * 16);
        const needed = (parts.length + 3) * THING + model.length;
        if (things.length < needed) {
            things = new Float32Array(2 * needed);
            things.fill(-1, 13, 19);
        }
        into(stress);
        p.phys_stress(h);
        let count = weapon(model);
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (!part.live) continue;
            const t = count++ * THING;
            for (let j = 0; j < 7; j++) things[t + j] = poses[i * 7 + j];
            things[t + 7] = part.half[0];
            things[t + 8] = part.half[1];
            things[t + 9] = part.half[2];
            things[t + 10] = part.shade;
            things[t + 11] = part.material === "shot" ? 1 : 0;
            things[t + 12] = part.look;
            for (let j = 0; j < 6; j++) things[t + 13 + j] = options.stress ? stress[i * 8 + j] : -1;
            things[t + 19] = options.stress ? stress[i * 8 + 6] : 0;
            things[t + 20] = stress[i * 8 + 7];
        }
        const camera = Float32Array.of(eye[0] - Math.sin(yaw) * kick * 0.12, eye[1] + stepOffset + kick * 0.04, eye[2] + Math.cos(yaw) * kick * 0.12);
        const look = pitch - 0.1, c = Math.cos(look);
        const view = Float32Array.of(Math.sin(yaw) * c, Math.sin(look), -Math.cos(yaw) * c);
        graphics.frame(things.subarray(0, count * THING), count, camera, view, options);
    }

    function read(name) {
        switch (name) {
            case "phase": return phase;
            case "score": return score;
            case "stars": return score >= 0.85 ? 3 : score >= 0.7 ? 2 : score >= 0.5 ? 1 : 0;
            case "shots": return shotsLeft;
            case "bombs": return bombs;
            case "reload": return reload;
            case "parts": return parts.reduce((n, a) => n + a.live, 0);
            case "moving": return p.phys_awake(h);
            case "broken": return p.phys_broken(h);
            case "cracked": return cracked;
            case "ringX": return ring[0];
            case "ringY": return ring[1];
            case "ringZ": return ring[2];
            case "dummies": return dummies.length;
            case "down": return dummies.reduce((n, a) => n + a.down, 0);
            case "eyeX": return eye[0];
            case "eyeY": return eye[1];
            case "eyeZ": return eye[2];
            case "yaw": return yaw;
            case "pitch": return pitch;
            case "flying": return Number(flying);
            default: return 0;
        }
    }
    return {
        start, step: physics.step, rules, draw, turn, jump, move, aimAt, pick, fire, read,
        drawWith: (other) => (graphics = other),
        state: () => Object.fromEntries(fields.map(name => [name, read(name)])),
        memory: () => poses.byteLength + stress.byteLength + things.byteLength + reports.byteLength + ring.byteLength,
    };
}
