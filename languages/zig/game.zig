// WebAssembly entry points. A handle owns all persistent and scratch state.
const std = @import("std");
const Game = @import("game/rules.zig");
const io = @import("game/io.zig");
const vec = @import("math.zig").Vec3.init;

fn game(h: u64) *Game {
    return @ptrFromInt(@as(usize, @intCast(h)));
}

export fn game_new() u64 {
    const g = std.heap.wasm_allocator.create(Game) catch @trap();
    g.* = .{};
    return @intFromPtr(g);
}

export fn game_start(h: u64, level: u32, free: u32) void {
    game(h).start(std.meta.intToEnum(Game.Level, level) catch .siege, free != 0);
}

export fn game_rules(h: u64) void {
    game(h).tick();
}
export fn game_draw(h: u64, stress: u32) void {
    @import("game/draw.zig").draw(game(h), stress != 0);
}
export fn game_turn(h: u64, dx: f32, dy: f32) void {
    game(h).turn(dx, dy);
}
export fn game_jump(h: u64, toggle: u32) void {
    game(h).jump(toggle != 0);
}
export fn game_move(h: u64, forward: f32, right: f32, up: f32) void {
    game(h).move(forward, right, up);
}
export fn game_aim_at(h: u64, x: f32, y: f32, z: f32) void {
    game(h).aimAt(vec(x, y, z));
}
export fn game_pick(h: u64, shot: u32) void {
    const g = game(h);
    g.picked = std.meta.intToEnum(Game.Shot, shot) catch .iron;
    g.moveRing();
}
export fn game_fire(h: u64) u32 {
    return @intFromBool(game(h).fire());
}

export fn game_read(h: u64, what: u32) f32 {
    const g = game(h);
    return switch (what) {
        0 => @floatFromInt(@intFromEnum(g.phase)),
        1 => g.score,
        2 => if (g.score >= 0.85) 3 else if (g.score >= 0.7) 2 else if (g.score >= 0.5) 1 else 0,
        3 => @floatFromInt(g.shots_left),
        4 => @floatFromInt(g.bombs_left),
        5 => @floatFromInt(g.reload),
        6 => blk: {
            var n: usize = 0;
            for (g.parts.items) |p| n += @intFromBool(p.live);
            break :blk @floatFromInt(n);
        },
        7 => @floatFromInt(io.phys_awake()),
        8 => @floatFromInt(io.phys_broken()),
        9 => @floatFromInt(g.cracked),
        10 => g.ring.x,
        11 => g.ring.y,
        12 => g.ring.z,
        13 => @floatFromInt(g.dummies.items.len),
        14 => blk: {
            var n: usize = 0;
            for (g.dummies.items) |d| n += @intFromBool(d.down);
            break :blk @floatFromInt(n);
        },
        15 => g.eye.x,
        16 => g.eye.y,
        17 => g.eye.z,
        18 => g.yaw,
        19 => g.pitch,
        20 => if (g.flying) 1 else 0,
        else => 0,
    };
}
