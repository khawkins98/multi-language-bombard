//! Parts, joints, broad phase and sleeping islands. Index zero is the ground.
const World = @This();
const std = @import("std");
const math = @import("../math.zig");
const Vec3 = math.Vec3;
const Quat = math.Quat;
const vec = Vec3.init;
const matrix = @import("matrix.zig");
const shapes = @import("shapes.zig");
const solver = @import("solver.zig");
const List = std.ArrayListUnmanaged;
const allocator = std.heap.wasm_allocator;

pub const dt: f32 = 1.0 / 60.0;
pub const margin: f32 = 0.008;
const none = std.math.maxInt(usize);

pub const Body = struct {
    at: Vec3 = .{},
    turn: Quat = .{},
    half: Vec3 = .{},
    ball: bool = false,
    live: bool = true,
    awake: bool = true,
    mass: f32 = 0,
    friction: f32 = 0.6,
    bounce: f32 = 0,
    strength: f32 = 0,
    per_mass: f32 = 0,
    per_inertia: Vec3 = .{},
    still: f32 = 0,
    island: usize = 0,
    load: f32 = 0,
    face_load: [6]f32 = @splat(0),
    face_strain: [6]f32 = @splat(0),
    peak_force: f32 = 0,
    peak_along: f32 = 0,
    bend_stress: f32 = 0,
    bend_along: f32 = 0,
    fatigue: f32 = 0,
    joint_damage: f32 = 0,
    axes: matrix.Axes = matrix.Axes.from(.{}),

    pub fn longAxis(b: *const Body) usize {
        const h = b.half;
        return if (h.x >= h.y and h.x >= h.z) 0 else if (h.y >= h.z) 1 else 2;
    }
    pub fn isBeam(b: *const Body) bool {
        if (!b.live or b.ball or b.strength <= 0) return false;
        const axis = b.longAxis();
        const h = b.half.comp(axis);
        return h >= 0.35 and h >= 2.2 * @max(b.half.comp((axis + 1) % 3), b.half.comp((axis + 2) % 3));
    }
};

pub const Aabb = struct {
    low: Vec3,
    high: Vec3,
    fn near(a: Aabb, b: Aabb) bool {
        return a.low.x <= b.high.x and b.low.x <= a.high.x and a.low.y <= b.high.y and b.low.y <= a.high.y and a.low.z <= b.high.z and b.low.z <= a.high.z;
    }
};
pub const Motion = struct { v: Vec3 = .{}, w: Vec3 = .{} };
pub const Mass = struct { per_mass: f32 = 0, per_inertia: matrix.Sym3 = .{} };
pub const Joint = struct {
    a: usize,
    b: usize,
    at_a: Vec3,
    at_b: Vec3,
    normal_b: Vec3,
    rest: Quat,
    force: f32,
    torque: f32,
    turn: f32,
    arm1: f32 = 0.1,
    arm2: f32 = 0.1,
    damage: f32 = 0,
    bend: f32,
    figure: i32,
    limp: bool = false,
    push: Vec3 = .{},
    twist: Vec3 = .{},
    stop: f32 = 0,
    pub fn normalAxis(j: *const Joint) usize {
        return if (@abs(j.normal_b.x) > 0.5) 0 else if (@abs(j.normal_b.y) > 0.5) 1 else 2;
    }
};
pub const Meeting = struct { place: Vec3, speed: f32, a: usize, b: usize };

held: bool = false,
broken: usize = 0,
snapped: usize = 0,
snapped_at: Vec3 = .{},
bodies: List(Body) = .empty,
motion: List(Motion) = .empty,
mass: List(Mass) = .empty,
aabb: List(Aabb) = .empty,
beams: List(solver.BeamLoad) = .empty,
joints: List(Joint) = .empty,
meetings: List(Meeting) = .empty,

// Pairs linked through the higher numbered body.
touches: List(solver.Touch) = .empty,
resting: List(solver.Touch) = .empty,
first_touch: List(usize) = .empty,
next_touch: List(usize) = .empty,

// Cells and links index contiguous ranges in the corresponding parts lists.
cells: List(usize) = .empty,
cell_parts: List(usize) = .empty,
grid_fresh: bool = false,
links: List(usize) = .empty,
link_parts: List(usize) = .empty,
links_fresh: bool = false,
awake: List(usize) = .empty,
rank: List(usize) = .empty,
seen: List(usize) = .empty,
parent: List(usize) = .empty,

shift: List(solver.Shift) = .empty,
contacts: List(solver.ContactRow) = .empty,
points: List(solver.PointRow) = .empty,
rows: List(solver.JointRow) = .empty,
limp: List(i32) = .empty,

pub fn reset(w: *World) void {
    // All list storage belongs to this instance and can be reused across levels.
    inline for (std.meta.fields(World)) |field| {
        if (@typeInfo(field.type) == .@"struct" and @hasDecl(field.type, "clearRetainingCapacity")) {
            @field(w, field.name).clearRetainingCapacity();
        }
    }
    w.held = false;
    w.broken = 0;
    w.snapped = 0;
    w.snapped_at = .{};
    w.grid_fresh = false;
    w.links_fresh = false;
    w.append(.{ .awake = false }, .{});
}
fn append(w: *World, b: Body, v: Vec3) void {
    w.bodies.append(allocator, b) catch @trap();
    w.motion.append(allocator, .{ .v = v }) catch @trap();
    w.aabb.append(allocator, undefined) catch @trap();
    w.mass.append(allocator, .{}) catch @trap();
    w.beams.append(allocator, @splat(.{})) catch @trap();
}

pub fn refresh(w: *World, i: usize) void {
    const b = &w.bodies.items[i];
    b.axes = matrix.Axes.from(b.turn);
    w.mass.items[i] = .{ .per_mass = b.per_mass, .per_inertia = matrix.Sym3.turned(&b.axes, b.per_inertia) };
    const around = if (b.ball) b.half else b.axes.span(b.half);
    const pad = vec(margin, margin, margin);
    const box = &w.aabb.items[i];
    box.low = b.at.sub(around).sub(pad);
    box.high = b.at.add(around).add(pad);
    if (!b.ball) return;
    const path = w.motion.items[i].v.mul(dt);
    box.low = box.low.add(vec(@min(path.x, 0), @min(path.y, 0), @min(path.z, 0)));
    box.high = box.high.add(vec(@max(path.x, 0), @max(path.y, 0), @max(path.z, 0)));
}

pub fn add(w: *World, part: Body, density: f32, velocity: Vec3) i32 {
    const i = w.bodies.items.len;
    if (i > 12000) return -1;
    var b = part;
    const h = b.half;
    const s = vec(h.x * h.x, h.y * h.y, h.z * h.z);
    if (b.ball) {
        b.mass = 4.1887903 * h.x * s.x * density;
        const k = 2.5 / (b.mass * s.x);
        b.per_inertia = vec(k, k, k);
    } else {
        b.mass = 8 * h.x * h.y * h.z * density;
        const inertia = vec(s.y + s.z, s.x + s.z, s.x + s.y).mul(b.mass / 3);
        // Cap the spin of long parts around their length.
        const floor = 0.5 * @max(inertia.x, inertia.y, inertia.z);
        b.per_inertia = vec(1 / @max(inertia.x, floor), 1 / @max(inertia.y, floor), 1 / @max(inertia.z, floor));
    }
    b.per_mass = 1 / b.mass;
    w.append(b, velocity);
    w.refresh(i);
    w.grid_fresh = false;
    w.links_fresh = false;
    return @intCast(i - 1);
}

pub fn addChunk(w: *World, from: usize, offset: Vec3, half: Vec3, density: f32, strength: f32, spall: f32) i32 {
    const whole = &w.bodies.items[from];
    const off = whole.axes.apply(offset);
    const m = w.motion.items[from];
    var vel = m.v.add(m.w.cross(off));
    if (spall > 0 and off.length() > 1e-4) vel = vel.add(off.mul(spall / off.length()));
    const slot = w.add(.{ .at = whole.at.add(off), .turn = whole.turn, .half = half, .strength = strength }, density, vel);
    if (slot >= 0) w.motion.items[@intCast(slot + 1)].w = m.w;
    return slot;
}
fn computeArms(w: *const World, j: *Joint) void {
    const b = &w.bodies.items[j.b];
    const bn = j.normalAxis();
    inline for (1..3) |k| {
        const t = (bn + k) % 3;
        var width = b.half.comp(t);
        if (j.a != 0) {
            const a = &w.bodies.items[j.a];
            const d = a.axes.local(b.axes.cols[t]).abs();
            width = @min(d.dot(a.half), width);
        }
        const arm = if (k == 1) &j.arm1 else &j.arm2;
        arm.* = @max(width, 0.10);
    }
}
pub fn live(w: *const World, i: usize) bool {
    return i < w.bodies.items.len and w.bodies.items[i].live;
}
pub fn transfer(w: *World, parent: usize, child0: usize, child1: usize, axis: usize, split: f32) void {
    const p = &w.bodies.items[parent];
    for (w.joints.items) |*j| {
        if (j.force < 10000 or (j.a != parent and j.b != parent)) continue;
        const at = if (j.a == parent) j.at_a else j.at_b;
        const target = if (at.comp(axis) < split) child0 else child1;
        if (target == 0 or !w.live(target)) continue;
        const child = &w.bodies.items[target];
        const new_at = child.axes.local(p.at.add(p.axes.apply(at)).sub(child.at));
        if (j.a == parent) {
            j.a = target;
            j.at_a = new_at;
        } else {
            j.b = target;
            j.at_b = new_at;
        }
        w.computeArms(j);
        if (j.a > 0) w.wake(j.a);
        w.wake(j.b);
    }
    w.links_fresh = false;
}
pub fn remove(w: *World, i: usize) void {
    w.wake(i);
    w.bodies.items[i].live = false;
    w.bodies.items[i].awake = false;
    w.discardJoints(i);
    w.grid_fresh = false;
}
pub fn discardJoints(w: *World, removed: ?usize) void {
    var n: usize = 0;
    for (w.joints.items) |*j| {
        if (if (removed) |i| j.a == i or j.b == i else j.force == 0) continue;
        w.joints.items[n] = j.*;
        n += 1;
    }
    w.joints.items.len = n;
    w.links_fresh = false;
}

pub fn join(w: *World, a: usize, b: usize, at: Vec3, force: f32, torque: f32, turn: f32, bend: f32, figure: i32) void {
    if (w.joints.items.len >= 24000 or !w.live(a) or !w.live(b)) @trap();
    const p = &w.bodies.items[a];
    const q = &w.bodies.items[b];
    const at_b = q.axes.local(at.sub(q.at));
    const ux = @abs(at_b.x) / @max(q.half.x, 1e-4);
    const uy = @abs(at_b.y) / @max(q.half.y, 1e-4);
    const uz = @abs(at_b.z) / @max(q.half.z, 1e-4);
    const normal = if (uy >= ux and uy >= uz) vec(0, if (at_b.y < 0) 1 else -1, 0) else if (ux >= uz) vec(if (at_b.x < 0) 1 else -1, 0, 0) else vec(0, 0, if (at_b.z < 0) 1 else -1);
    var j = Joint{ .a = a, .b = b, .at_a = p.axes.local(at.sub(p.at)), .at_b = at_b, .normal_b = normal, .rest = p.turn.reversed().mul(q.turn), .force = force, .torque = torque, .turn = turn, .bend = 2 * math.sine(bend * 0.5), .figure = figure };
    w.computeArms(&j);
    w.joints.append(allocator, j) catch @trap();
    w.links_fresh = false;
}
pub fn blast(w: *World, at: Vec3, radius: f32, impulse: f32) void {
    for (w.bodies.items[1..], 1..) |*b, i| {
        if (!b.live) continue;
        const to = b.axes.local(at.sub(b.at));
        const out = to.abs().sub(b.half);
        const fade = 1 - (vec(@max(out.x, 0), @max(out.y, 0), @max(out.z, 0)).length() - radius) / (0.5 * radius);
        if (fade <= 0) continue;
        const away = if (to.length() > 0) to.unit().neg() else vec(0, 1, 0);
        const shown = away.abs();
        const area = 4 * (shown.x * b.half.y * b.half.z + shown.y * b.half.x * b.half.z + shown.z * b.half.x * b.half.y);
        const speed = @min(@min(fade, 1) * impulse * area * b.per_mass, 18);
        w.wake(i);
        const m = &w.motion.items[i];
        m.v = m.v.add(b.axes.apply(away).mul(speed));
    }
}

pub fn step(w: *World) void {
    w.meetings.clearRetainingCapacity();
    w.snapped = 0;
    w.awake.clearRetainingCapacity();
    for (w.bodies.items[1..], 1..) |*b, i| {
        if (b.awake) w.awake.append(allocator, i) catch @trap();
    }
    if (w.awake.items.len == 0) return;
    w.findContacts();
    solver.solve(w);
    solver.finish(w);
    solver.checkJoints(w);
    w.sleep();
    var k: usize = 0;
    while (k < w.awake.items.len) : (k += 1) {
        const i = w.awake.items[k];
        if (w.bodies.items[i].at.y < -20) w.remove(i);
    }
}

// The grid wraps after 40 by 20 by 40 metres. Check actual bounds after lookup.
const across = 32;
const up = 16;
fn cell(v: f32) i32 {
    return @intFromFloat(@floor(v * 0.8));
}
const Cells = struct {
    x: i32,
    y: i32,
    z: i32,
    x0: i32,
    z0: i32,
    x1: i32,
    y1: i32,
    z1: i32,
    fn in(box: Aabb) Cells {
        return .{ .x = cell(box.low.x), .x0 = cell(box.low.x), .x1 = cell(box.high.x), .y = cell(box.low.y), .y1 = cell(box.high.y), .z = cell(box.low.z), .z0 = cell(box.low.z), .z1 = cell(box.high.z) };
    }
    inline fn next(it: *Cells) ?usize {
        if (it.y > it.y1) return null;
        const c = ((it.y & (up - 1)) * across + (it.z & (across - 1))) * across + (it.x & (across - 1));
        it.x += 1;
        if (it.x > it.x1) {
            it.x = it.x0;
            it.z += 1;
            if (it.z > it.z1) {
                it.z = it.z0;
                it.y += 1;
            }
        }
        return @intCast(c);
    }
};
fn filled(list: *List(usize), len: usize, value: usize) []usize {
    list.resize(allocator, len) catch @trap();
    @memset(list.items, value);
    return list.items;
}
// Prefix sums give each list's end. Fill backwards to leave its beginning.
fn runUp(counts: []usize, parts: *List(usize)) void {
    var total: usize = 0;
    for (counts) |*n| {
        total += n.*;
        n.* = total;
    }
    parts.resize(allocator, total) catch @trap();
}
fn buildGrid(w: *World) void {
    if (w.grid_fresh) return;
    w.grid_fresh = true;
    const cells = filled(&w.cells, across * across * up + 1, 0);
    for (w.bodies.items[1..], 1..) |*b, i| {
        if (!b.live) continue;
        var it = Cells.in(w.aabb.items[i]);
        while (it.next()) |c| cells[c] += 1;
    }
    runUp(cells, &w.cell_parts);
    var i = w.bodies.items.len;
    while (i > 1) {
        i -= 1;
        if (!w.bodies.items[i].live) continue;
        var it = Cells.in(w.aabb.items[i]);
        while (it.next()) |c| {
            cells[c] -= 1;
            w.cell_parts.items[cells[c]] = i;
        }
    }
}
fn linkPartners(w: *World) void {
    if (w.links_fresh) return;
    w.links_fresh = true;
    const links = filled(&w.links, w.bodies.items.len + 1, 0);
    for (w.joints.items) |*j| {
        links[j.a] += 1;
        links[j.b] += 1;
    }
    runUp(links, &w.link_parts);
    for (w.joints.items) |*j| {
        links[j.a] -= 1;
        w.link_parts.items[links[j.a]] = j.b;
        links[j.b] -= 1;
        w.link_parts.items[links[j.b]] = j.a;
    }
}
fn findContacts(w: *World) void {
    w.buildGrid();
    w.linkPartners();
    w.contacts.clearRetainingCapacity();
    w.points.clearRetainingCapacity();
    const ranks = filled(&w.rank, w.bodies.items.len, none);
    for (w.awake.items, 0..) |i, k| ranks[i] = k;
    _ = filled(&w.first_touch, w.bodies.items.len, none);
    w.next_touch.clearRetainingCapacity();
    for (w.touches.items) |*t| w.link(t.b);
    _ = filled(&w.seen, w.bodies.items.len, none);
    // Waking a sleeping island can extend the list as we go.
    var k: usize = 0;
    while (k < w.awake.items.len) : (k += 1) w.meetNeighbours(k);
}
fn link(w: *World, b: usize) void {
    w.next_touch.append(allocator, w.first_touch.items[b]) catch @trap();
    w.first_touch.items[b] = w.next_touch.items.len - 1;
}
fn findTouch(w: *const World, a: usize, b: usize) ?usize {
    var i = w.first_touch.items[b];
    while (i != none) : (i = w.next_touch.items[i]) {
        if (w.touches.items[i].a == a) return i;
    }
    return null;
}
fn meetNeighbours(w: *World, k: usize) void {
    const i = w.awake.items[k];
    const seen = w.seen.items;
    seen[i] = k;
    for (w.link_parts.items[w.links.items[i]..w.links.items[i + 1]]) |partner| seen[partner] = k;
    const bi = w.aabb.items[i];
    var found: shapes.Manifold = undefined;
    if (seen[0] != k and shapes.ground(&w.bodies.items[i], bi, w.motion.items[i].v, &found))
        solver.touch(w, 0, i, w.findTouch(0, i), &found);
    var it = Cells.in(bi);
    while (it.next()) |c| {
        for (w.cell_parts.items[w.cells.items[c]..w.cells.items[c + 1]]) |j| {
            if (seen[j] == k) continue;
            seen[j] = k;
            if (w.rank.items[j] < k or !bi.near(w.aabb.items[j])) continue;
            const a = @min(i, j);
            const b = @max(i, j);
            const old = w.findTouch(a, b);
            const hint = if (old) |t| w.touches.items[t].axis else null;
            const approach = w.motion.items[b].v.sub(w.motion.items[a].v).mul(dt);
            if (!shapes.collide(&w.bodies.items[a], &w.bodies.items[b], approach, hint, &found)) continue;
            w.wake(j);
            solver.touch(w, a, b, old, &found);
        }
    }
}
pub fn ray(w: *World, from: Vec3, to: Vec3) ?Vec3 {
    w.buildGrid();
    var nearest: f32 = 2;
    const travel = to.sub(from);
    if (from.y >= 0 and to.y < 0) {
        const t = from.y / (from.y - to.y);
        const p = from.add(travel.mul(t));
        if (@abs(p.x) <= 150 and @abs(p.z) <= 150) nearest = t;
    }
    if (travel.length() > 10) {
        for (w.bodies.items[1..]) |*b| {
            if (b.live) nearest = @min(nearest, shapes.meet(b, from, to));
        }
    } else {
        const low = vec(@min(from.x, to.x), @min(from.y, to.y), @min(from.z, to.z));
        const high = vec(@max(from.x, to.x), @max(from.y, to.y), @max(from.z, to.z));
        var it = Cells.in(.{ .low = low, .high = high });
        while (it.next()) |c| {
            for (w.cell_parts.items[w.cells.items[c]..w.cells.items[c + 1]]) |i|
                nearest = @min(nearest, shapes.meet(&w.bodies.items[i], from, to));
        }
    }
    return if (nearest > 1) null else from.add(travel.mul(nearest));
}

// Recover all contacts with the rest of the island when one part wakes.
fn wake(w: *World, i: usize) void {
    if (w.bodies.items[i].awake or !w.bodies.items[i].live) return;
    const island = w.bodies.items[i].island;
    for ([_]*List(usize){ &w.rank, &w.first_touch }) |list| {
        const old = list.items.len;
        list.resize(allocator, w.bodies.items.len) catch @trap();
        @memset(list.items[old..], none);
    }
    for (w.bodies.items[1..], 1..) |*b, k| {
        if (!b.live or b.awake or b.island != island) continue;
        b.awake = true;
        b.still = 0;
        w.rank.items[k] = w.awake.items.len;
        w.awake.append(allocator, k) catch @trap();
    }
    var n: usize = 0;
    for (w.resting.items) |*t| {
        if (w.bodies.items[t.b].awake) {
            w.touches.append(allocator, t.*) catch @trap();
            w.link(t.b);
        } else {
            w.resting.items[n] = t.*;
            n += 1;
        }
    }
    w.resting.items.len = n;
}
fn root(w: *World, index: usize) usize {
    const p = w.parent.items;
    var i = index;
    while (p[i] != i) {
        p[i] = p[p[i]];
        i = p[i];
    }
    return i;
}
fn unite(w: *World, i: usize, j: usize) void {
    if (i == 0) return;
    const a = w.root(i);
    const b = w.root(j);
    w.parent.items[@max(a, b)] = @min(a, b);
}
fn sleep(w: *World) void {
    for (w.awake.items) |i| {
        if (w.bodies.items[i].still >= 0.5) break;
    } else return;
    w.parent.resize(allocator, w.bodies.items.len) catch @trap();
    for (w.awake.items) |i| w.parent.items[i] = i;
    for (w.contacts.items) |*c| w.unite(c.a, c.b);
    for (w.joints.items) |*j| {
        if (w.bodies.items[j.b].awake) w.unite(j.a, j.b);
    }
    for (w.awake.items) |i| {
        const r = &w.bodies.items[w.root(i)];
        r.still = @min(r.still, w.bodies.items[i].still);
    }
    for (w.awake.items) |i| {
        const r = w.root(i);
        if (w.bodies.items[r].still < 0.5) continue;
        w.bodies.items[i].awake = false;
        w.bodies.items[i].island = r;
        w.motion.items[i] = .{};
    }
    var n: usize = 0;
    for (w.touches.items) |*t| {
        if (!w.bodies.items[t.b].awake) {
            w.resting.append(allocator, t.*) catch @trap();
        } else {
            w.touches.items[n] = t.*;
            n += 1;
        }
    }
    w.touches.items.len = n;
}
