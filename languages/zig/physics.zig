//! Physics exports and record formats from ../CONTRACT.md.
const std = @import("std");
const World = @import("physics/world.zig");
const math = @import("math.zig");
const vec = math.Vec3.init;
const allocator = std.heap.wasm_allocator;
const limit = 256;

extern "env" fn phys_out(ptr: [*]const f32, len: usize) void;

const Physics = struct {
    world: World = .{},
    out: std.ArrayListUnmanaged(f32) = .empty,

    fn buffer(p: *Physics, size: usize) []f32 {
        p.out.resize(allocator, size) catch @trap();
        return p.out.items;
    }
    fn send(p: *Physics, size: usize, count: usize) usize {
        phys_out(p.out.items.ptr, size);
        return count;
    }
};
fn at(h: u64) *Physics {
    return @ptrFromInt(@as(usize, @intCast(h)));
}
// Slot -1 is the ground at index 0.
fn body(id: i32) usize {
    return @intCast(id + 1);
}
fn slot(i: usize) f32 {
    return @as(f32, @floatFromInt(i)) - 1;
}

export fn phys_new() u64 {
    const p = allocator.create(Physics) catch @trap();
    p.* = .{};
    p.world.reset();
    return @intFromPtr(p);
}
export fn phys_reset(h: u64) void {
    at(h).world.reset();
}
export fn phys_hold(h: u64, on: i32) void {
    at(h).world.held = on != 0;
}
export fn phys_box(h: u64, x: f32, y: f32, z: f32, qx: f32, qy: f32, qz: f32, qw: f32, hx: f32, hy: f32, hz: f32, density: f32, friction: f32, strength: f32) i32 {
    const id = at(h).world.add(.{ .at = vec(x, y, z), .turn = math.Quat.init(qx, qy, qz, qw), .half = vec(hx, hy, hz), .friction = friction, .strength = strength }, density, .{});
    if (id < 0) @trap();
    return id;
}
export fn phys_chunk(h: u64, from: i32, ox: f32, oy: f32, oz: f32, hx: f32, hy: f32, hz: f32, density: f32, strength: f32, spall: f32) i32 {
    const w = &at(h).world;
    if (from < 0 or !w.live(body(from))) return -1;
    return w.addChunk(body(from), vec(ox, oy, oz), vec(hx, hy, hz), density, strength, spall);
}
export fn phys_transfer_joints(h: u64, parent: i32, child0: i32, child1: i32, axis: usize, split: f32) void {
    const w = &at(h).world;
    if (parent >= 0 and w.live(body(parent))) w.transfer(body(parent), body(@max(child0, -1)), body(@max(child1, -1)), axis, split);
}
export fn phys_ball(h: u64, x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, radius: f32, density: f32, bounce: f32) i32 {
    return at(h).world.add(.{ .at = vec(x, y, z), .half = vec(radius, radius, radius), .ball = true, .bounce = bounce }, density, vec(vx, vy, vz));
}
export fn phys_remove(h: u64, id: i32) void {
    const w = &at(h).world;
    if (id >= 0 and w.live(body(id))) w.remove(body(id));
}
export fn phys_weld(h: u64, a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, turn: f32) void {
    at(h).world.join(body(a), body(b), vec(x, y, z), force, torque, turn, 0, -1);
}
export fn phys_limb(h: u64, a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, bend: f32, figure: i32) void {
    at(h).world.join(body(a), body(b), vec(x, y, z), force, torque, 0, bend, figure);
}
export fn phys_blast(h: u64, x: f32, y: f32, z: f32, radius: f32, impulse: f32) void {
    at(h).world.blast(vec(x, y, z), radius, impulse);
}
export fn phys_step(h: u64) void {
    at(h).world.step();
}
export fn phys_awake(h: u64) usize {
    var count: usize = 0;
    for (at(h).world.bodies.items) |*b| count += @intFromBool(b.awake);
    return count;
}
export fn phys_broken(h: u64) usize {
    return at(h).world.broken;
}

export fn phys_hits(h: u64) usize {
    const p = at(h);
    const out = p.buffer(limit * 6);
    var n: usize = 0;
    for (p.world.meetings.items) |m| {
        const first = p.world.bodies.items[m.a].ball;
        if (first == p.world.bodies.items[m.b].ball) continue;
        out[n * 6 ..][0..6].* = .{ m.place.x, m.place.y, m.place.z, m.speed, slot(if (first) m.a else m.b), if (m.a == 0) 0 else 1 };
        n += 1;
        if (n == limit) break;
    }
    return p.send(n * 6, n);
}

export fn phys_knocks(h: u64, count: usize) usize {
    const p = at(h);
    const max = @min(count, limit);
    const out = p.buffer(max * 6);
    // Keep only the requested loudest knocks in stable descending order.
    var n: usize = 0;
    for (p.world.meetings.items) |m| {
        const a = &p.world.bodies.items[m.a];
        const b = &p.world.bodies.items[m.b];
        if (!b.live) continue;
        const mass = if (m.a == 0 or !a.live) b.mass else b.mass * a.mass / (b.mass + a.mass);
        const energy = 0.5 * mass * m.speed * m.speed;
        var i = n;
        while (i > 0 and out[(i - 1) * 6 + 3] < energy) i -= 1;
        if (i == max) continue;
        n = @min(n + 1, max);
        std.mem.copyBackwards(f32, out[(i + 1) * 6 .. n * 6], out[i * 6 .. (n - 1) * 6]);
        out[i * 6 ..][0..6].* = .{ m.place.x, m.place.y, m.place.z, energy, slot(m.b), slot(m.a) };
    }
    return p.send(n * 6, n);
}

export fn phys_snapped(h: u64) usize {
    const p = at(h);
    const point = p.world.snapped_at;
    p.buffer(3)[0..3].* = .{ point.x, point.y, point.z };
    return p.send(3, p.world.snapped);
}
export fn phys_crushed(h: u64) usize {
    const p = at(h);
    if (p.world.held) return 0;
    const out = p.buffer(limit * 3);
    var n: usize = 0;
    for (p.world.bodies.items[1..], 1..) |*b, i| {
        if (!b.live or !b.awake or b.strength <= 0) continue;
        const health = @max(1 - b.fatigue, 0.05);
        const crush = (b.load / b.strength) / health;
        const flex = b.bend_stress / health;
        if (crush >= 1 or flex >= 1 or b.fatigue >= 1) {
            out[n * 3 ..][0..3].* = .{ slot(i), if (crush >= flex) b.peak_along else b.bend_along, if (crush >= flex) 1 else 0 };
            n += 1;
            if (n == limit) break;
        }
    }
    return p.send(n * 3, n);
}
export fn phys_poses(h: u64) usize {
    const p = at(h);
    const bodies = p.world.bodies.items[1..];
    const out = p.buffer(bodies.len * 7);
    for (bodies, 0..) |*b, i| out[i * 7 ..][0..7].* = .{ b.at.x, b.at.y, b.at.z, b.turn.x, b.turn.y, b.turn.z, b.turn.w };
    return p.send(out.len, bodies.len);
}
export fn phys_stress(h: u64) usize {
    const p = at(h);
    const bodies = p.world.bodies.items[1..];
    const out = p.buffer(bodies.len * 8);
    for (bodies, 0..) |*b, i| {
        const dst = out[i * 8 ..][0..8];
        if (!b.live) {
            @memset(dst, 0);
            continue;
        }
        const health = @max(1 - b.fatigue, 0.05);
        inline for (0..6) |k| dst[k] = @max(if (b.strength > 0) (b.face_load[k] / b.strength) / health else 0, b.face_strain[k]);
        dst[6] = if (b.strength > 0) b.bend_stress / health else 0;
        dst[7] = @max(b.joint_damage, b.fatigue);
    }
    return p.send(out.len, bodies.len);
}
export fn phys_ray(h: u64, ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32) usize {
    const p = at(h);
    const point = p.world.ray(vec(ax, ay, az), vec(bx, by, bz)) orelse return 0;
    p.buffer(3)[0..3].* = .{ point.x, point.y, point.z };
    return p.send(3, 1);
}
