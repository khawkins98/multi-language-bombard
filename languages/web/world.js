// Body zero is the ground. Other body ids are one greater than the game's slot.
import { Vec, Quat, Sym, dot, length, MARGIN, STEP } from "./matrix.js";
import { Manifold, meet } from "./shapes.js";
import { Solver, softness } from "./solver.js";

const { abs, max, min, floor, sqrt } = Math;

function extent(axis, h) {
    return abs(axis.x) * h.x + abs(axis.y) * h.y + abs(axis.z) * h.z;
}

class Body {
    constructor(id, at, turn, half, friction, strength, ball, bounce, v) {
        this.id = id;
        this.at = at;
        this.turn = turn;
        this.half = half;
        this.extents = [half.x, half.y, half.z];
        this.friction = friction;
        this.strength = strength;
        this.ball = ball;
        this.bounce = bounce;
        this.mass = this.perMass = 0;
        this.localInertia = new Vec();
        this.inertia = new Sym();
        this.axes = [new Vec(), new Vec(), new Vec()];
        this.v = v;
        this.w = new Vec();
        this.move = new Vec();
        this.spin = new Vec();
        this.low = new Vec();
        this.high = new Vec();
        this.live = true;
        this.awake = id !== 0;
        this.still = this.island = 0;
        this.load = this.fatigue = this.damage = 0;
        this.peakForce = this.peakAlong = this.bendStress = this.bendAlong = 0;
        this.faces = [0, 0, 0, 0, 0, 0];
        this.strain = [0, 0, 0, 0, 0, 0];
        const k = half.x >= half.y && half.x >= half.z ? 0 : half.y >= half.z ? 1 : 2;
        this.long = k;
        const h = this.extents[k], width = max(this.extents[(k + 1) % 3], this.extents[(k + 2) % 3]);
        this.beam = !ball && strength > 0 && h >= 0.35 && h >= 2.2 * width ? Array(32).fill(0) : null;
        this.firstTouch = null;
    }

    refresh() {
        this.turn.axes(this.axes);
        this.inertia.turned(this.axes, this.localInertia);
        const h = this.half, p = this.at;
        if (this.ball) {
            const x = this.v.x * STEP, y = this.v.y * STEP, z = this.v.z * STEP;
            this.low.set(p.x - h.x - MARGIN + min(x, 0), p.y - h.y - MARGIN + min(y, 0), p.z - h.z - MARGIN + min(z, 0));
            this.high.set(p.x + h.x + MARGIN + max(x, 0), p.y + h.y + MARGIN + max(y, 0), p.z + h.z + MARGIN + max(z, 0));
        } else {
            const a = this.axes[0], b = this.axes[1], c = this.axes[2];
            const x = abs(a.x) * h.x + abs(b.x) * h.y + abs(c.x) * h.z;
            const y = abs(a.y) * h.x + abs(b.y) * h.y + abs(c.y) * h.z;
            const z = abs(a.z) * h.x + abs(b.z) * h.y + abs(c.z) * h.z;
            this.low.set(p.x - x - MARGIN, p.y - y - MARGIN, p.z - z - MARGIN);
            this.high.set(p.x + x + MARGIN, p.y + y + MARGIN, p.z + z + MARGIN);
        }
    }
}

function computeArms(j) {
    const { a, b, normalAxis } = j;
    const i = (normalAxis + 1) % 3, k = (normalAxis + 2) % 3;
    let x = b.extents[i], y = b.extents[k];
    if (a.id) {
        const d = new Vec();
        x = min(x, extent(d.local(a.axes, b.axes[i]), a.half));
        y = min(y, extent(d.local(a.axes, b.axes[k]), a.half));
    }
    j.arm1 = max(x, 0.1);
    j.arm2 = max(y, 0.1);
}

function near(a, b) {
    return a.low.x <= b.high.x && b.low.x <= a.high.x && a.low.y <= b.high.y &&
        b.low.y <= a.high.y && a.low.z <= b.high.z && b.low.z <= a.high.z;
}

// Counts to end offsets, then fill backwards to obtain start offsets.
function offsets(counts, parts) {
    let n = 0;
    for (let i = 0; i < counts.length; i++) counts[i] = n += counts[i];
    return parts.length >= n ? parts : new Int32Array(n * 2);
}

function cell(x) { return floor(x * 0.8); }

// Repeating grid, 32 by 16 by 32.
function gridPass(b, cells, parts) {
    const x0 = cell(b.low.x), x1 = cell(b.high.x), y0 = cell(b.low.y), y1 = cell(b.high.y);
    const z0 = cell(b.low.z), z1 = cell(b.high.z);
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
        const base = (y & 15) * 1024 + (z & 31) * 32;
        for (let x = x0; x <= x1; x++) {
            const c = base + (x & 31);
            if (parts) parts[--cells[c]] = b.id;
            else cells[c]++;
        }
    }
}

function root(parent, i) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
}

function unite(parent, a, b) {
    if (!a) return;
    a = root(parent, a);
    b = root(parent, b);
    parent[max(a, b)] = min(a, b);
}

export class World {
    constructor() {
        this.cells = new Int32Array(32 * 16 * 32 + 1);
        this.cellParts = new Int32Array(0);
        this.partners = new Int32Array(0);
        this.links = new Int32Array(0);
        this.rank = new Int32Array(0);
        this.seen = new Int32Array(0);
        this.parent = new Int32Array(0);
        this.found = new Manifold();
        this.snappedAt = new Vec();
        this.reset();
    }

    reset() {
        const ground = new Body(0, new Vec(), new Quat(), new Vec(), 0.6, 0, false, 0, new Vec());
        ground.refresh();
        this.bodies = [ground];
        this.joints = [];
        this.awake = [];
        this.held = this.gridFresh = this.linksFresh = false;
        this.broken = this.snapped = 0;
        this.snappedAt.zero();
        this.solver = new Solver();
    }

    memory() {
        return this.cells.byteLength + this.cellParts.byteLength + this.links.byteLength + this.partners.byteLength +
            this.rank.byteLength + this.seen.byteLength + this.parent.byteLength + this.solver.memory();
    }

    add(at, turn, h, density, friction, strength, v = new Vec(), ball = false, bounce = 0) {
        if (this.bodies.length > 12000) return -1;
        const b = new Body(this.bodies.length, at, turn, h, friction, strength, ball, bounce, v);
        const x = h.x * h.x, y = h.y * h.y, z = h.z * h.z;
        if (ball) {
            b.mass = 4.1887903 * h.x * x * density;
            const k = 2.5 / (b.mass * x);
            b.localInertia.set(k, k, k);
        } else {
            b.mass = 8 * h.x * h.y * h.z * density;
            const k = b.mass / 3, ix = k * (y + z), iy = k * (x + z), iz = k * (x + y);
            const limit = 0.5 * max(ix, iy, iz);
            b.localInertia.set(1 / max(ix, limit), 1 / max(iy, limit), 1 / max(iz, limit));
        }
        b.perMass = 1 / b.mass;
        b.refresh();
        this.bodies.push(b);
        this.gridFresh = this.linksFresh = false;
        return b.id - 1;
    }

    chunk(from, offset, half, density, strength, spall) {
        const b = this.bodies[from + 1];
        if (from < 0 || !b?.live) return -1;
        offset.world(b.axes, offset);
        const v = new Vec().cross(b.w, offset).add(b.v), size = length(offset);
        if (spall > 0 && size > 1e-4) v.add(offset, spall / size);
        const q = b.turn;
        const slot = this.add(offset.add(b.at), new Quat(q.x, q.y, q.z, q.w), half, density, 0.6, strength, v);
        if (slot >= 0) this.bodies[slot + 1].w.copy(b.w);
        return slot;
    }

    join(i, k, at, force, torque, turn, bend, figure) {
        const a = this.bodies[i + 1], b = this.bodies[k + 1];
        if (this.joints.length >= 24000 || !a?.live || !b?.live) throw new RangeError("Cannot create joint");
        const d = new Vec();
        const atA = new Vec().local(a.axes, d.sub(at, a.at)), atB = new Vec().local(b.axes, d.sub(at, b.at));
        const x = abs(atB.x) / max(b.half.x, 1e-4), y = abs(atB.y) / max(b.half.y, 1e-4), z = abs(atB.z) / max(b.half.z, 1e-4);
        const normalAxis = y >= x && y >= z ? 1 : x >= z ? 0 : 2;
        const rest = new Quat().reverse(a.turn);
        rest.mul(rest, b.turn);
        const j = {
            a, b, atA, atB, normalAxis, sign: atB.get(normalAxis) < 0 ? 1 : -1,
            rest, force, torque, turn, bend: 2 * Math.sin(bend * 0.5), figure, arm1: 0, arm2: 0,
            hold: softness(force < 10000 ? 35 : 75, 4), pin: turn > 0 ? softness(turn, 2) : null,
            limp: false, damage: 0, push: new Vec(), twist: new Vec(), stop: 0,
        };
        computeArms(j);
        this.joints.push(j);
        this.linksFresh = false;
    }

    transfer(parent, child0, child1, axis, split) {
        const p = this.bodies[parent + 1];
        if (parent < 0 || !p?.live) return;
        const d = new Vec();
        for (const j of this.joints) {
            if (j.force < 10000 || (j.a !== p && j.b !== p)) continue;
            const at = j.a === p ? j.atA : j.atB;
            const slot = at.get(axis) < split ? child0 : child1, child = this.bodies[slot + 1];
            if (slot < 0 || !child?.live) continue;
            d.world(p.axes, at).add(p.at).add(child.at, -1);
            at.local(child.axes, d);
            if (j.a === p) j.a = child;
            else j.b = child;
            computeArms(j);
            if (j.a.id) this.wake(j.a);
            this.wake(j.b);
        }
        this.linksFresh = false;
    }

    remove(slot) {
        const b = this.bodies[slot + 1];
        if (slot < 0 || !b?.live) return;
        this.wake(b);
        b.live = b.awake = false;
        let n = 0;
        for (const j of this.joints) if (j.a !== b && j.b !== b) this.joints[n++] = j;
        this.joints.length = n;
        this.linksFresh = this.gridFresh = false;
    }

    blast(at, radius, impulse) {
        const to = new Vec();
        for (let i = 1; i < this.bodies.length; i++) {
            const b = this.bodies[i], h = b.half;
            if (!b.live) continue;
            to.sub(at, b.at).local(b.axes, to);
            const x = max(abs(to.x) - h.x, 0), y = max(abs(to.y) - h.y, 0), z = max(abs(to.z) - h.z, 0);
            const fade = 1 - (sqrt(x * x + y * y + z * z) - radius) / (0.5 * radius);
            if (fade <= 0) continue;
            const l = length(to);
            if (l > 0) to.scale(to, -1 / l);
            else to.set(0, 1, 0);
            const area = 4 * (abs(to.x) * h.y * h.z + abs(to.y) * h.x * h.z + abs(to.z) * h.x * h.y);
            this.wake(b);
            b.v.add(to.world(b.axes, to), min(min(fade, 1) * impulse * area * b.perMass, 18));
        }
    }

    grid() {
        if (this.gridFresh) return;
        const { cells, bodies } = this;
        cells.fill(0);
        for (let i = 1; i < bodies.length; i++) if (bodies[i].live) gridPass(bodies[i], cells, null);
        this.cellParts = offsets(cells, this.cellParts);
        for (let i = bodies.length - 1; i > 0; i--) if (bodies[i].live) gridPass(bodies[i], cells, this.cellParts);
        this.gridFresh = true;
    }

    ray(from, to, target) {
        const d = new Vec().sub(to, from), tmp = new Vec();
        let t = 2;
        if (from.y >= 0 && to.y < 0) {
            const at = -from.y / d.y;
            if (abs(from.x + d.x * at) <= 150 && abs(from.z + d.z * at) <= 150) t = at;
        }
        if (length(d) > 10) {
            for (let i = 1; i < this.bodies.length; i++) if (this.bodies[i].live) t = min(t, meet(this.bodies[i], from, d, tmp));
        } else {
            this.grid();
            const x1 = cell(max(from.x, to.x)), y1 = cell(max(from.y, to.y)), z1 = cell(max(from.z, to.z));
            for (let y = cell(min(from.y, to.y)); y <= y1; y++) for (let z = cell(min(from.z, to.z)); z <= z1; z++) {
                for (let x = cell(min(from.x, to.x)); x <= x1; x++) {
                    const c = (y & 15) * 1024 + (z & 31) * 32 + (x & 31);
                    for (let i = this.cells[c]; i < this.cells[c + 1]; i++) t = min(t, meet(this.bodies[this.cellParts[i]], from, d, tmp));
                }
            }
        }
        if (t > 1) return 0;
        target[0] = from.x + d.x * t; target[1] = from.y + d.y * t; target[2] = from.z + d.z * t;
        return 1;
    }

    link() {
        if (this.linksFresh) return;
        if (this.links.length <= this.bodies.length) {
            const n = this.bodies.length * 2;
            this.links = new Int32Array(n);
            this.rank = new Int32Array(n);
            this.seen = new Int32Array(n);
            this.parent = new Int32Array(n);
        }
        const { links, joints } = this;
        links.fill(0);
        for (const j of joints) { links[j.a.id]++; links[j.b.id]++; }
        this.partners = offsets(links, this.partners);
        for (const j of joints) {
            this.partners[--links[j.a.id]] = j.b.id;
            this.partners[--links[j.b.id]] = j.a.id;
        }
        this.linksFresh = true;
    }

    neighbours(k) {
        const { bodies, found, cells, cellParts, seen, rank, solver } = this;
        const b = this.awake[k], i = b.id;
        seen[i] = k;
        for (let j = this.links[i]; j < this.links[i + 1]; j++) seen[this.partners[j]] = k;
        if (seen[0] !== k && found.ground(b)) solver.touch(bodies[0], b, solver.previous(bodies[0], b), found);
        const x0 = cell(b.low.x), x1 = cell(b.high.x), y0 = cell(b.low.y), y1 = cell(b.high.y);
        const z0 = cell(b.low.z), z1 = cell(b.high.z);
        for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
            const base = (y & 15) * 1024 + (z & 31) * 32;
            for (let x = x0; x <= x1; x++) {
                const c = base + (x & 31);
                for (let l = cells[c]; l < cells[c + 1]; l++) {
                    const j = cellParts[l];
                    if (seen[j] === k) continue;
                    seen[j] = k;
                    if (rank[j] < k || !near(b, bodies[j])) continue;
                    const p = bodies[min(i, j)], q = bodies[max(i, j)], old = solver.previous(p, q);
                    if (!found.collide(p, q, old ? old.axis : -1)) continue;
                    this.wake(bodies[j]);
                    solver.touch(p, q, old, found);
                }
            }
        }
    }

    wake(b) {
        if (b.awake || !b.live) return;
        for (let i = 1; i < this.bodies.length; i++) {
            const p = this.bodies[i];
            if (!p.live || p.awake || p.island !== b.island) continue;
            p.awake = true;
            p.still = 0;
            this.rank[i] = this.awake.length;
            this.awake.push(p);
        }
    }

    sleep() {
        const { awake, bodies, parent, solver } = this;
        let any = false;
        for (const b of awake) if (b.still >= 0.5) { any = true; break; }
        if (!any) return;
        for (const b of awake) parent[b.id] = b.id;
        for (let i = 0; i < solver.count; i++) {
            const c = solver.contacts[i];
            unite(parent, c.a.id, c.b.id);
        }
        for (const j of this.joints) if (j.b.awake) unite(parent, j.a.id, j.b.id);
        for (const b of awake) {
            const r = bodies[root(parent, b.id)];
            r.still = min(r.still, b.still);
        }
        for (const b of awake) {
            const r = root(parent, b.id);
            if (bodies[r].still < 0.5) continue;
            b.awake = false;
            b.island = r;
            b.v.zero();
            b.w.zero();
        }
    }

    step() {
        const { awake, bodies, solver } = this;
        solver.count = solver.meetingCount = this.snapped = 0;
        awake.length = 0;
        for (let i = 1; i < bodies.length; i++) if (bodies[i].awake) awake.push(bodies[i]);
        if (!awake.length) return;
        this.grid();
        this.link();
        this.rank.fill(2147483647);
        this.seen.fill(-1);
        for (let k = 0; k < awake.length; k++) this.rank[awake[k].id] = k;
        // A collision can wake another island and extend the list.
        for (let k = 0; k < awake.length; k++) this.neighbours(k);
        solver.solve(this);
        this.gridFresh = false;
        this.sleep();
        for (const b of awake) if (b.at.y < -20) this.remove(b.id - 1);
    }
}
