// Build a frame without changing the state used by the game rules.
const std = @import("std");
const Game = @import("rules.zig");
const io = @import("io.zig");
const math = @import("../math.zig");
const sin = math.sine;
const cos = math.cosine;
const v = math.Vec3.init;
const quat = math.Quat.init;

fn thing(at: math.Vec3, q: math.Quat, half: math.Vec3, shade: f32, ball: bool, look: io.Look) io.Thing {
    return .{ .at = at, .turn = q, .half = half, .shade = shade, .shape = if (ball) 1 else 0, .look = @floatFromInt(@intFromEnum(look)) };
}

fn cannon(g: *const Game, out: *[5]io.Thing) void {
    const d = g.direction();
    const mount = g.base();
    const base = mount.sub(d.mul(g.kick * 0.5));
    const cy = cos(-g.yaw * 0.5);
    const sy = sin(-g.yaw * 0.5);
    const cp = cos(g.pitch * 0.5);
    const sp = sin(g.pitch * 0.5);
    const q = quat(cy * sp, sy * cp, -sy * sp, cy * cp);
    const s: f32 = 0.3826834;
    const c: f32 = 0.9238795;
    const q45 = quat(q.x * c + q.y * s, q.y * c - q.x * s, q.w * s + q.z * c, q.w * c - q.z * s);
    const mid = base.add(d.mul(0.8));
    const barrel = v(0.17, 0.17, 1.1);
    out[0] = thing(mid, q, barrel, 0.24, false, .metal);
    out[1] = thing(mid, q45, barrel, 0.22, false, .metal);
    out[2] = thing(base.add(d.mul(-0.3)), q, v(0.24, 0.24, 0.24), 0.2, true, .shot);
    const side = v(cos(g.yaw), 0, sin(g.yaw)).mul(0.45);
    const axle = v(base.x + d.x * 0.5, mount.y - 0.5, base.z + d.z * 0.5);
    const upright = quat(0, sy, 0, cy);
    const wheel = v(0.08, 0.6, 0.6);
    out[3] = thing(axle.add(side), upright, wheel, 0.4, true, .shot);
    out[4] = thing(axle.sub(side), upright, wheel, 0.4, true, .shot);
}

pub fn draw(g: *Game, show_stress: bool) void {
    const alloc = std.heap.wasm_allocator;
    g.things.resize(alloc, 6 + g.parts.items.len) catch @trap();
    const things = g.things.items;
    things[0] = thing(v(0, -1, 0), .{}, v(150, 1, 150), 0.66, false, .ground);
    cannon(g, things[1..6]);
    g.stress.resize(alloc, g.parts.items.len) catch @trap();
    io.phys_stress(g.stress.items.ptr, g.stress.items.len);
    var n: usize = 6;
    for (g.parts.items, g.poses.items, g.stress.items) |part, pose, stress| {
        if (!part.live) continue;
        things[n] = thing(pose.at, pose.turn, part.half, part.shade, part.material == .shot, part.look);
        things[n].stress = if (show_stress) stress else .{ .damage = stress.damage };
        n += 1;
    }
    const eye = v(g.eye.x - sin(g.yaw) * (g.kick * 0.12), g.eye.y + g.kick * 0.04, g.eye.z + cos(g.yaw) * (g.kick * 0.12));
    const look = g.pitch - 0.1;
    const c = cos(look);
    io.gfx_frame(things.ptr, n, &.{ .eye = eye, .direction = v(sin(g.yaw) * c, sin(look), -cos(g.yaw) * c) });
}
