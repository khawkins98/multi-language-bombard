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

// Keep the two lever arms and their angular responses in the row itself.
// This is the hottest loop on rubble, with up to six rows per contact.
class Row {
    constructor() {
        this.ax = this.ay = this.az = this.bx = this.by = this.bz = 0;
        this.tx = this.ty = this.tz = this.ux = this.uy = this.uz = 0;
        this.mass = this.impulse = this.gap = this.speed = this.total = 0;
        this.place = new Vec();
    }
    prepare(a, b, d, p, q, impulse) {
        this.ax = p.y * d.z - p.z * d.y;
        this.ay = p.z * d.x - p.x * d.z;
        this.az = p.x * d.y - p.y * d.x;
        this.bx = q.y * d.z - q.z * d.y;
        this.by = q.z * d.x - q.x * d.z;
        this.bz = q.x * d.y - q.y * d.x;
        const m = a.inertia, n = b.inertia;
        this.tx = m.xx * this.ax + m.xy * this.ay + m.xz * this.az;
        this.ty = m.xy * this.ax + m.yy * this.ay + m.yz * this.az;
        this.tz = m.xz * this.ax + m.yz * this.ay + m.zz * this.az;
        this.ux = n.xx * this.bx + n.xy * this.by + n.xz * this.bz;
        this.uy = n.xy * this.bx + n.yy * this.by + n.yz * this.bz;
        this.uz = n.xz * this.bx + n.yz * this.by + n.zz * this.bz;
        const ma = this.ax * this.tx + this.ay * this.ty + this.az * this.tz;
        const mb = this.bx * this.ux + this.by * this.uy + this.bz * this.uz;
        this.mass = 1 / (a.perMass + b.perMass + ma + mb);
        this.impulse = impulse;
    }
}

function speed(r, d, a, b) {
    return d.x * (b.v.x - a.v.x) + d.y * (b.v.y - a.v.y) + d.z * (b.v.z - a.v.z)
        + (b.w.x * r.bx + b.w.y * r.by + b.w.z * r.bz) - (a.w.x * r.ax + a.w.y * r.ay + a.w.z * r.az);
}

function push(r, d, a, b, impulse) {
    const ia = impulse * a.perMass, ib = impulse * b.perMass;
    a.v.x -= d.x * ia; a.v.y -= d.y * ia; a.v.z -= d.z * ia;
    a.w.x -= r.tx * impulse; a.w.y -= r.ty * impulse; a.w.z -= r.tz * impulse;
    b.v.x += d.x * ib; b.v.y += d.y * ib; b.v.z += d.z * ib;
    b.w.x += r.ux * impulse; b.w.y += r.uy * impulse; b.w.z += r.uz * impulse;
}

class Contact {
    constructor() {
        this.a = this.b = this.next = null;
        this.normal = new Vec();
        this.axis = this.count = 0;
        this.rows = [new Row(), new Row(), new Row(), new Row()];
        this.side = new Vec();
        this.across = new Vec();
        this.slide = new Row();
        this.slip = new Row();
        this.twistA = new Vec();
        this.twistB = new Vec();
        this.twist = this.twistMass = this.lever = this.friction = this.bounce = 0;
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

// Torque from an impulse, multiplied by inverse inertia, added to angular speed.
function turn(b, p, scale) {
    const m = b.inertia, w = b.w;
    w.x += scale * (m.xx * p.x + m.xy * p.y + m.xz * p.z);
    w.y += scale * (m.xy * p.x + m.yy * p.y + m.yz * p.z);
    w.z += scale * (m.xz * p.x + m.yz * p.y + m.zz * p.z);
}

function solveContact(c, biased) {
    const { a, b, normal, rows } = c;
    const move = normal.x * (b.move.x - a.move.x) + normal.y * (b.move.y - a.move.y) + normal.z * (b.move.z - a.move.z);
    let pressed = 0;
    for (let i = 0; i < c.count; i++) {
        const r = rows[i];
        const gap = r.gap + move + (b.spin.x * r.bx + b.spin.y * r.by + b.spin.z * r.bz)
            - (a.spin.x * r.ax + a.spin.y * r.ay + a.spin.z * r.az);
        let bias = 0, mass = 1, give = 0;
        if (gap > 0) bias = gap * 360;
        else if (biased) {
            mass = CONTACT.mass;
            bias = max(mass * min(gap + 0.001, 0) * CONTACT.bias, -4.5);
            give = CONTACT.impulse;
        }
        const before = r.impulse;
        r.impulse = max(before - r.mass * (mass * speed(r, normal, a, b) + bias) - give * before, 0);
        push(r, normal, a, b, r.impulse - before);
        pressed += r.impulse;
        if (!biased) r.total += r.impulse;
    }

    const grip = c.friction * pressed, before = c.twist, limit = grip * c.lever;
    const spin = normal.x * (b.w.x - a.w.x) + normal.y * (b.w.y - a.w.y) + normal.z * (b.w.z - a.w.z);
    c.twist = clamp(before - c.twistMass * spin, -limit, limit);
    a.w.add(c.twistA, before - c.twist);
    b.w.add(c.twistB, c.twist - before);

    const r = c.slide, s = c.slip;
    const x = r.impulse - r.mass * speed(r, c.side, a, b);
    const y = s.impulse - s.mass * speed(s, c.across, a, b);
    const sq = x * x + y * y, scale = sq > grip * grip ? grip / sqrt(sq) : 1;
    push(r, c.side, a, b, x * scale - r.impulse);
    push(s, c.across, a, b, y * scale - s.impulse);
    r.impulse = x * scale;
    s.impulse = y * scale;
}

function bounce(c) {
    const { a, b, normal } = c;
    for (let i = 0; i < c.count; i++) {
        const r = c.rows[i];
        if (r.speed > -1 || r.total === 0) continue;
        const before = r.impulse;
        r.impulse = max(before - r.mass * (speed(r, normal, a, b) + c.bounce * r.speed), 0);
        push(r, normal, a, b, r.impulse - before);
        r.total += r.impulse - before;
    }
}

export class Solver {
    constructor() {
        this.contacts = [];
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

    previous(a, b) {
        for (let c = b.firstTouch; c; c = c.next) if (c.a === a) return c;
        return null;
    }

    touch(a, b, old, found) {
        const c = this.free || new Contact();
        this.free = c.next;
        this.contacts[this.count++] = c;
        c.a = a; c.b = b;
        c.count = found.count;
        c.axis = found.axis;
        const n = c.normal.copy(found.normal);
        c.friction = sqrt(a.friction * b.friction);
        c.bounce = max(a.bounce, b.bounce);
        const share = 1 / c.count, midA = this.p.zero(), midB = this.q.zero();
        for (let i = 0; i < c.count; i++) {
            const r = c.rows[i], point = found.points[i];
            r.place.local(b.axes, point.fromB);
            let impulse = 0, best = 0.0025;
            if (old) for (let k = 0; k < old.count; k++) {
                const before = old.rows[k], distance = dist2(before.place, r.place);
                if (distance < best) { best = distance; impulse = before.impulse; }
            }
            r.prepare(a, b, n, point.fromA, point.fromB, impulse);
            r.gap = point.gap;
            r.speed = speed(r, n, a, b);
            r.total = 0;
            midA.add(point.fromA, share);
            midB.add(point.fromB, share);
        }
        // One friction constraint at the middle of all points in the patch.
        c.side.cross(n, n.y * n.y > 0.5 ? X : Y);
        c.side.scale(c.side, 1 / length(c.side));
        c.across.cross(c.side, n);
        c.slide.prepare(a, b, c.side, midA, midB, old ? old.slide.impulse : 0);
        c.slip.prepare(a, b, c.across, midA, midB, old ? old.slip.impulse : 0);
        c.lever = 0;
        for (let i = 0; i < c.count; i++) c.lever += sqrt(dist2(found.points[i].fromA, midA)) * share;
        c.twistA.mul(a.inertia, n);
        c.twistB.mul(b.inertia, n);
        c.twistMass = 1 / (dot(n, c.twistA) + dot(n, c.twistB));
        c.twist = old ? old.twist : 0;
    }

    warmStart() {
        const { tmp, p } = this;
        for (let i = 0; i < this.rowCount; i++) {
            const r = this.rows[i], j = r.j, a = j.a, b = j.b;
            const twist = j.limp ? tmp.copy(j.twist).add(r.axis, -j.stop) : j.twist;
            a.v.add(j.push, -a.perMass);
            turn(a, p.cross(r.fromA, j.push).add(twist), -1);
            b.v.add(j.push, b.perMass);
            turn(b, p.cross(r.fromB, j.push).add(twist), 1);
        }
        for (let i = 0; i < this.count; i++) {
            const c = this.contacts[i], a = c.a, b = c.b;
            for (let k = 0; k < c.count; k++) push(c.rows[k], c.normal, a, b, c.rows[k].impulse);
            push(c.slide, c.side, a, b, c.slide.impulse);
            push(c.slip, c.across, a, b, c.slip.impulse);
            a.w.add(c.twistA, -c.twist);
            b.w.add(c.twistB, c.twist);
        }
    }

    constraints(biased) {
        const { p, q, tmp, extra } = this;
        for (let i = 0; i < this.rowCount; i++) {
            const r = this.rows[i], j = r.j, a = j.a, b = j.b;
            const turned = extra.sub(b.spin, a.spin);
            const spring = r.springy || biased ? r.spring : RIGID;
            q.sub(b.w, a.w).add(tmp.copy(r.tilt).add(turned), spring.bias);
            p.mul(r.twistMass, q).scale(p, -spring.mass).add(j.twist, -spring.impulse);
            j.twist.add(p);
            turn(a, p, -1);
            turn(b, p, 1);
            if (j.limp) {
                const room = r.room - dot(r.axis, turned), closing = dot(r.axis, q.sub(b.w, a.w));
                const s = room > 0 || !biased ? RIGID : r.hold;
                const bias = room > 0 ? room * 360 : s.mass * room * s.bias;
                const delta = max(j.stop + r.stopMass * (s.mass * closing - bias) - s.impulse * j.stop, 0) - j.stop;
                j.stop += delta;
                turn(a, r.axis, delta);
                turn(b, r.axis, -delta);
            }
            const s = biased ? r.hold : RIGID;
            q.cross(b.w, r.fromB).add(b.v).add(tmp.cross(a.w, r.fromA).add(a.v), -1);
            if (biased) {
                extra.cross(b.spin, r.fromB).add(b.move).add(r.gap).add(tmp.cross(a.spin, r.fromA).add(a.move), -1);
                q.add(extra, s.bias);
            }
            p.mul(r.pushMass, q).scale(p, -s.mass).add(j.push, -s.impulse);
            j.push.add(p);
            a.v.add(p, -a.perMass);
            turn(a, tmp.cross(r.fromA, p), -1);
            b.v.add(p, b.perMass);
            turn(b, tmp.cross(r.fromB, p), 1);
            if (!biased) {
                r.pushTotal.add(j.push);
                r.twistTotal.add(j.twist);
            }
        }
        for (let i = 0; i < this.count; i++) solveContact(this.contacts[i], biased);
    }

    solve(world) {
        const { awake, joints } = world;
        this.rowCount = 0;
        for (const j of joints) {
            if (!j.b.awake) continue;
            const row = this.rows[this.rowCount++] ??= new JointRow();
            row.prepare(j, this.off, this.tmp);
        }
        for (const b of awake) {
            b.move.zero();
            b.spin.zero();
            // The new contacts have copied all the warm-start data they need.
            while (b.firstTouch) {
                const c = b.firstTouch;
                b.firstTouch = c.next;
                c.next = this.free;
                this.free = c;
            }
        }
        for (let k = 0; k < 6; k++) {
            for (const b of awake) {
                b.v.scale(b.v, 1 / (1 + 0.05 * SUB));
                b.w.scale(b.w, 1 / (1 + SUB));
                b.v.y -= 10 * SUB;
                const spin = dot(b.w, b.w);
                if (spin > 47 * 47) b.w.scale(b.w, 47 / sqrt(spin));
            }
            this.warmStart();
            this.constraints(true);
            for (const b of awake) {
                b.move.add(b.v, SUB);
                b.spin.add(b.w, SUB);
            }
            this.constraints(false);
        }
        for (let i = 0; i < this.count; i++) if (this.contacts[i].bounce) bounce(this.contacts[i]);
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
            const share = 1 / c.count;
            let pressed = 0, fastest = 0, hardest = 0;
            p.zero();
            for (let k = 0; k < c.count; k++) {
                const r = c.rows[k];
                pressed += r.total;
                p.add(r.place, share);
                if (r.total > 0 && r.speed < fastest) { fastest = r.speed; hardest = k; }
            }
            if (fastest < -1) {
                const m = this.meetings[this.meetingCount++] ??= { place: new Vec(), speed: 0, energy: 0, a: null, b: null };
                m.place.world(b.axes, c.rows[hardest].place).add(b.at);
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
