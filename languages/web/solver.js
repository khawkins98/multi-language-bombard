// Six substeps of damped springs. Each awake pair keeps its impulses until the
// next step. Sleeping pairs retain the last answer until their island wakes.
import { Vec, Quat, Sym, dot, dist2, length, clamp, STEP, SUB } from "./matrix.js";

const { max, min, abs, sqrt } = Math;
const X = new Vec(1, 0, 0), Y = new Vec(0, 1, 0);

export function softness(hz, damping) {
    const omega = 6.2831853 * hz, a = 2 * damping + SUB * omega, b = SUB * omega * a;
    return { bias: omega / a, mass: b / (1 + b), impulse: 1 / (1 + b) };
}
const CONTACT = softness(60, 5), LIMP = softness(1, 2), RIGID = { bias: 0, mass: 1, impulse: 0 };

// Only the active contacts need Jacobians. Pack their rows in solve order,
// followed by the two friction rows of each contact. Keep the point and its
// last impulse on the contact itself so sleeping pairs can skip many steps.
// A contact starts with two body offsets, the start of friction, three
// directions and the torsional friction data. Rows follow in the same buffer.
const A = 0, B = 1, END = 2, NORMAL = 3, SIDE = 6, ACROSS = 9;
const TWIST_A = 12, TWIST_B = 15, TWIST = 18, TWIST_MASS = 19, LEVER = 20, FRICTION = 21, HEADER = 22;
const AX = 0, AY = 1, AZ = 2, BX = 3, BY = 4, BZ = 5; // lever arms crossed with the direction
const TX = 6, TY = 7, TZ = 8, UX = 9, UY = 10, UZ = 11; // angular response per unit impulse
const MASS = 12, IMPULSE = 13, GAP = 14, TOTAL = 15, STRIDE = 16;

function prepareRow(data, i, a, b, d, p, q, impulse) {
    const ax = data[i + AX] = p.y * d.z - p.z * d.y;
    const ay = data[i + AY] = p.z * d.x - p.x * d.z;
    const az = data[i + AZ] = p.x * d.y - p.y * d.x;
    const bx = data[i + BX] = q.y * d.z - q.z * d.y;
    const by = data[i + BY] = q.z * d.x - q.x * d.z;
    const bz = data[i + BZ] = q.x * d.y - q.y * d.x;
    const m = a.inertia, n = b.inertia;
    const tx = data[i + TX] = m.xx * ax + m.xy * ay + m.xz * az;
    const ty = data[i + TY] = m.xy * ax + m.yy * ay + m.yz * az;
    const tz = data[i + TZ] = m.xz * ax + m.yz * ay + m.zz * az;
    const ux = data[i + UX] = n.xx * bx + n.xy * by + n.xz * bz;
    const uy = data[i + UY] = n.xy * bx + n.yy * by + n.yz * bz;
    const uz = data[i + UZ] = n.xz * bx + n.yz * by + n.zz * bz;
    const ma = ax * tx + ay * ty + az * tz;
    const mb = bx * ux + by * uy + bz * uz;
    data[i + MASS] = 1 / (a.perMass + b.perMass + ma + mb);
    data[i + IMPULSE] = impulse;
}

// All six substeps use one compact record per body. Velocity, angular
// velocity, displacement and rotation each occupy three consecutive slots.
const W = 3, MOVE = 6, SPIN = 9, INV = 12, INERTIA = 13, BODY = 19;
function store(m, i, v) {
    m[i] = v.x; m[i + 1] = v.y; m[i + 2] = v.z;
}
function read(m, i, v) {
    return v.set(m[i], m[i + 1], m[i + 2]);
}
function storeMotion(m, b) {
    const i = b.id * BODY, t = i + INERTIA, h = b.inertia;
    store(m, i, b.v);
    store(m, i + W, b.w);
    if (b.awake) m.fill(0, i + MOVE, i + INV);
    else {
        store(m, i + MOVE, b.move);
        store(m, i + SPIN, b.spin);
    }
    m[i + INV] = b.perMass;
    m[t] = h.xx; m[t + 1] = h.yy; m[t + 2] = h.zz;
    m[t + 3] = h.xy; m[t + 4] = h.xz; m[t + 5] = h.yz;
}
function add(m, i, v, scale) {
    m[i] += v.x * scale; m[i + 1] += v.y * scale; m[i + 2] += v.z * scale;
}
function difference(m, a, b, v) {
    return v.set(m[b] - m[a], m[b + 1] - m[a + 1], m[b + 2] - m[a + 2]);
}
function relative(m, a, b, data, d) {
    return data[d] * (m[b] - m[a]) + data[d + 1] * (m[b + 1] - m[a + 1]) + data[d + 2] * (m[b + 2] - m[a + 2]);
}
function apply(m, at, data, d, scale) {
    m[at] += data[d] * scale;
    m[at + 1] += data[d + 1] * scale;
    m[at + 2] += data[d + 2] * scale;
}
function speed(data, i, d, m, a, b) {
    return relative(m, a, b, data, d)
        + (m[b + W] * data[i + BX] + m[b + W + 1] * data[i + BY] + m[b + W + 2] * data[i + BZ])
        - (m[a + W] * data[i + AX] + m[a + W + 1] * data[i + AY] + m[a + W + 2] * data[i + AZ]);
}
function push(data, i, d, m, a, b, impulse) {
    if (impulse === 0) return;
    apply(m, a, data, d, -impulse * m[a + INV]);
    apply(m, b, data, d, impulse * m[b + INV]);
    m[a + W] -= data[i + TX] * impulse;
    m[a + W + 1] -= data[i + TY] * impulse;
    m[a + W + 2] -= data[i + TZ] * impulse;
    m[b + W] += data[i + UX] * impulse;
    m[b + W + 1] += data[i + UY] * impulse;
    m[b + W + 2] += data[i + UZ] * impulse;
}

class Contact {
    constructor() {
        this.a = this.b = this.next = null;
        this.normal = new Vec();
        this.axis = this.count = 0;
        this.start = this.end = 0;
        this.points = Array.from({ length: 4 }, () => ({ place: new Vec(), impulse: 0, speed: 0 }));
        this.slide = this.slip = this.twist = this.bounce = 0;
    }
}

class JointRow {
    constructor() {
        this.j = null;
        this.fromA = new Vec();
        this.fromB = new Vec();
        this.tilt = new Vec();
        this.gap = new Vec();
        this.pushMass = new Sym();
        this.twistMass = new Sym();
        this.axis = new Vec();
        this.room = this.stopMass = 0;
        this.hold = this.spring = RIGID;
        this.springy = false;
        this.pushTotal = new Vec();
        this.twistTotal = new Vec();
    }
    prepare(j, off, tmp) {
        this.j = j;
        const { a, b } = j;
        this.fromA.world(a.axes, j.atA);
        this.fromB.world(b.axes, j.atB);
        off.mul(a.turn, j.rest).reverse(off).mul(b.turn, off);
        const side = off.w < 0 ? -2 : 2;
        this.tilt.set(off.x * side, off.y * side, off.z * side);
        this.gap.copy(b.at).add(this.fromB).add(tmp.copy(a.at).add(this.fromA), -1);
        const m = this.pushMass;
        m.xx = m.yy = m.zz = a.perMass + b.perMass;
        m.xy = m.xz = m.yz = 0;
        m.addArm(a.inertia, this.fromA);
        m.addArm(b.inertia, this.fromB);
        m.invert();
        this.twistMass.sum(a.inertia, b.inertia);
        this.hold = j.hold;
        this.spring = j.limp ? LIMP : j.pin || j.hold;
        this.springy = j.limp || j.turn > 0;
        this.pushTotal.zero();
        this.twistTotal.zero();
        if (j.limp) {
            const size = length(this.tilt);
            if (size > 0) this.axis.scale(this.tilt, 1 / size);
            else this.axis.copy(X);
            this.room = j.bend - size;
            this.stopMass = 1 / dot(this.axis, tmp.mul(this.twistMass, this.axis));
        }
        this.twistMass.invert();
    }
}

// Linear velocity at a point offset by r, or the corresponding displacement.
function pointVelocity(m, b, r, out) {
    const x = m[b + W], y = m[b + W + 1], z = m[b + W + 2];
    return out.set(y * r.z - z * r.y + m[b], z * r.x - x * r.z + m[b + 1], x * r.y - y * r.x + m[b + 2]);
}

// Torque from an impulse, multiplied by inverse inertia, added to angular speed.
function turn(m, b, p, scale) {
    const i = b + INERTIA;
    m[b + W] += scale * (m[i] * p.x + m[i + 3] * p.y + m[i + 4] * p.z);
    m[b + W + 1] += scale * (m[i + 3] * p.x + m[i + 1] * p.y + m[i + 5] * p.z);
    m[b + W + 2] += scale * (m[i + 4] * p.x + m[i + 5] * p.y + m[i + 2] * p.z);
}

// Read a packed contact, update the two bodies in place and return the
// next contact's offset. The slide and slip rows always follow the normals.
function solveContact(at, data, m, biased) {
    const a = data[at + A] | 0, b = data[at + B] | 0, normal = at + NORMAL, end = data[at + END] | 0;
    const move = relative(m, a + MOVE, b + MOVE, data, normal);
    let pressed = 0;
    for (let i = at + HEADER; i < end; i += STRIDE) {
        const gap = data[i + GAP] + move
            + (m[b + SPIN] * data[i + BX] + m[b + SPIN + 1] * data[i + BY] + m[b + SPIN + 2] * data[i + BZ])
            - (m[a + SPIN] * data[i + AX] + m[a + SPIN + 1] * data[i + AY] + m[a + SPIN + 2] * data[i + AZ]);
        let bias = 0, mass = 1, give = 0;
        if (gap > 0) bias = gap * 360;
        else if (biased) {
            mass = CONTACT.mass;
            bias = max(mass * min(gap + 0.001, 0) * CONTACT.bias, -4.5);
            give = CONTACT.impulse;
        }
        const before = data[i + IMPULSE];
        const impulse = max(before - data[i + MASS] * (mass * speed(data, i, normal, m, a, b) + bias) - give * before, 0);
        data[i + IMPULSE] = impulse;
        push(data, i, normal, m, a, b, impulse - before);
        pressed += impulse;
        if (!biased) data[i + TOTAL] += impulse;
    }

    const grip = data[at + FRICTION] * pressed, before = data[at + TWIST], limit = grip * data[at + LEVER];
    const spin = relative(m, a + W, b + W, data, normal);
    const twist = clamp(before - data[at + TWIST_MASS] * spin, -limit, limit);
    data[at + TWIST] = twist;
    apply(m, a + W, data, at + TWIST_A, before - twist);
    apply(m, b + W, data, at + TWIST_B, twist - before);

    const r = end, s = r + STRIDE;
    const x = data[r + IMPULSE] - data[r + MASS] * speed(data, r, at + SIDE, m, a, b);
    const y = data[s + IMPULSE] - data[s + MASS] * speed(data, s, at + ACROSS, m, a, b);
    const sq = x * x + y * y, scale = sq > grip * grip ? grip / sqrt(sq) : 1;
    push(data, r, at + SIDE, m, a, b, x * scale - data[r + IMPULSE]);
    push(data, s, at + ACROSS, m, a, b, y * scale - data[s + IMPULSE]);
    data[r + IMPULSE] = x * scale;
    data[s + IMPULSE] = y * scale;
    return s + STRIDE;
}

function bounce(c, data, m) {
    const a = c.a.id * BODY, b = c.b.id * BODY, normal = c.start - HEADER + NORMAL;
    for (let k = 0, i = c.start; k < c.count; k++, i += STRIDE) {
        const incoming = c.points[k].speed;
        if (incoming > -1 || data[i + TOTAL] === 0) continue;
        const before = data[i + IMPULSE];
        const impulse = max(before - data[i + MASS] * (speed(data, i, normal, m, a, b) + c.bounce * incoming), 0);
        data[i + IMPULSE] = impulse;
        push(data, i, normal, m, a, b, impulse - before);
        data[i + TOTAL] += impulse - before;
    }
}

export class Solver {
    constructor() {
        this.contacts = [];
        this.contactData = new Float64Array(0);
        this.motion = new Float64Array(0);
        this.rows = [];
        this.meetings = [];
        this.limp = [];
        this.count = this.rowCount = this.meetingCount = 0;
        this.free = null;
        this.off = new Quat();
        this.p = new Vec();
        this.q = new Vec();
        this.tmp = new Vec();
        this.extra = new Vec();
    }

    memory() {
        return this.contactData.byteLength + this.motion.byteLength;
    }

    previous(a, b) {
        for (let c = b.firstTouch; c; c = c.next) if (c.a === a) return c;
        return null;
    }

    touch(a, b, old, found) {
        const c = this.free || new Contact();
        this.free = c.next;
        const at = this.count ? this.contacts[this.count - 1].end + 2 * STRIDE : 0;
        c.start = at + HEADER;
        c.end = c.start + found.count * STRIDE;
        const needed = c.end + 2 * STRIDE;
        if (this.contactData.length < needed) {
            const larger = new Float64Array(max(needed, 1024, 2 * this.contactData.length));
            larger.set(this.contactData);
            this.contactData = larger;
        }
        const data = this.contactData;
        this.contacts[this.count++] = c;
        c.a = a; c.b = b;
        c.count = found.count;
        c.axis = found.axis;
        const n = c.normal.copy(found.normal);
        data[at + A] = a.id * BODY;
        data[at + B] = b.id * BODY;
        data[at + END] = c.end;
        data[at + FRICTION] = sqrt(a.friction * b.friction);
        store(data, at + NORMAL, n);
        c.bounce = max(a.bounce, b.bounce);
        const share = 1 / c.count, midA = this.p.zero(), midB = this.q.zero();
        for (let i = 0; i < c.count; i++) {
            const r = c.points[i], point = found.points[i];
            r.place.local(b.axes, point.fromB);
            let impulse = 0, best = 0.0025;
            if (old) for (let k = 0; k < old.count; k++) {
                const before = old.points[k], distance = dist2(before.place, r.place);
                if (distance < best) { best = distance; impulse = before.impulse; }
            }
            const row = c.start + i * STRIDE;
            prepareRow(data, row, a, b, n, point.fromA, point.fromB, impulse);
            data[row + GAP] = point.gap;
            data[row + TOTAL] = 0;
            r.speed = n.x * (b.v.x - a.v.x) + n.y * (b.v.y - a.v.y) + n.z * (b.v.z - a.v.z)
                + (b.w.x * data[row + BX] + b.w.y * data[row + BY] + b.w.z * data[row + BZ])
                - (a.w.x * data[row + AX] + a.w.y * data[row + AY] + a.w.z * data[row + AZ]);
            midA.add(point.fromA, share);
            midB.add(point.fromB, share);
        }
        // One friction constraint at the middle of all points in the patch.
        const side = this.tmp.cross(n, n.y * n.y > 0.5 ? X : Y);
        side.scale(side, 1 / length(side));
        const across = this.extra.cross(side, n);
        store(data, at + SIDE, side);
        store(data, at + ACROSS, across);
        prepareRow(data, c.end, a, b, side, midA, midB, old ? old.slide : 0);
        prepareRow(data, c.end + STRIDE, a, b, across, midA, midB, old ? old.slip : 0);
        let lever = 0;
        for (let i = 0; i < c.count; i++) lever += sqrt(dist2(found.points[i].fromA, midA)) * share;
        const twistA = this.tmp.mul(a.inertia, n), twistB = this.extra.mul(b.inertia, n);
        store(data, at + TWIST_A, twistA);
        store(data, at + TWIST_B, twistB);
        data[at + LEVER] = lever;
        data[at + TWIST_MASS] = 1 / (dot(n, twistA) + dot(n, twistB));
        data[at + TWIST] = old ? old.twist : 0;
    }

    warmStart(m) {
        const { tmp, p } = this;
        for (let i = 0; i < this.rowCount; i++) {
            const r = this.rows[i], j = r.j, a = j.a.id * BODY, b = j.b.id * BODY;
            const twist = j.limp ? tmp.copy(j.twist).add(r.axis, -j.stop) : j.twist;
            add(m, a, j.push, -m[a + INV]);
            turn(m, a, p.cross(r.fromA, j.push).add(twist), -1);
            add(m, b, j.push, m[b + INV]);
            turn(m, b, p.cross(r.fromB, j.push).add(twist), 1);
        }
        const data = this.contactData;
        for (let i = 0, at = 0; i < this.count; i++) {
            const a = data[at + A] | 0, b = data[at + B] | 0, end = data[at + END] | 0;
            for (let j = at + HEADER; j < end; j += STRIDE) push(data, j, at + NORMAL, m, a, b, data[j + IMPULSE]);
            push(data, end, at + SIDE, m, a, b, data[end + IMPULSE]);
            push(data, end + STRIDE, at + ACROSS, m, a, b, data[end + STRIDE + IMPULSE]);
            apply(m, a + W, data, at + TWIST_A, -data[at + TWIST]);
            apply(m, b + W, data, at + TWIST_B, data[at + TWIST]);
            at = end + 2 * STRIDE;
        }
    }

    constraints(m, biased) {
        const { p, q, tmp, extra } = this;
        for (let i = 0; i < this.rowCount; i++) {
            const r = this.rows[i], j = r.j, a = j.a.id * BODY, b = j.b.id * BODY;
            const turned = difference(m, a + SPIN, b + SPIN, extra);
            const spring = r.springy || biased ? r.spring : RIGID;
            difference(m, a + W, b + W, q).add(tmp.copy(r.tilt).add(turned), spring.bias);
            p.mul(r.twistMass, q).scale(p, -spring.mass).add(j.twist, -spring.impulse);
            j.twist.add(p);
            turn(m, a, p, -1);
            turn(m, b, p, 1);
            if (j.limp) {
                const room = r.room - dot(r.axis, turned), closing = dot(r.axis, difference(m, a + W, b + W, q));
                const s = room > 0 || !biased ? RIGID : r.hold;
                const bias = room > 0 ? room * 360 : s.mass * room * s.bias;
                const delta = max(j.stop + r.stopMass * (s.mass * closing - bias) - s.impulse * j.stop, 0) - j.stop;
                j.stop += delta;
                turn(m, a, r.axis, delta);
                turn(m, b, r.axis, -delta);
            }
            const s = biased ? r.hold : RIGID;
            pointVelocity(m, b, r.fromB, q).add(pointVelocity(m, a, r.fromA, tmp), -1);
            if (biased) {
                pointVelocity(m, b + MOVE, r.fromB, extra).add(r.gap).add(pointVelocity(m, a + MOVE, r.fromA, tmp), -1);
                q.add(extra, s.bias);
            }
            p.mul(r.pushMass, q).scale(p, -s.mass).add(j.push, -s.impulse);
            j.push.add(p);
            add(m, a, p, -m[a + INV]);
            turn(m, a, tmp.cross(r.fromA, p), -1);
            add(m, b, p, m[b + INV]);
            turn(m, b, tmp.cross(r.fromB, p), 1);
            if (!biased) {
                r.pushTotal.add(j.push);
                r.twistTotal.add(j.twist);
            }
        }
        for (let i = 0, at = 0; i < this.count; i++) at = solveContact(at, this.contactData, m, biased);
    }

    solve(world) {
        const { awake, joints } = world;
        // The ground owns record zero, with zero inverse mass and inertia.
        const needed = world.bodies.length * BODY;
        if (this.motion.length < needed) this.motion = new Float64Array(needed * 2);
        const m = this.motion;
        this.rowCount = 0;
        for (const j of joints) {
            if (!j.b.awake) continue;
            // A joint added after settling can refer to a sleeping first
            // endpoint. It receives impulses but does not integrate this step.
            if (j.a.id && !j.a.awake) storeMotion(m, j.a);
            const row = this.rows[this.rowCount++] ??= new JointRow();
            row.prepare(j, this.off, this.tmp);
        }
        for (const b of awake) {
            storeMotion(m, b);
            // The new contacts have copied all the warm-start data they need.
            while (b.firstTouch) {
                const c = b.firstTouch;
                b.firstTouch = c.next;
                c.next = this.free;
                this.free = c;
            }
        }
        const drag = 1 / (1 + 0.05 * SUB), angular = 1 / (1 + SUB);
        for (let k = 0; k < 6; k++) {
            for (const b of awake) {
                const i = b.id * BODY;
                m[i] *= drag; m[i + 1] *= drag; m[i + 2] *= drag;
                m[i + 1] -= 10 * SUB;
                const x = m[i + W] *= angular, y = m[i + W + 1] *= angular, z = m[i + W + 2] *= angular;
                const spin = x * x + y * y + z * z;
                if (spin > 47 * 47) {
                    const scale = 47 / sqrt(spin);
                    m[i + W] *= scale; m[i + W + 1] *= scale; m[i + W + 2] *= scale;
                }
            }
            this.warmStart(m);
            this.constraints(m, true);
            for (const b of awake) {
                const i = b.id * BODY;
                for (let j = i; j < i + MOVE; j++) m[j + MOVE] += m[j] * SUB;
            }
            this.constraints(m, false);
        }
        for (let i = 0; i < this.count; i++) if (this.contacts[i].bounce) bounce(this.contacts[i], this.contactData, m);
        for (const b of awake) {
            const i = b.id * BODY;
            read(m, i, b.v);
            read(m, i + W, b.w);
            read(m, i + MOVE, b.move);
            read(m, i + SPIN, b.spin);
        }
        this.finish(awake);
        this.checkJoints(world);
    }

    finish(awake) {
        for (const b of awake) {
            b.load = b.peakForce = b.peakAlong = b.bendStress = b.bendAlong = b.damage = 0;
            b.faces.fill(0);
            b.strain.fill(0);
            if (b.beam) b.beam.fill(0);
        }
        const { p, q, tmp, extra } = this;
        for (let i = 0; i < this.count; i++) {
            const c = this.contacts[i], a = c.a, b = c.b;
            c.next = b.firstTouch;
            b.firstTouch = c;
            const data = this.contactData;
            c.twist = data[c.start - HEADER + TWIST];
            c.slide = data[c.end + IMPULSE];
            c.slip = data[c.end + STRIDE + IMPULSE];
            const share = 1 / c.count;
            let pressed = 0, fastest = 0, hardest = 0;
            p.zero();
            for (let k = 0; k < c.count; k++) {
                const r = c.points[k], j = c.start + k * STRIDE;
                r.impulse = data[j + IMPULSE];
                const total = data[j + TOTAL];
                pressed += total;
                p.add(r.place, share);
                if (total > 0 && r.speed < fastest) { fastest = r.speed; hardest = k; }
            }
            if (fastest < -1) {
                const m = this.meetings[this.meetingCount++] ??= { place: new Vec(), speed: 0, energy: 0, a: null, b: null };
                m.place.world(b.axes, c.points[hardest].place).add(b.at);
                m.a = a; m.b = b; m.speed = -fastest;
            }
            const force = pressed * 60;
            if (a.id) {
                q.world(b.axes, p).add(b.at).add(a.at, -1).local(a.axes, q);
                depositContact(a, c.normal, 1, force, q, tmp);
                if (a.beam) beamLoad(a, c.normal, null, q, -force);
                if (a.ball) roll(a, pressed);
            }
            depositContact(b, c.normal, -1, force, p, tmp);
            if (b.beam) beamLoad(b, c.normal, null, p, force);
            if (b.ball) roll(b, pressed);
        }
        for (const b of awake) {
            b.at.add(b.move);
            b.turn.rotate(b.spin);
            const moved = length(b.move) + arc(b, b.spin, extra);
            const speed = length(b.v) + arc(b, b.w, extra);
            b.still = max(speed, 30 * moved) > 0.06 ? 0 : b.still + STEP;
            b.refresh();
        }
    }

    checkJoints(world) {
        const { p, q, tmp, extra, limp } = this;
        limp.length = 0;
        let lost = false;
        for (let i = 0; i < this.rowCount; i++) {
            const r = this.rows[i], j = r.j, a = j.a, b = j.b;
            if (a.id && !a.awake) {
                read(this.motion, a.id * BODY, a.v);
                read(this.motion, a.id * BODY + W, a.w);
            }
            if (a.beam) beamLoad(a, r.pushTotal, r.twistTotal, j.atA, -60);
            if (b.beam) beamLoad(b, r.pushTotal, r.twistTotal, j.atB, 60);
            const f = p.scale(j.push, 360), tau = q.scale(j.twist, 360);
            const n = tmp.scale(b.axes[j.normalAxis], j.sign);
            const fn = dot(f, n), compression = max(fn, 0), tension = max(-fn, 0), shear = length(f.add(n, -fn));
            const health = j.limp ? 1 : max(1 - j.damage, 0.05), cap = j.force * (j.limp ? 8 : 1) * health;
            const local = extra.local(b.axes, tau);
            const x = local.get((j.normalAxis + 1) % 3) / j.arm2;
            const y = local.get((j.normalAxis + 2) % 3) / j.arm1;
            const pry = j.limp ? 0 : max(sqrt(x * x + y * y) - compression, 0);
            const bending = j.limp ? 0 : length(tau) / (j.torque * health + compression * min(j.arm1, j.arm2));
            let part = max((tension + pry) / cap, shear / (cap * 0.7 + 0.65 * compression), compression / (cap * 2.5), bending);
            if (world.held) part = min(part, 1);
            else {
                if (part < 1 && j.figure < 0 && part > 0.7) {
                    j.damage = min(j.damage + (part - 0.7) * 0.8, 1);
                    j.hold = softness((j.force < 10000 ? 35 : 75) * (1 - 0.25 * j.damage), 4);
                }
                if (part >= 1 || j.damage >= 1) {
                    if (j.figure >= 0 && !j.limp) limp.push(j.figure);
                    else {
                        world.snappedAt.world(b.axes, j.atB).add(b.at);
                        world.snapped++;
                        world.broken++;
                        j.force = 0;
                        lost = true;
                        continue;
                    }
                }
            }
            if (a.id) depositStrain(a, j.atA, part, j.damage);
            depositStrain(b, j.atB, part, j.damage);
        }
        for (const b of world.awake) {
            if (!b.live || b.ball || b.strength <= 0) continue;
            if (b.beam) bending(b);
            if (!world.held) {
                const peak = max(b.load / b.strength, b.bendStress) / max(1 - b.fatigue, 0.05);
                if (peak > 0.7 && peak < 1) b.fatigue = min(b.fatigue + (peak - 0.7) * 0.6, 1);
            }
        }
        if (lost) {
            let n = 0;
            for (const j of world.joints) if (j.force !== 0) world.joints[n++] = j;
            world.joints.length = n;
            world.linksFresh = false;
        }
        if (limp.length) for (const j of world.joints) if (j.figure >= 0 && limp.includes(j.figure)) j.limp = true;
    }
}

function roll(b, pressed) {
    const spin = length(b.w), slower = 0.05 * b.half.x * pressed * b.localInertia.x;
    b.w.scale(b.w, spin > slower ? (spin - slower) / spin : 0);
}

function arc(b, spin, tmp) {
    const w = tmp.local(b.axes, spin), h = b.half;
    const x = abs(w.y) * h.z + abs(w.z) * h.y, y = abs(w.z) * h.x + abs(w.x) * h.z, z = abs(w.x) * h.y + abs(w.y) * h.x;
    return sqrt(x * x + y * y + z * z);
}

function depositContact(b, normal, sign, force, at, tmp) {
    b.load += force * 0.5;
    const out = tmp.local(b.axes, normal);
    b.faces[out.x * sign < 0 ? 0 : 3] += force * abs(out.x);
    b.faces[out.y * sign < 0 ? 1 : 4] += force * abs(out.y);
    b.faces[out.z * sign < 0 ? 2 : 5] += force * abs(out.z);
    if (force > b.peakForce) {
        b.peakForce = force;
        b.peakAlong = clamp(at.get(b.long) / max(b.extents[b.long], 1e-4), -0.6, 0.6);
    }
}

function depositStrain(b, at, part, damage) {
    for (let k = 0; k < 3; k++) {
        const u = clamp(at.get(k) / max(b.extents[k], 1e-4), -1, 1);
        const face = u < 0 ? k : k + 3;
        b.strain[face] = max(b.strain[face], part * abs(u));
    }
    b.damage = max(b.damage, damage);
}

// Two transverse forces and their bending moments in eight bins along the beam.
function beamLoad(b, force, torque, at, scale) {
    const l = b.long, a = b.axes[(l + 1) % 3], c = b.axes[(l + 2) % 3];
    const x = at.get(l), u = x / b.extents[l];
    const i = u >= 0.6 ? 7 : u >= 0.4 ? 6 : u >= 0.2 ? 5 : u >= 0 ? 4 : u >= -0.2 ? 3 : u >= -0.4 ? 2 : u >= -0.6 ? 1 : 0;
    const f1 = dot(a, force) * scale, f2 = dot(c, force) * scale;
    b.beam[i] += f1;
    b.beam[i + 8] += f2;
    b.beam[i + 16] += x * f1 + (torque ? dot(c, torque) * scale : 0);
    b.beam[i + 24] += x * f2 - (torque ? dot(a, torque) * scale : 0);
}

function bending(b) {
    const l = b.long, h = b.extents[l], load = b.beam;
    const inv1 = 1 / (0.65 * b.strength * max(b.extents[(l + 1) % 3], 0.08));
    const inv2 = 1 / (0.65 * b.strength * max(b.extents[(l + 2) % 3], 0.08));
    const cap = 0.75 * b.strength, invV2 = 1 / (cap * cap);
    let sum1 = 0, sum2 = 0, t1 = 0, t2 = 0;
    for (let i = 0; i < 8; i++) {
        sum1 += load[i]; sum2 += load[i + 8]; t1 += load[i + 16]; t2 += load[i + 24];
    }
    let f1 = 0, f2 = 0, m1 = 0, m2 = 0, best = 0;
    for (let i = 0; i < 7; i++) {
        f1 += load[i]; f2 += load[i + 8]; m1 += load[i + 16]; m2 += load[i + 24];
        const s = (i - 3) / 5, half = 0.5 * (1 + s), qf = h * half * half, qt = half * half * (2 - s);
        const v1 = f1 - half * sum1, v2 = f2 - half * sum2;
        const x = (m1 - s * h * f1 + qf * sum1 - qt * t1) * inv1;
        const y = (m2 - s * h * f2 + qf * sum2 - qt * t2) * inv2;
        const ratio = max(x * x + y * y, (v1 * v1 + v2 * v2) * invV2);
        if (ratio > best) { best = ratio; b.bendAlong = s; }
    }
    b.bendStress = sqrt(best);
}
