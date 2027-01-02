const std = @import("std");
const math = @import("../math.zig");
const Vec3 = math.Vec3;
const v = Vec3.init;
const sin = math.sine;
const cos = math.cosine;
const io = @import("io.zig");
const levels = @import("levels.zig");
const List = std.ArrayListUnmanaged;
const alloc = std.heap.wasm_allocator;
const Game = @This();

pub const Level = enum { cottage, bridge, tower, siege, small, manor, great, roman, keep, castle, star };
pub const Shot = enum {
    iron,
    boulder,
    bomb,
    bouncy,
    grape,

    const Spec = struct { speed: f32, radius: f32, density: f32, bounce: f32 = 0, crack: f32 = 0, shade: f32, count: usize = 1 };
    pub fn spec(kind: Shot) Spec {
        return switch (kind) {
            .iron => .{ .speed = 45, .radius = 0.355, .density = 7000, .crack = 2, .shade = 0.16 },
            .boulder => .{ .speed = 35, .radius = 0.72, .density = 2600, .crack = 1.2, .shade = 0.5 },
            .bomb => .{ .speed = 35, .radius = 0.36, .density = 1000, .crack = 2.5, .shade = 0.3 },
            .bouncy => .{ .speed = 40, .radius = 0.5, .density = 1500, .bounce = 0.9, .shade = 0.7 },
            .grape => .{ .speed = 60, .radius = 0.09, .density = 7000, .shade = 0.16, .count = 40 },
        };
    }
};

pub const Material = enum {
    timber,
    stone,
    cart,
    cloth,
    brick,
    glass,
    rubble,
    dummy,
    shot,

    const Spec = struct { density: f32, friction: f32, strength: f32, shade: f32, look: io.Look };
    fn spec(m: Material) Spec {
        return switch (m) {
            .timber => .{ .density = 600, .friction = 0.5, .strength = 200000, .shade = 0.62, .look = .timber },
            .cloth => .{ .density = 80, .friction = 0.5, .strength = 5000, .shade = 0.9, .look = .cloth },
            .cart => .{ .density = 333, .friction = 0.6, .strength = 400000, .shade = 0.42, .look = .cart },
            .brick => .{ .density = 1800, .friction = 0.7, .strength = 150000, .shade = 0.7, .look = .brick },
            .glass => .{ .density = 1000, .friction = 0.4, .strength = 5000, .shade = 0.8, .look = .glass },
            .dummy => .{ .density = 900, .friction = 0.6, .strength = 40000, .shade = 0.75, .look = .dummy },
            .stone, .rubble, .shot => .{ .density = 2400, .friction = 0.7, .strength = 500000, .shade = 0.8, .look = .stone },
        };
    }
};
const Part = struct {
    half: Vec3,
    mass: f32 = 0,
    shade: f32,
    material: Material,
    look: io.Look,
    shot: Shot = .iron,
    live: bool = true,
    spent: bool = false,
    gen: u8 = 0,
};
const Fuse = struct { slot: usize, left: u32 = 90 };
const Dummy = struct { head: usize, height: f32 = 0, down: bool = false };

parts: List(Part) = .empty,
poses: List(io.Pose) = .empty,
fuses: List(Fuse) = .empty,
dummies: List(Dummy) = .empty,
things: List(io.Thing) = .empty,
stress: List(io.Stress) = .empty,
phase: enum { settling, playing, ending, finished } = .finished,
left: u32 = 0,
free_play: bool = false,
picked: Shot = .iron,
shots_left: u32 = 0,
bombs_left: u32 = 0,
reload: u32 = 0,
cracked: u32 = 0,
start_total: f32 = 0,
score: f32 = 0,
eye: Vec3 = v(0, 2.5, 30),
yaw: f32 = 0,
pitch: f32 = 0.06,
kick: f32 = 0,
step_offset: f32 = 0,
flying: bool = false,
vertical_speed: f32 = 0,
ring: Vec3 = .{},

pub fn start(g: *Game, level: Level, free: bool) void {
    io.phys_reset();
    io.phys_hold(1);
    // Keep the buffers across replays but reset all gameplay state except the shot.
    g.parts.clearRetainingCapacity();
    g.dummies.clearRetainingCapacity();
    g.fuses.clearRetainingCapacity();
    g.* = .{
        .parts = g.parts,
        .poses = g.poses,
        .fuses = g.fuses,
        .dummies = g.dummies,
        .things = g.things,
        .stress = g.stress,
        .phase = .settling,
        .left = 150,
        .free_play = free,
        .picked = g.picked,
        .bombs_left = 1,
        .shots_left = switch (level) {
            .bridge => 2,
            .cottage, .tower => 3,
            .small => 6,
            .siege, .manor => 8,
            .great => 12,
            .roman => 10,
            .keep => 6,
            .castle => 8,
            .star => 12,
        },
    };
    levels.build(g, level);
    g.readPoses();
    g.moveRing();
}

fn mass(half: Vec3, density: f32) f32 {
    return 8 * half.x * half.y * half.z * density;
}

pub fn add(g: *Game, at: Vec3, half: Vec3, material: Material) i32 {
    return g.addRotated(at, half, material, .{});
}
pub fn addRotated(g: *Game, at: Vec3, half: Vec3, material: Material, q: math.Quat) i32 {
    const m = material.spec();
    const slot = io.phys_box(at.x, at.y, at.z, q.x, q.y, q.z, q.w, half.x, half.y, half.z, m.density, m.friction, m.strength);
    const shade = m.shade + f(@as(usize, @intCast(slot)) * 37 % 11) * 0.012;
    g.append(.{ .half = half, .mass = if (material == .dummy) 0 else mass(half, m.density), .shade = shade, .material = material, .look = m.look });
    return slot;
}
fn append(g: *Game, p: Part) void {
    g.parts.append(alloc, p) catch @trap();
}
fn readPoses(g: *Game) void {
    g.poses.resize(alloc, g.parts.items.len) catch @trap();
    io.phys_poses(g.poses.items.ptr, g.poses.items.len);
}

fn f(i: usize) f32 {
    return @floatFromInt(i);
}

pub fn direction(g: *const Game) Vec3 {
    const c = cos(g.pitch);
    return v(sin(g.yaw) * c, sin(g.pitch), -cos(g.yaw) * c);
}
pub fn base(g: *const Game) Vec3 {
    const tilt = @min(g.pitch + 0.08, 0);
    const ahead = 2.4 * cos(tilt) + 1.4 * sin(tilt);
    const rise = 2.4 * sin(tilt) - 1.4 * cos(tilt);
    return v(g.eye.x + sin(g.yaw) * ahead, g.eye.y + rise, g.eye.z - cos(g.yaw) * ahead);
}
fn muzzle(g: *const Game) Vec3 {
    const tip = g.base().add(g.direction().mul(2.2));
    if (tip.y >= 0.8) return tip;
    return g.eye.add(tip.sub(g.eye).mul((g.eye.y - 0.8) / (g.eye.y - tip.y)));
}
pub fn flight(g: *const Game, time: f32) Vec3 {
    const p = g.muzzle().add(g.direction().mul(g.picked.spec().speed * time));
    return v(p.x, p.y - 5 * time * time, p.z);
}
pub fn moveRing(g: *Game) void {
    var from = g.muzzle();
    for (1..61) |i| {
        const to = g.flight(f(i) * 0.05);
        if (io.phys_ray(from.x, from.y, from.z, to.x, to.y, to.z, &g.ring) != 0) return;
        from = to;
    }
    g.ring = from;
}
pub fn turn(g: *Game, dx: f32, dy: f32) void {
    g.yaw += dx;
    while (g.yaw > 3.1415927) g.yaw -= 6.2831853;
    while (g.yaw < -3.1415927) g.yaw += 6.2831853;
    g.pitch = std.math.clamp(g.pitch + dy, -1.42, 1.52);
    g.moveRing();
}

// Clip a vertical line against the three pairs of faces of each live box.
// The projected foot radius also covers gaps between neighbouring planks.
const Column = struct {
    dx: f32,
    dz: f32,
    lo: f32,
    hi: f32,

    fn clip(line: *Column, a: f32, b: f32, c: f32, half: f32) bool {
        const offset = a * line.dx + c * line.dz;
        const extent = half + 0.28 * @sqrt(a * a + c * c);
        if (@abs(b) < 0.0001) return @abs(offset) <= extent;
        const centre = -offset / b;
        const reach = extent / @abs(b);
        line.lo = @max(line.lo, centre - reach);
        line.hi = @min(line.hi, centre + reach);
        return line.lo <= line.hi;
    }
};
const Clearance = struct { floor: f32 = 2.5, ceiling: f32 = 60 };

fn clearance(g: *const Game, x: f32, z: f32, rise: f32) Clearance {
    var room = Clearance{};
    for (g.parts.items, g.poses.items) |part, pose| {
        if (!part.live or part.mass == 0 or part.material == .cloth) continue;
        const h = part.half;
        const span = h.x + h.y + h.z + 0.5;
        var line = Column{ .dx = x - pose.at.x, .dz = z - pose.at.z, .lo = -span, .hi = span };
        if (@abs(line.dx) > span or @abs(line.dz) > span) continue;
        const q = pose.turn;
        const u, const j, const w, const t = .{ q.x, q.y, q.z, q.w };
        if (!line.clip(1 - 2 * (j * j + w * w), 2 * (u * j + t * w), 2 * (u * w - t * j), h.x) or
            !line.clip(2 * (u * j - t * w), 1 - 2 * (u * u + w * w), 2 * (j * w + t * u), h.y) or
            !line.clip(2 * (u * w + t * j), 2 * (j * w - t * u), 1 - 2 * (u * u + j * j), h.z)) continue;
        const top = pose.at.y + line.hi + 2.5;
        const bottom = pose.at.y + line.lo - 0.15;
        // Debris can land inside the player. Leave a vertical escape route.
        if (x == g.eye.x and z == g.eye.z and bottom < g.eye.y - 0.02 and top > g.eye.y + rise) continue;
        if (top <= g.eye.y + rise) room.floor = @max(room.floor, top) else room.ceiling = @min(room.ceiling, bottom);
    }
    return room;
}
fn grounded(g: *const Game) bool {
    return !g.flying and g.vertical_speed == 0 and
        (g.eye.y == 2.5 or g.clearance(g.eye.x, g.eye.z, 0.02).floor >= g.eye.y - 0.02);
}
fn vertical(g: *Game, target: f32) void {
    const room = g.clearance(g.eye.x, g.eye.z, 0.02);
    g.eye.y = std.math.clamp(target, room.floor, @max(room.floor, room.ceiling));
    if (g.eye.y != target) g.vertical_speed = 0;
}
fn walk(g: *Game, x: f32, z: f32, stairs: bool) void {
    if (x == g.eye.x and z == g.eye.z) return;
    const room = g.clearance(x, z, if (stairs) 0.43 else 0.02);
    const y = if (stairs and room.floor >= g.eye.y - 0.43) room.floor else @max(room.floor, g.eye.y);
    if (y > room.ceiling + 0.0001) return;
    g.step_offset = std.math.clamp(g.step_offset + (g.eye.y - y), -0.5, @min(0.5, room.ceiling - y));
    g.eye = v(x, y, z);
}

pub fn jump(g: *Game, toggle_flight: bool) void {
    if (toggle_flight) {
        g.flying = !g.flying;
        g.vertical_speed = 0;
    } else if (g.grounded()) {
        g.vertical_speed = 7;
    }
}
pub fn move(g: *Game, forward: f32, right: f32, up: f32) void {
    if (g.flying and up != 0) g.vertical(g.eye.y + std.math.clamp(up, -1, 1) * 0.2);
    const len = forward * forward + right * right;
    if (len == 0 and (!g.flying or up == 0)) return;
    const scale: f32 = if (len > 1) 1 / @sqrt(len) else 1;
    const step = 0.2 * scale;
    const fw = forward * step;
    const r = right * step;
    const sy = sin(g.yaw);
    const cy = cos(g.yaw);
    const stairs = g.grounded();
    g.walk(std.math.clamp(g.eye.x + sy * fw + cy * r, -60, 60), g.eye.z, stairs);
    g.walk(g.eye.x, std.math.clamp(g.eye.z - cy * fw + sy * r, -60, 60), stairs);
    g.moveRing();
}
pub fn aimAt(g: *Game, target: Vec3) void {
    const speed = g.picked.spec().speed;
    g.yaw = math.arctangent(target.x - g.eye.x, g.eye.z - target.z);
    if (@abs(g.pitch) > 0.75) g.pitch = 0.06;
    for (0..4) |_| {
        const d = target.sub(g.muzzle());
        const flat = @sqrt(d.x * d.x + d.z * d.z);
        const t = flat / (speed * cos(g.pitch));
        g.pitch = math.arctangent(d.y + 5 * t * t, flat);
    }
    g.moveRing();
}

pub fn fire(g: *Game) bool {
    if (g.phase != .playing or g.reload != 0 or g.shots_left == 0) return false;
    if (g.picked == .bomb and g.bombs_left == 0) return false;
    const s = g.picked.spec();
    const d = g.direction();
    const origin = g.muzzle();
    const right = d.cross(v(0, 1, 0)).unit();
    const up = right.cross(d);
    for (0..s.count) |i| {
        // A disc of grapeshot in a sunflower pattern, four layers deep.
        const angle = f(i) * 2.3999631;
        const radius = if (s.count == 1) 0 else @sqrt((f(i) + 0.5) / f(s.count));
        const side = right.mul(cos(angle) * radius).add(up.mul(sin(angle) * radius));
        const p = origin.add(side.mul(0.55)).add(d.mul(f(i % 4) * 0.25));
        const vel = d.mul(s.speed).add(side.mul(4));
        if (io.phys_ball(p.x, p.y, p.z, vel.x, vel.y, vel.z, s.radius, s.density, s.bounce) < 0) {
            if (i == 0) return false;
            break;
        }
        g.append(.{ .half = v(s.radius, s.radius, s.radius), .shade = s.shade, .material = .shot, .look = .shot, .shot = g.picked });
    }
    g.reload = 60;
    g.kick = 1;
    play(.fire, 1000000, origin);
    if (!g.free_play) {
        g.shots_left -= 1;
        if (g.picked == .bomb) g.bombs_left -= 1;
    }
    g.readPoses();
    return true;
}

// Damage. Copy the parent before adding fragments. Appending can move the parts list.
fn remove(g: *Game, slot: usize) void {
    io.phys_remove(@intCast(slot));
    g.parts.items[slot].live = false;
}

fn fragment(g: *Game, slot: usize, p: Part, offset: Vec3, half: Vec3, keep: bool, spall: f32) i32 {
    const m = p.material.spec();
    const child = io.phys_chunk(@intCast(slot), offset.x, offset.y, offset.z, half.x, half.y, half.z, m.density, if (keep) m.strength else 0, spall);
    if (child >= 0) g.append(.{ .half = half, .mass = mass(half, m.density), .shade = p.shade, .material = if (keep) p.material else .rubble, .look = p.look, .gen = if (keep) p.gen + 1 else 2 });
    return child;
}

fn split(g: *Game, slot: usize, nx: usize, ny: usize, nz: usize, spall: f32) void {
    const p = g.parts.items[slot];
    const half = v(p.half.x / f(nx), p.half.y / f(ny), p.half.z / f(nz));
    const small = half.mul(0.96);
    for (0..nx) |x| {
        for (0..ny) |y| {
            for (0..nz) |z| {
                const offset = v((f(2 * x + 1) - f(nx)) * half.x, (f(2 * y + 1) - f(ny)) * half.y, (f(2 * z + 1) - f(nz)) * half.z);
                _ = g.fragment(slot, p, offset, small, false, spall);
            }
        }
    }
    g.remove(slot);
}

// Break a beam at the point of highest stress, preserving its surviving joints.
fn splitAt(g: *Game, slot: usize, axis: usize, t: f32) void {
    const p = g.parts.items[slot];
    const h = p.half.comp(axis);
    const resplit = p.gen + 1 < 2 and g.parts.items.len < 10000;
    var children: [2]i32 = undefined;
    for (&children, [_]f32{ 1, -1 }) |*child, sign| {
        var offset = [_]f32{ 0, 0, 0 };
        var half = [_]f32{ p.half.x, p.half.y, p.half.z };
        offset[axis] = 0.5 * (t - sign) * h;
        half[axis] = 0.5 * (1 + sign * t) * h;
        const small = v(half[0], half[1], half[2]).mul(0.96);
        const keep = resplit and @max(small.x, small.y, small.z) >= 0.35;
        child.* = g.fragment(slot, p, v(offset[0], offset[1], offset[2]), small, keep, 0);
    }
    io.phys_transfer_joints(@intCast(slot), children[0], children[1], @intCast(axis), t * h);
    g.remove(slot);
}

fn crack(g: *Game, at: Vec3, radius: f32) void {
    const before = g.cracked;
    for (0..g.parts.items.len) |i| {
        const p = g.parts.items[i];
        if (!p.live or (p.material != .brick and p.material != .stone)) continue;
        const d = g.poses.items[i].at.sub(at);
        if (d.dot(d) > radius * radius) continue;
        if (p.material == .brick) {
            const wide = p.half.x > p.half.z;
            g.split(i, if (wide) 2 else 1, 1, if (wide) 1 else 2, 0);
        } else {
            for (0..4) |j| {
                const x: f32 = if (j % 2 == 0) -0.11 else 0.11;
                const y: f32 = if (j < 2) -0.11 else 0.11;
                if (io.phys_chunk(@intCast(i), x, y, 0, 0.1, 0.1, 0.1, 2400, 0, 0) >= 0)
                    g.append(.{ .half = v(0.1, 0.1, 0.1), .mass = 19.2, .shade = p.shade, .material = .rubble, .look = .stone, .gen = 2 });
            }
            g.remove(i);
        }
        g.cracked += 1;
    }
    if (g.cracked > before) play(.crack, 20000 * f(g.cracked - before), at);
}

fn takeHits(g: *Game) void {
    var hits: [256]io.Hit = undefined;
    for (hits[0..io.phys_hits(&hits, hits.len)]) |hit| {
        const slot: usize = @intFromFloat(hit.slot);
        const shot = &g.parts.items[slot];
        if (shot.material != .shot or shot.spent) continue;
        switch (shot.shot) {
            .bomb => {
                shot.spent = true;
                g.fuses.append(alloc, .{ .slot = slot }) catch @trap();
            },
            .iron, .boulder => {
                if (hit.solid == 0 or hit.speed < 10) continue;
                shot.spent = true;
                g.crack(hit.at, shot.shot.spec().crack);
            },
            .bouncy, .grape => {},
        }
    }
}

const Breaks = struct {
    count: usize = 0,
    last: usize = 0,
    fn record(b: *Breaks, slot: usize) void {
        b.count += 1;
        b.last = slot;
    }
    fn sound(b: Breaks, g: *Game, which: io.Sound, energy: f32) void {
        if (b.count > 0) play(which, energy * f(b.count), g.poses.items[b.last].at);
    }
};

fn takeCrushed(g: *Game) void {
    var crushed: [256]io.Crushed = undefined;
    var panes = Breaks{};
    var beams = Breaks{};
    var masonry = Breaks{};
    for (crushed[0..io.phys_crushed(&crushed, crushed.len)]) |c| {
        const slot: usize = @intFromFloat(c.slot);
        const p = g.parts.items[slot];
        if (!p.live) continue;
        const h = p.half;
        const axis: usize = if (h.x >= h.y and h.x >= h.z) 0 else if (h.y >= h.z) 1 else 2;
        switch (p.material) {
            .glass => {
                g.split(slot, if (h.x > h.z) 2 else 1, 3, if (h.x > h.z) 1 else 2, 0);
                panes.record(slot);
            },
            .brick, .stone => {
                if (c.mode > 0.5 and g.parts.items.len < 10000) {
                    const short: usize = if (h.x <= h.y and h.x <= h.z) 0 else if (h.y <= h.z) 1 else 2;
                    g.split(slot, if (short == 0) 1 else 2, if (short == 1) 1 else 2, if (short == 2) 1 else 2, 1.8);
                } else if (h.comp(axis) >= 0.2) {
                    g.splitAt(slot, axis, c.along);
                } else continue;
                g.cracked += 1;
                masonry.record(slot);
            },
            .timber => if (h.comp(axis) >= 0.35) {
                g.splitAt(slot, axis, c.along);
                beams.record(slot);
            },
            else => {},
        }
    }
    panes.sound(g, .glass, 3000);
    beams.sound(g, .snap, 5000);
    masonry.sound(g, .crack, 12000);
}

fn burnFuses(g: *Game) void {
    var keep: usize = 0;
    for (g.fuses.items) |*fuse| {
        fuse.left -= 1;
        if (fuse.left > 0) {
            g.fuses.items[keep] = fuse.*;
            keep += 1;
            continue;
        }
        const at = g.poses.items[fuse.slot].at;
        g.crack(at, Shot.bomb.spec().crack);
        io.phys_blast(at.x, at.y, at.z, 4, 4000);
        play(.blast, 5000000, at);
        g.remove(fuse.slot);
    }
    g.fuses.shrinkRetainingCapacity(keep);
}

fn play(sound: io.Sound, energy: f32, at: Vec3) void {
    io.snd_play(sound, energy, at.x, at.y, at.z);
}

fn knock(a: Part, b: Part) io.Sound {
    if ((a.material == .shot and a.shot == .bouncy) or (b.material == .shot and b.shot == .bouncy)) return .bounce;
    if (a.look == .glass or b.look == .glass) return .glass;
    if (a.look == .stone or a.look == .brick or b.look == .stone or b.look == .brick) return .stone;
    if (a.material == .timber or a.material == .cart or b.material == .timber or b.material == .cart) return .timber;
    return .ground;
}

fn sounds(g: *const Game) void {
    var knocks: [4]io.Knock = undefined;
    for (knocks[0..io.phys_knocks(&knocks, knocks.len)]) |k| {
        if (k.energy < 20) continue;
        const a = g.parts.items[@intFromFloat(k.a)];
        const b = if (k.b < 0) a else g.parts.items[@intFromFloat(k.b)];
        play(knock(a, b), k.energy, k.at);
    }
    var at: Vec3 = undefined;
    const snapped = io.phys_snapped(&at);
    if (snapped > 0) play(.snap, 5000 * f(snapped), at);
}

pub fn tick(g: *Game) void {
    g.readPoses();
    g.sounds();
    g.takeHits();
    g.takeCrushed();
    g.burnFuses();
    g.readPoses();
    if (!g.flying and (g.vertical_speed != 0 or g.eye.y > 2.5)) {
        g.vertical_speed -= 0.3;
        g.vertical(g.eye.y + g.vertical_speed / 60);
    }
    g.step_offset *= 0.7;
    g.kick *= 0.88;
    if (g.reload > 0) g.reload -= 1;
    // The score is the fraction of the original mass times height that has fallen.
    var total: f32 = 0;
    for (g.parts.items, g.poses.items) |p, pose| {
        if (p.live) total += p.mass * @max(pose.at.y, 0);
    }
    if (g.start_total > 0) g.score = std.math.clamp(1 - total / g.start_total, 0, 1);
    switch (g.phase) {
        .settling => {
            g.left -= 1;
            if (g.left == 0 or io.phys_awake() == 0) {
                io.phys_hold(0);
                g.start_total = total;
                for (g.dummies.items) |*dummy| dummy.height = g.poses.items[dummy.head].at.y;
                g.phase = .playing;
            }
        },
        .playing, .ending => {
            for (g.dummies.items) |*dummy| {
                if (g.poses.items[dummy.head].at.y < dummy.height - 0.6) dummy.down = true;
            }
            if (g.phase == .ending) {
                g.left -= 1;
                if (g.left == 0 or io.phys_awake() == 0) g.phase = .finished;
            } else if (g.shots_left == 0) {
                g.phase = .ending;
                g.left = 400;
            }
        },
        .finished => {},
    }
    g.moveRing();
}
