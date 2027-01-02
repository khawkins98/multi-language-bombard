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

const max_weapon = 32;

fn weapon(g: *const Game, out: []io.Thing) usize {
    const d = g.direction();
    var mount = g.base();
    mount.y += g.step_offset;
    const base = mount.sub(d.mul(g.kick * 0.5));
    const cy = cos(-g.yaw * 0.5);
    const sy = sin(-g.yaw * 0.5);
    const cp = cos(g.pitch * 0.5);
    const sp = sin(g.pitch * 0.5);
    const q = quat(cy * sp, sy * cp, -sy * sp, cy * cp);
    const right = v(cos(g.yaw), 0, sin(g.yaw));
    const up = right.cross(d);
    const loaded = g.reload == 0 and g.shots_left > 0 and (g.picked != .bomb or g.bombs_left > 0);
    const count = io.gfx_weapon(@intFromEnum(g.picked), @intFromBool(loaded), out.ptr, max_weapon);
    for (out[0..count]) |*part| {
        const p = part.at;
        part.at = base.add(right.mul(p.x)).add(up.mul(p.y)).add(d.mul(p.z));
        const s = part.turn.z;
        const c = part.turn.w;
        part.turn = quat(q.x * c + q.y * s, q.y * c - q.x * s, q.w * s + q.z * c, q.w * c - q.z * s);
    }
    const side = right.mul(0.55);
    const axle = v(base.x + d.x * 0.5, mount.y - 0.5, base.z + d.z * 0.5);
    const upright = quat(0, sy, 0, cy);
    const wheel = v(0.08, 0.6, 0.6);
    out[count] = thing(axle.add(side), upright, wheel, 0.4, true, .shot);
    out[count + 1] = thing(axle.sub(side), upright, wheel, 0.4, true, .shot);
    return count + 2;
}

pub fn draw(g: *Game, show_stress: bool) void {
    const alloc = std.heap.wasm_allocator;
    g.things.resize(alloc, 3 + max_weapon + g.parts.items.len) catch @trap();
    const things = g.things.items;
    things[0] = thing(v(0, -1, 0), .{}, v(150, 1, 150), 0.66, false, .ground);
    var n: usize = 1 + weapon(g, things[1..]);
    g.stress.resize(alloc, g.parts.items.len) catch @trap();
    io.phys_stress(g.stress.items.ptr, g.stress.items.len);
    for (g.parts.items, g.poses.items, g.stress.items) |part, pose, stress| {
        if (!part.live) continue;
        things[n] = thing(pose.at, pose.turn, part.half, part.shade, part.material == .shot, part.look);
        things[n].stress = if (show_stress) stress else .{ .damage = stress.damage };
        n += 1;
    }
    const eye = v(g.eye.x - sin(g.yaw) * (g.kick * 0.12), g.eye.y + g.step_offset + g.kick * 0.04, g.eye.z + cos(g.yaw) * (g.kick * 0.12));
    const look = g.pitch - 0.1;
    const c = cos(look);
    io.gfx_frame(things.ptr, n, &.{ .eye = eye, .direction = v(sin(g.yaw) * c, sin(look), -cos(g.yaw) * c) });
}
