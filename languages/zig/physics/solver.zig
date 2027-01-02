//! Sequential spring constraints. Six substeps share contact and joint geometry.
const std = @import("std");
const allocator = std.heap.wasm_allocator;
const World = @import("world.zig");
const Body = World.Body;
const Motion = World.Motion;
const Mass = World.Mass;
const Sym3 = @import("matrix.zig").Sym3;
const math = @import("../math.zig");
const Vec3 = math.Vec3;
const vec = Vec3.init;
const Manifold = @import("shapes.zig").Manifold;
const dt = World.dt;
const steps = 6;
const sub = dt / steps;
const per_sub = 1 / sub;
const bounce_speed: f32 = 1;
const spin_limit: f32 = 47;

// Match C++'s tie-breaking even for oppositely signed zeros.
inline fn most(a: f32, b: f32) f32 {
    return if (a > b) a else b;
}
inline fn least(a: f32, b: f32) f32 {
    return if (a < b) a else b;
}

pub const Touch = struct {
    a: usize,
    b: usize,
    count: usize,
    axis: ?usize,
    place: [4]Vec3,
    push: [4]f32 = undefined,
    slide: [2]f32,
    twist: f32,
};
pub const Shift = struct { move: Vec3 = .{}, turn: Vec3 = .{} };
const Softness = struct { bias: f32 = 0, mass: f32 = 1, impulse: f32 = 0 };
fn softness(hertz: f32, damping: f32) Softness {
    const omega = 6.2831853 * hertz;
    const a1 = 2 * damping + sub * omega;
    const a2 = sub * omega * a1;
    const a3 = 1 / (1 + a2);
    return .{ .bias = omega / a1, .mass = a2 * a3, .impulse = a3 };
}
const Row = struct {
    arm_a: Vec3,
    arm_b: Vec3,
    turn_a: Vec3,
    turn_b: Vec3,
    mass: f32,
    impulse: f32,
    fn init(along: Vec3, from_a: Vec3, from_b: Vec3, a: *const Mass, b: *const Mass, impulse: f32) Row {
        const ra = from_a.cross(along);
        const rb = from_b.cross(along);
        const ta = a.per_inertia.apply(ra);
        const tb = b.per_inertia.apply(rb);
        return .{ .arm_a = ra, .arm_b = rb, .turn_a = ta, .turn_b = tb, .mass = 1 / (a.per_mass + b.per_mass + ra.dot(ta) + rb.dot(tb)), .impulse = impulse };
    }
    inline fn speed(r: *const Row, along: Vec3, a: Motion, b: Motion) f32 {
        return along.dot(b.v.sub(a.v)) + b.w.dot(r.arm_b) - a.w.dot(r.arm_a);
    }
    inline fn push(r: *const Row, along: Vec3, impulse: f32, per_a: f32, per_b: f32, a: *Motion, b: *Motion) void {
        a.v = a.v.sub(along.mul(impulse * per_a));
        a.w = a.w.sub(r.turn_a.mul(impulse));
        b.v = b.v.add(along.mul(impulse * per_b));
        b.w = b.w.add(r.turn_b.mul(impulse));
    }
};
pub const PointRow = struct { row: Row, gap: f32, speed: f32, total: f32 = 0 };
pub const ContactRow = struct {
    a: usize,
    b: usize,
    first: usize,
    count: usize,
    normal: Vec3,
    side: [2]Vec3 = undefined,
    per_a: f32,
    per_b: f32,
    friction: f32,
    bounce: f32,
    slide: [2]Row = undefined,
    twist_a: Vec3 = undefined,
    twist_b: Vec3 = undefined,
    twist_mass: f32 = undefined,
    twist: f32,
    lever: f32 = 0,
    axis: ?usize,
    place: [4]Vec3 = undefined,
    inline fn points(c: *const ContactRow, all: []PointRow) []PointRow {
        return all[c.first..][0..c.count];
    }
};
pub const JointRow = struct {
    a: usize,
    b: usize,
    joint: usize,
    from_a: Vec3,
    from_b: Vec3,
    gap: Vec3,
    tilt: Vec3,
    push_mass: Sym3,
    twist_mass: Sym3,
    hold: Softness,
    spring: Softness,
    springy: bool,
    limp: bool,
    push: Vec3,
    twist: Vec3,
    push_total: Vec3 = .{},
    twist_total: Vec3 = .{},
    axis: Vec3 = .{},
    room: f32 = 0,
    stop_mass: f32 = 0,
    stop: f32 = 0,
};

pub fn touch(w: *World, a: usize, b: usize, old_idx: ?usize, m: *const Manifold) void {
    const old = if (old_idx) |i| &w.touches.items[i] else null;
    const p = &w.bodies.items[a];
    const q = &w.bodies.items[b];
    const ma = &w.mass.items[a];
    const mb = &w.mass.items[b];
    var c = ContactRow{
        .a = a,
        .b = b,
        .first = w.points.items.len,
        .count = m.count,
        .normal = m.normal,
        .per_a = ma.per_mass,
        .per_b = mb.per_mass,
        .friction = @sqrt(p.friction * q.friction),
        .bounce = most(p.bounce, q.bounce),
        .twist = if (old) |o| o.twist else 0,
        .axis = m.axis,
    };
    const share = 1 / @as(f32, @floatFromInt(m.count));
    var middle_a = Vec3{};
    var middle_b = Vec3{};
    for (m.points[0..m.count], 0..) |point, i| {
        c.place[i] = q.axes.local(point.from_b);
        var impulse: f32 = 0;
        var best: f32 = 0.0025; // Squared distance of 5 cm.
        if (old) |o| {
            for (o.place[0..o.count], 0..) |place, k| {
                const off = place.sub(c.place[i]);
                if (off.dot(off) < best) {
                    best = off.dot(off);
                    impulse = o.push[k];
                }
            }
        }
        const row = Row.init(m.normal, point.from_a, point.from_b, ma, mb, impulse);
        w.points.append(allocator, .{ .row = row, .gap = point.gap, .speed = row.speed(m.normal, w.motion.items[a], w.motion.items[b]) }) catch @trap();
        middle_a = middle_a.add(point.from_a.mul(share));
        middle_b = middle_b.add(point.from_b.mul(share));
    }
    // Friction acts in two directions at the centre, and about the normal.
    c.side[0] = m.normal.cross(if (m.normal.y * m.normal.y > 0.5) vec(1, 0, 0) else vec(0, 1, 0)).unit();
    c.side[1] = c.side[0].cross(m.normal);
    for (0..2) |i| c.slide[i] = Row.init(c.side[i], middle_a, middle_b, ma, mb, if (old) |o| o.slide[i] else 0);
    for (m.points[0..m.count]) |point| c.lever += point.from_a.sub(middle_a).length() * share;
    c.twist_a = ma.per_inertia.apply(m.normal);
    c.twist_b = mb.per_inertia.apply(m.normal);
    c.twist_mass = 1 / (m.normal.dot(c.twist_a) + m.normal.dot(c.twist_b));
    w.contacts.append(allocator, c) catch @trap();
}

fn prepareJoints(w: *World) void {
    const strong = comptime softness(75, 4);
    const weak = comptime softness(35, 4);
    const limp = comptime softness(1, 2);
    w.rows.clearRetainingCapacity();
    for (w.joints.items, 0..) |*j, i| {
        const b = &w.bodies.items[j.b];
        if (!b.awake) continue;
        const a = &w.bodies.items[j.a];
        const ma = &w.mass.items[j.a];
        const mb = &w.mass.items[j.b];
        const from_a = a.axes.apply(j.at_a);
        const from_b = b.axes.apply(j.at_b);
        const off = b.turn.mul(a.turn.mul(j.rest).reversed());
        const side: f32 = if (off.w < 0) -2 else 2;
        const tilt = vec(off.x * side, off.y * side, off.z * side);
        const mass = ma.per_mass + mb.per_mass;
        const diagonal = Sym3{ .xx = mass, .yy = mass, .zz = mass };
        const per_turn = ma.per_inertia.add(mb.per_inertia);
        const hz: f32 = if (j.force < 10000) 35 else 75;
        const hold = if (j.damage > 0) softness(hz * (1 - 0.25 * j.damage), 4) else if (j.force < 10000) weak else strong;
        var r = JointRow{
            .a = j.a,
            .b = j.b,
            .joint = i,
            .from_a = from_a,
            .from_b = from_b,
            .gap = b.at.add(from_b).sub(a.at.add(from_a)),
            .tilt = tilt,
            .push_mass = diagonal.add(ma.per_inertia.atArm(from_a)).add(mb.per_inertia.atArm(from_b)).inverse(),
            .twist_mass = per_turn.inverse(),
            .hold = hold,
            .spring = if (j.limp) limp else if (j.turn > 0) softness(j.turn, 2) else hold,
            .springy = j.limp or j.turn > 0,
            .limp = j.limp,
            .push = j.push,
            .twist = j.twist,
        };
        if (j.limp) {
            const size = tilt.length();
            r.axis = if (size > 0) tilt.mul(1 / size) else vec(1, 0, 0);
            r.room = j.bend - size;
            r.stop_mass = 1 / r.axis.dot(per_turn.apply(r.axis));
            r.stop = j.stop;
        }
        w.rows.append(allocator, r) catch @trap();
    }
}

pub fn solve(w: *World) void {
    prepareJoints(w);
    w.shift.resize(allocator, w.bodies.items.len) catch @trap();
    @memset(w.shift.items, .{});
    for (0..steps) |_| {
        for (w.awake.items) |i| {
            const m = &w.motion.items[i];
            m.v = m.v.mul(1 / (1 + 0.05 * sub));
            m.w = m.w.mul(1 / (1 + sub));
            m.v.y -= 10 * sub;
            const spin = m.w.dot(m.w);
            if (spin > spin_limit * spin_limit) m.w = m.w.mul(spin_limit / @sqrt(spin));
        }
        warmStart(w);
        solveJoints(w, true);
        solveContacts(w, true);
        for (w.awake.items) |i| {
            const s = &w.shift.items[i];
            s.move = s.move.add(w.motion.items[i].v.mul(sub));
            s.turn = s.turn.add(w.motion.items[i].w.mul(sub));
        }
        // Remove the extra velocity that closed the gaps.
        solveJoints(w, false);
        solveContacts(w, false);
        for (w.points.items) |*p| p.total += p.row.impulse;
        for (w.rows.items) |*r| {
            r.push_total = r.push_total.add(r.push);
            r.twist_total = r.twist_total.add(r.twist);
        }
    }
    bounce(w);
}

// Keep the lists' addresses in locals through these loops. Otherwise every write to
// a row makes the compiler load them again.
fn warmStart(w: *World) void {
    const motion = w.motion.items;
    const mass = w.mass.items;
    const all = w.points.items;
    for (w.rows.items) |*r| {
        var a = motion[r.a];
        var b = motion[r.b];
        const ma = &mass[r.a];
        const mb = &mass[r.b];
        const twist = if (r.limp) r.twist.sub(r.axis.mul(r.stop)) else r.twist;
        a.v = a.v.sub(r.push.mul(ma.per_mass));
        a.w = a.w.sub(ma.per_inertia.apply(r.from_a.cross(r.push).add(twist)));
        b.v = b.v.add(r.push.mul(mb.per_mass));
        b.w = b.w.add(mb.per_inertia.apply(r.from_b.cross(r.push).add(twist)));
        motion[r.a] = a;
        motion[r.b] = b;
    }
    for (w.contacts.items) |*c| {
        var a = motion[c.a];
        var b = motion[c.b];
        for (c.points(all)) |*p| p.row.push(c.normal, p.row.impulse, c.per_a, c.per_b, &a, &b);
        inline for (0..2) |i| c.slide[i].push(c.side[i], c.slide[i].impulse, c.per_a, c.per_b, &a, &b);
        a.w = a.w.sub(c.twist_a.mul(c.twist));
        b.w = b.w.add(c.twist_b.mul(c.twist));
        motion[c.a] = a;
        motion[c.b] = b;
    }
}

fn solveJoints(w: *World, biased: bool) void {
    const motion = w.motion.items;
    const mass = w.mass.items;
    const shift = w.shift.items;
    for (w.rows.items) |*r| {
        var a = motion[r.a];
        var b = motion[r.b];
        const ma = &mass[r.a];
        const mb = &mass[r.b];
        const sa = shift[r.a];
        const sb = shift[r.b];
        const turned = sb.turn.sub(sa.turn);
        const spring = if (r.springy or biased) r.spring else Softness{};
        const off = r.tilt.add(turned);
        const twist = r.twist_mass.apply(b.w.sub(a.w).add(off.mul(spring.bias))).mul(-spring.mass).sub(r.twist.mul(spring.impulse));
        a.w = a.w.sub(ma.per_inertia.apply(twist));
        b.w = b.w.add(mb.per_inertia.apply(twist));
        if (r.limp) {
            const room = r.room - r.axis.dot(turned);
            const closing = r.axis.dot(b.w.sub(a.w));
            const bias: f32 = if (room > 0) room * per_sub else if (biased) r.hold.mass * room * r.hold.bias else 0;
            const stop = if (room > 0 or !biased) Softness{} else r.hold;
            const change = most(r.stop + r.stop_mass * (stop.mass * closing - bias) - stop.impulse * r.stop, 0) - r.stop;
            r.stop += change;
            a.w = a.w.add(ma.per_inertia.apply(r.axis.mul(change)));
            b.w = b.w.sub(mb.per_inertia.apply(r.axis.mul(change)));
        }
        const s = if (biased) r.hold else Softness{};
        const gap = r.gap.add(sb.move.add(sb.turn.cross(r.from_b))).sub(sa.move.add(sa.turn.cross(r.from_a)));
        const rate = b.v.add(b.w.cross(r.from_b)).sub(a.v.add(a.w.cross(r.from_a)));
        const p = r.push_mass.apply(rate.add(gap.mul(s.bias))).mul(-s.mass).sub(r.push.mul(s.impulse));
        a.v = a.v.sub(p.mul(ma.per_mass));
        a.w = a.w.sub(ma.per_inertia.apply(r.from_a.cross(p)));
        b.v = b.v.add(p.mul(mb.per_mass));
        b.w = b.w.add(mb.per_inertia.apply(r.from_b.cross(p)));
        r.twist = r.twist.add(twist);
        r.push = r.push.add(p);
        motion[r.a] = a;
        motion[r.b] = b;
    }
}

fn solveContacts(w: *World, biased: bool) void {
    const motion = w.motion.items;
    const shift = w.shift.items;
    const all = w.points.items;
    const contact = comptime softness(60, 5);
    for (w.contacts.items) |*c| {
        var a = motion[c.a];
        var b = motion[c.b];
        const sa = shift[c.a];
        const sb = shift[c.b];
        const normal = c.normal;
        const per_a = c.per_a;
        const per_b = c.per_b;
        const ndmove = normal.dot(sb.move.sub(sa.move));
        var pressed: f32 = 0;
        for (c.points(all)) |*p| {
            const gap = p.gap + ndmove + sb.turn.dot(p.row.arm_b) - sa.turn.dot(p.row.arm_a);
            const s = if (gap <= 0 and biased) contact else Softness{};
            const bias: f32 = if (gap > 0) gap * per_sub else if (biased) most(contact.mass * least(gap + 0.001, 0) * contact.bias, -4.5) else 0;
            const before = p.row.impulse;
            const wanted = before - p.row.mass * (s.mass * p.row.speed(normal, a, b) + bias) - s.impulse * before;
            const impulse = most(wanted, 0);
            p.row.impulse = impulse;
            p.row.push(normal, impulse - before, per_a, per_b, &a, &b);
            pressed += impulse;
        }
        const grip = c.friction * pressed;
        const limit = grip * c.lever;
        const twist = c.twist;
        c.twist = least(most(twist - c.twist_mass * normal.dot(b.w.sub(a.w)), -limit), limit);
        a.w = a.w.sub(c.twist_a.mul(c.twist - twist));
        b.w = b.w.add(c.twist_b.mul(c.twist - twist));
        const before = [2]f32{ c.slide[0].impulse, c.slide[1].impulse };
        var wanted: [2]f32 = undefined;
        inline for (0..2) |i| wanted[i] = before[i] - c.slide[i].mass * c.slide[i].speed(c.side[i], a, b);
        const size_sq = wanted[0] * wanted[0] + wanted[1] * wanted[1];
        const scale: f32 = if (size_sq > grip * grip) grip / @sqrt(size_sq) else 1;
        inline for (0..2) |i| {
            const impulse = wanted[i] * scale;
            c.slide[i].impulse = impulse;
            c.slide[i].push(c.side[i], impulse - before[i], per_a, per_b, &a, &b);
        }
        motion[c.a] = a;
        motion[c.b] = b;
    }
}

fn bounce(w: *World) void {
    for (w.contacts.items) |*c| {
        if (c.bounce == 0) continue;
        for (c.points(w.points.items)) |*p| {
            if (p.speed > -bounce_speed or p.total == 0) continue;
            const a = &w.motion.items[c.a];
            const b = &w.motion.items[c.b];
            const before = p.row.impulse;
            p.row.impulse = most(before - p.row.mass * (p.row.speed(c.normal, a.*, b.*) + c.bounce * p.speed), 0);
            p.row.push(c.normal, p.row.impulse - before, c.per_a, c.per_b, a, b);
            p.total += p.row.impulse - before;
        }
    }
}

// Seven stations divide a beam into eight bins. Keep both transverse forces
// and their moments so one sweep gives the stress at every station.
const stations = [7]f32{ -0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6 };
const Load = struct {
    f1: f32 = 0,
    f2: f32 = 0,
    m1: f32 = 0,
    m2: f32 = 0,
    fn add(a: *Load, b: Load) void {
        a.f1 += b.f1;
        a.f2 += b.f2;
        a.m1 += b.m1;
        a.m2 += b.m2;
    }
};
pub const BeamLoad = [8]Load;

fn addBeamLoad(w: *World, i: usize, force: Vec3, torque: Vec3, at: Vec3) void {
    const b = &w.bodies.items[i];
    if (!b.isBeam()) return;
    const axis = b.longAxis();
    const t1 = (axis + 1) % 3;
    const t2 = (axis + 2) % 3;
    const fl = b.axes.local(force);
    const tl = b.axes.local(torque);
    const x = at.comp(axis);
    const u = x / @max(b.half.comp(axis), 1e-4);
    var bin: usize = 0;
    while (bin < stations.len and u >= stations[bin]) bin += 1;
    const f1 = fl.comp(t1);
    const f2 = fl.comp(t2);
    w.beams.items[i][bin].add(.{ .f1 = f1, .f2 = f2, .m1 = x * f1 + tl.comp(t2), .m2 = x * f2 - tl.comp(t1) });
}

fn evaluateBeam(b: *Body, bins: *const BeamLoad) void {
    const axis = b.longAxis();
    const h = b.half.comp(axis);
    const h1 = @max(b.half.comp((axis + 1) % 3), 0.08);
    const h2 = @max(b.half.comp((axis + 2) % 3), 0.08);
    const inv_m1 = 1 / (0.65 * b.strength * h1);
    const inv_m2 = 1 / (0.65 * b.strength * h2);
    const cap = 0.75 * b.strength;
    const inv_v2 = 1 / (cap * cap);
    var total = Load{};
    for (bins) |bin| total.add(bin);
    var pre = Load{};
    var best: f32 = 0;
    for (stations, 0..) |s, i| {
        pre.add(bins[i]);
        const op = 1 + s;
        const op2 = op * op;
        const half = 0.5 * op;
        const qf = 0.25 * h * op2;
        const qt = 0.25 * op2 * (2 - s);
        const v1 = pre.f1 - half * total.f1;
        const v2 = pre.f2 - half * total.f2;
        const m1 = ((pre.m1 - s * h * pre.f1) + qf * total.f1 - qt * total.m1) * inv_m1;
        const m2 = ((pre.m2 - s * h * pre.f2) + qf * total.f2 - qt * total.m2) * inv_m2;
        const r2 = most(m1 * m1 + m2 * m2, (v1 * v1 + v2 * v2) * inv_v2);
        if (r2 > best) {
            best = r2;
            b.bend_along = s;
        }
    }
    b.bend_stress = @sqrt(best);
}

fn depositContact(b: *Body, normal: Vec3, at: Vec3, force: f32) void {
    const out = b.axes.local(normal);
    inline for (0..3) |k| {
        const f = out.comp(k);
        if (f < 0) b.face_load[k] += force * (-f) else b.face_load[k + 3] += force * f;
    }
    if (force > b.peak_force) {
        const i = b.longAxis();
        b.peak_force = force;
        b.peak_along = std.math.clamp(at.comp(i) / @max(b.half.comp(i), 1e-4), -0.6, 0.6);
    }
}
fn cornerArc(b: *const Body, turn: Vec3) f32 {
    const r = b.axes.local(turn).abs();
    const h = b.half;
    return vec(r.y * h.z + r.z * h.y, r.z * h.x + r.x * h.z, r.x * h.y + r.y * h.x).length();
}

pub fn finish(w: *World) void {
    for (w.awake.items) |i| {
        const b = &w.bodies.items[i];
        b.load = 0;
        b.peak_force = 0;
        b.peak_along = 0;
        b.bend_stress = 0;
        b.bend_along = 0;
        b.joint_damage = 0;
        b.face_load = @splat(0);
        b.face_strain = @splat(0);
        if (b.isBeam()) w.beams.items[i] = @splat(.{});
    }
    w.touches.clearRetainingCapacity();
    for (w.contacts.items) |*c| {
        const a = &w.bodies.items[c.a];
        const b = &w.bodies.items[c.b];
        var t = Touch{
            .a = c.a,
            .b = c.b,
            .count = c.count,
            .axis = c.axis,
            .place = c.place,
            .slide = .{ c.slide[0].impulse, c.slide[1].impulse },
            .twist = c.twist,
        };
        const share = 1 / @as(f32, @floatFromInt(c.count));
        var mid = Vec3{};
        var pressed: f32 = 0;
        var fastest: f32 = 0;
        var hardest: usize = 0;
        for (c.points(w.points.items), 0..) |*p, i| {
            t.push[i] = p.row.impulse;
            pressed += p.total;
            mid = mid.add(c.place[i].mul(share));
            if (p.total > 0 and p.speed < fastest) {
                fastest = p.speed;
                hardest = i;
            }
        }
        w.touches.append(allocator, t) catch @trap();
        if (fastest < -bounce_speed) w.meetings.append(allocator, .{ .place = b.at.add(b.axes.apply(c.place[hardest])), .speed = -fastest, .a = c.a, .b = c.b }) catch @trap();
        const force = pressed * (1 / dt);
        const f_world = c.normal.mul(force);
        a.load += pressed * (0.5 / dt);
        b.load += pressed * (0.5 / dt);
        if (c.a > 0) {
            const local = a.axes.local(b.at.add(b.axes.apply(mid)).sub(a.at));
            depositContact(a, c.normal, local, force);
            addBeamLoad(w, c.a, f_world.neg(), .{}, local);
        }
        depositContact(b, c.normal.neg(), mid, force);
        addBeamLoad(w, c.b, f_world, .{}, mid);
        for ([_]usize{ c.a, c.b }) |i| {
            const ball = &w.bodies.items[i];
            if (!ball.ball) continue;
            const omega = &w.motion.items[i].w;
            const spin = omega.length();
            const slower = 0.05 * ball.half.x * pressed * ball.per_inertia.x;
            omega.* = if (spin > slower) omega.mul((spin - slower) / spin) else .{};
        }
    }
    for (w.awake.items) |i| {
        const b = &w.bodies.items[i];
        const s = w.shift.items[i];
        const m = w.motion.items[i];
        const half = s.turn.mul(0.5);
        const q = b.turn;
        const more = math.Quat.init(half.x, half.y, half.z, 0).mul(q);
        b.at = b.at.add(s.move);
        b.turn = math.Quat.init(q.x + more.x, q.y + more.y, q.z + more.z, q.w + more.w).unit();
        const moved = s.move.length() + cornerArc(b, s.turn);
        const speed = m.v.length() + cornerArc(b, m.w);
        b.still = if (most(speed, 0.5 * moved * (1 / dt)) > 0.06) 0 else b.still + dt;
        w.refresh(i);
    }
    w.grid_fresh = false;
}

// Mohr-Coulomb shear capacity increases with compression. Prying and bending
// use the lever arms of the actual joint interface.
fn jointLoad(j: *const World.Joint, b: *const Body) f32 {
    const f = j.push.mul(per_sub);
    const tau = j.twist.mul(per_sub);
    const n = b.axes.apply(j.normal_b);
    const fnormal = f.dot(n);
    const compression = most(fnormal, 0);
    const tension = most(-fnormal, 0);
    const shear = f.sub(n.mul(fnormal)).length();
    const health: f32 = if (j.limp) 1 else most(1 - j.damage, 0.05);
    const cap = (if (j.limp) j.force * 8 else j.force) * health;
    const axis = j.normalAxis();
    const local = b.axes.local(tau);
    const p1 = local.comp((axis + 1) % 3) / j.arm2;
    const p2 = local.comp((axis + 2) % 3) / j.arm1;
    const pry: f32 = if (j.limp) 0 else most(@sqrt(p1 * p1 + p2 * p2) - compression, 0);
    const tension_r = (tension + pry) / cap;
    const shear_r = shear / (cap * 0.70 + 0.65 * compression);
    const comp_r = compression / (cap * 2.5);
    const bend_r: f32 = if (j.limp) 0 else tau.length() / (j.torque * health + compression * least(j.arm1, j.arm2));
    return most(most(tension_r, shear_r), most(comp_r, bend_r));
}

fn depositStrain(b: *Body, at: Vec3, part: f32, damage: f32) void {
    inline for (0..3) |k| {
        const u = std.math.clamp(at.comp(k) / most(b.half.comp(k), 1e-4), -1, 1);
        b.face_strain[k] = most(b.face_strain[k], part * most(-u, 0));
        b.face_strain[k + 3] = most(b.face_strain[k + 3], part * most(u, 0));
    }
    b.joint_damage = most(b.joint_damage, damage);
}

pub fn checkJoints(w: *World) void {
    w.limp.clearRetainingCapacity();
    var lost = false;
    for (w.rows.items) |*r| {
        const j = &w.joints.items[r.joint];
        j.push = r.push;
        j.twist = r.twist;
        j.stop = r.stop;
        const f = r.push_total.mul(1 / dt);
        const tau = r.twist_total.mul(1 / dt);
        if (j.a > 0) addBeamLoad(w, j.a, f.neg(), tau.neg(), j.at_a);
        addBeamLoad(w, j.b, f, tau, j.at_b);
        const b = &w.bodies.items[j.b];
        var part = jointLoad(j, b);
        if (w.held) {
            part = least(part, 1);
        } else {
            var broke = part >= 1;
            if (!broke and j.figure < 0 and part > 0.70) {
                j.damage = least(j.damage + (part - 0.70) * 0.8, 1);
                if (j.damage >= 1) broke = true;
            }
            if (broke) {
                if (j.figure >= 0 and !j.limp) {
                    w.limp.append(allocator, j.figure) catch @trap();
                } else {
                    w.snapped_at = b.at.add(b.axes.apply(j.at_b));
                    w.snapped += 1;
                    w.broken += 1;
                    j.force = 0;
                    lost = true;
                    continue;
                }
            }
        }
        if (j.a > 0) depositStrain(&w.bodies.items[j.a], j.at_a, part, j.damage);
        depositStrain(b, j.at_b, part, j.damage);
    }
    for (w.awake.items) |i| {
        const b = &w.bodies.items[i];
        if (!b.live or b.ball or b.strength <= 0) continue;
        if (b.isBeam()) evaluateBeam(b, &w.beams.items[i]);
        if (!w.held) {
            const health = most(1 - b.fatigue, 0.05);
            const peak = most((b.load / b.strength) / health, b.bend_stress / health);
            if (peak > 0.70 and peak < 1) b.fatigue = least(b.fatigue + (peak - 0.70) * 0.6, 1);
        }
    }
    if (lost) w.discardJoints(null);
    if (w.limp.items.len > 0) {
        for (w.joints.items) |*j| {
            if (j.figure >= 0 and std.mem.indexOfScalar(i32, w.limp.items, j.figure) != null) j.limp = true;
        }
    }
}
