// Buildings share a small set of joints. Pins can turn as the walls settle.
const Game = @import("rules.zig");
const io = @import("io.zig");
const math = @import("../math.zig");
const Vec3 = math.Vec3;
const v = Vec3.init;
const ground = -1;
const nothing = -2;

fn f(i: usize) f32 {
    return @floatFromInt(i);
}
fn join(a: i32, b: i32, at: Vec3) void {
    io.phys_weld(a, b, at.x, at.y, at.z, 60000, 12000, 0);
}
fn pin(a: i32, b: i32, at: Vec3) void {
    io.phys_weld(a, b, at.x, at.y, at.z, 60000, 12000, 2);
}
fn nail(a: i32, b: i32, at: Vec3) void {
    io.phys_weld(a, b, at.x, at.y, at.z, 9000, 400, 2);
}

fn post(g: *Game, x: f32, z: f32, h: f32, r: f32) i32 {
    const half = v(r, h * 0.25, r);
    const low = g.add(v(x, h * 0.25, z), half, .timber);
    const high = g.add(v(x, h * 0.75, z), half, .timber);
    join(ground, low, v(x, 0, z));
    join(low, high, v(x, h * 0.5, z));
    return high;
}

fn tower(g: *Game, x: f32, z: f32, rows: usize) void {
    const along_x = v(0.5, 0.25, 0.25);
    const along_z = v(0.25, 0.25, 0.5);
    for (0..rows) |r| {
        const y = 0.25 + f(r) * 0.5;
        const shift: f32 = if (r % 2 == 1) 0.5 else 0;
        // The nine-course gate towers have two brick bands and a crenellated top.
        const material: Game.Material = if (rows == 9 and (r == 2 or r == 6)) .brick else .stone;
        for (0..4) |i| {
            if (rows == 9 and r == 8 and i % 2 == 1) continue;
            const a = -1.75 + f(i) + shift;
            _ = g.add(v(x + a, y, z - 2), along_x, material);
            _ = g.add(v(x + 2, y, z + a), along_z, material);
            _ = g.add(v(x - a, y, z + 2), along_x, material);
            _ = g.add(v(x - 2, y, z - a), along_z, material);
        }
    }
}

fn bridge(g: *Game, x: f32, z: f32) void {
    const h: f32 = 5;
    const r: f32 = 0.15;
    const spans = 5;
    const x0 = x - spans * 2;
    var last = [_]i32{ ground, ground };
    for (0..spans + 1) |i| {
        const px = x0 + f(i) * 4;
        const tops = [_]i32{ post(g, px, z - 1, h, r), post(g, px, z + 1, h, r) };
        const brace = g.add(v(px, 3.1, z), v(0.09, r, 1 - r), .timber);
        join(brace, tops[0], v(px, 3.1, z - 1 + r));
        join(brace, tops[1], v(px, 3.1, z + 1 - r));
        for (tops, 0..) |top, k| {
            const bz = if (k == 0) z - 1 else z + 1;
            if (i == spans) {
                join(last[k], top, v(px, h, bz));
                continue;
            }
            const first = g.add(v(px + 1, h + r, bz), v(1, r, r), .timber);
            join(top, first, v(px, h, bz));
            if (i > 0) join(last[k], first, v(px, h + r, bz));
            const second = g.add(v(px + 3, h + r, bz), v(1, r, r), .timber);
            join(first, second, v(px + 2, h + r, bz));
            last[k] = second;
        }
    }
    for (0..spans * 8) |i| _ = g.add(v(x0 + 0.25 + f(i) * 0.5, h + 2 * r + 0.05, z), v(0.24, 0.05, 1.2), .timber);
    _ = g.add(v(x, h + 2 * r + 0.6, z), v(1, 0.5, 0.6), .cart);
}

fn cottage(g: *Game) void {
    const h: f32 = 2.6;
    const r: f32 = 0.12;
    const eave = h + 2 * r;
    const rise: f32 = 1.4;
    var posts: [2][3]i32 = undefined;
    var beams: [2][2]i32 = undefined;
    var ridge: [2]i32 = undefined;
    for (0..2) |side| {
        const wz: f32 = if (side == 0) -2 else 2;
        for (0..3) |i| posts[side][i] = post(g, -2.5 + f(i) * 2.5, wz, h, r);
        for (0..2) |i| {
            const bx = -1.25 + f(i) * 2.5;
            const left = posts[side][i];
            const right = posts[side][i + 1];
            const beam = g.add(v(bx, h + r, wz), v(1.25, r, r), .timber);
            join(left, beam, v(bx - 1.25, h, wz));
            join(right, beam, v(bx + 1.25, h, wz));
            beams[side][i] = beam;
            for (0..10) |b| {
                if (side == 1 and i == 0 and b < 8) continue; // Doorway
                const y = 0.13 + f(b) * 0.255;
                const board = g.add(v(bx, y, wz), v(1.12, 0.12, 0.03), .timber);
                nail(left, board, v(bx - 1.12, y, wz));
                nail(right, board, v(bx + 1.12, y, wz));
            }
        }
    }
    for (0..3) |end| {
        const ex = -2.5 + f(end) * 2.5;
        const tie = g.add(v(ex, h + r, 0), v(r, r, 1.88), .timber);
        join(posts[0][end], tie, v(ex, h, -1.88));
        join(posts[1][end], tie, v(ex, h, 1.88));
        const king = g.add(v(ex, eave + rise * 0.5 - 0.1, 0), v(0.08, rise * 0.5 - 0.1, 0.08), .timber);
        join(tie, king, v(ex, eave, 0));
        if (end > 0) {
            const beam = g.add(v(ex - 1.25, eave + rise - 0.1, 0), v(1.25, 0.1, 0.1), .timber);
            join(king, beam, v(ex, eave + rise - 0.2, 0));
            ridge[end - 1] = beam;
        }
    }
    join(ridge[0], ridge[1], v(0, eave + rise - 0.1, 0));
    const slope = math.arctangent(rise, 2);
    const run = math.cosine(slope) * 1.3;
    const drop = math.sine(slope) * 1.3;
    for (0..10) |i| {
        const bx = -2.25 + f(i) * 0.5;
        const half = i / 5;
        for ([_]f32{ -1, 1 }, 0..) |s, side| {
            const q = math.Quat.init(math.sine(s * slope * 0.5), 0, 0, math.cosine(slope * 0.5));
            const board = g.addRotated(v(bx, eave + rise + 0.09 - drop, s * run), v(0.24, 0.03, 1.25), .timber, q);
            nail(ridge[half], board, v(bx, eave + rise, 0));
            nail(beams[side][half], board, v(bx, eave, s * 2));
        }
    }
}

const bay_width: f32 = 3;
const column: f32 = 0.3;
const thickness: f32 = 0.15;
const cols = 10;

// The uppermost part in each half-brick column supports the next course.
const Wall = struct {
    from: Vec3,
    along_x: bool,
    columns: usize,
    door: ?usize = null,
    top: [8 * cols]i32 = @splat(ground), // Great manor spans eight bays.

    fn at(w: *const Wall, along: f32, y: f32) Vec3 {
        return if (w.along_x) v(w.from.x + along, y, w.from.z) else v(w.from.x, y, w.from.z + along);
    }

    fn gap(w: *const Wall, c: usize, course: usize, ground_floor: bool) enum { none, opening, lintel } {
        const pos = c % cols;
        const door = ground_floor and c / cols == w.door;
        const first: usize = if (door) 0 else 3;
        const beam: usize = if (door) 6 else 7;
        if (course >= first and course < beam and pos >= 3 and pos < 7) return .opening;
        if (course == beam and pos >= 2 and pos < 8) return .lintel;
        return .none;
    }

    fn lay(w: *Wall, g: *Game, first: usize, n: usize, y: f32, material: Game.Material) void {
        const half = f(n) * column * 0.5;
        const across: f32 = if (material == .glass) 0.03 else thickness;
        const up: f32 = if (material == .glass) 0.57 else thickness;
        const force: f32 = switch (material) {
            .timber => 150000,
            .brick => 90000,
            .glass => 3000,
            else => unreachable,
        };
        const torque: f32 = switch (material) {
            .timber => 30000,
            .brick => 9000,
            .glass => 600,
            else => unreachable,
        };
        const size = if (w.along_x) v(half - 0.005, up, across) else v(across, up, half - 0.005);
        const slot = g.add(w.at(f(first) * column + half, y), size, material);
        var last: i32 = nothing;
        for (first..first + n) |c| {
            const below = w.top[c];
            if (below != last and below != nothing) {
                const p = w.at((f(c) + 0.5) * column, y - up);
                io.phys_weld(below, slot, p.x, p.y, p.z, force, torque, 0);
            }
            last = below;
            w.top[c] = slot;
        }
    }

    fn raise(w: *Wall, g: *Game, base: f32) void {
        for (0..9) |course| {
            const y = base + (f(course) + 0.5) * column;
            var c: usize = 0;
            while (c < w.columns) {
                switch (w.gap(c, course, base == 0)) {
                    .opening => {
                        if (course == 3 and w.gap(c, 0, base == 0) == .none) {
                            w.lay(g, c, 2, base + 0.9 + 0.57, .glass);
                            w.lay(g, c + 2, 2, base + 0.9 + 0.57, .glass);
                        }
                        @memset(w.top[c .. c + 4], nothing);
                        c += 4;
                    },
                    .lintel => {
                        w.lay(g, c, 6, y, .timber);
                        c += 6;
                    },
                    .none => {
                        const whole = (c + course) % 2 == 0 and c + 1 < w.columns and w.gap(c + 1, course, base == 0) == .none;
                        const n: usize = if (whole) 2 else 1;
                        w.lay(g, c, n, y, .brick);
                        c += n;
                    },
                }
            }
        }
        var c: usize = 0;
        while (c < w.columns) : (c += cols) w.lay(g, c, @min(cols, w.columns - c), base + 2.85, .timber);
    }
};

const Figure = struct {
    g: *Game,
    feet: Vec3,
    fn part(self: Figure, x: f32, y: f32, half: Vec3) i32 {
        return self.g.add(self.feet.add(v(x, y, 0)), half, .dummy);
    }
    fn limb(self: Figure, a: i32, b: i32, x: f32, y: f32, bend: f32) void {
        io.phys_limb(a, b, self.feet.x + x, self.feet.y + y, self.feet.z, 5000, 250, bend, @intCast(self.g.dummies.items.len));
    }
};

fn dummy(g: *Game, feet: Vec3) void {
    const d = Figure{ .g = g, .feet = feet };
    const pelvis = d.part(0, 0.95, v(0.16, 0.085, 0.1));
    const torso = d.part(0, 1.3, v(0.18, 0.26, 0.11));
    const head = d.part(0, 1.7, v(0.09, 0.12, 0.1));
    d.limb(pelvis, torso, 0, 1.037, 0.6);
    d.limb(torso, head, 0, 1.57, 0.7);
    for ([_]f32{ -1, 1 }) |s| {
        const shin = d.part(s * 0.09, 0.22, v(0.06, 0.22, 0.11));
        const thigh = d.part(s * 0.09, 0.655, v(0.065, 0.205, 0.075));
        const arm = d.part(s * 0.245, 1.4, v(0.05, 0.155, 0.055));
        const forearm = d.part(s * 0.245, 1.08, v(0.045, 0.155, 0.05));
        d.limb(thigh, shin, s * 0.09, 0.445, 1.6);
        d.limb(pelvis, thigh, s * 0.09, 0.865, 1.4);
        d.limb(torso, arm, s * 0.21, 1.5, 2);
        d.limb(arm, forearm, s * 0.245, 1.24, 1.8);
    }
    g.dummies.append(@import("std").heap.wasm_allocator, .{ .head = @intCast(head) }) catch @trap();
}

// Walls and girders support the floor above. The front stays at z = 2.
fn manor(g: *Game, wide: usize, deep: usize, storeys: usize, dummies: usize) void {
    const w = f(wide) * bay_width * 0.5;
    const d = f(deep) * bay_width * 0.5;
    const z = 2 - d;
    const inside_x = w - 2 * thickness;
    const inside_z = d - 2 * thickness;
    const long = wide * cols;
    const short = deep * cols - 2;
    var back = Wall{ .from = v(-w, 0, z - d + thickness), .along_x = true, .columns = long };
    var front = Wall{ .from = v(-w, 0, z + d - thickness), .along_x = true, .columns = long, .door = wide / 2 };
    var left = Wall{ .from = v(-w + thickness, 0, z - inside_z), .along_x = false, .columns = short };
    var right = Wall{ .from = v(w - thickness, 0, z - inside_z), .along_x = false, .columns = short };
    const walls = [_]*Wall{ &back, &front, &left, &right };
    var girders: [4][8]i32 = undefined;
    for (0..storeys) |storey| {
        const base = f(storey) * bay_width;
        const beam = base + 2.85;
        const floor = base + bay_width;
        for (walls) |side| side.raise(g, base);
        for (walls[2..], [_]usize{ 0, long - 1 }) |side, end| {
            pin(back.top[end], side.top[0], v(side.from.x, beam, z - inside_z));
            pin(front.top[end], side.top[short - 1], v(side.from.x, beam, z + inside_z));
        }
        for (1..deep) |row| {
            const gz = z - d + f(row) * bay_width;
            const col = row * cols - 1;
            var before: i32 = nothing;
            for (0..wide) |bay| {
                const x0 = @max(-inside_x, -w + f(bay) * bay_width);
                const x1 = @min(inside_x, -w + f(bay + 1) * bay_width);
                const slot = g.add(v((x0 + x1) * 0.5, beam, gz), v((x1 - x0) * 0.5 - 0.005, 0.15, 0.12), .timber);
                if (bay == 0) {
                    pin(left.top[col], slot, v(x0, beam, gz));
                } else {
                    const foot = if (storey == 0) 0 else base + 0.08;
                    const half = (base + 2.7 - foot) * 0.5;
                    const pillar = g.add(v(x0, foot + half, gz), v(0.12, half, 0.12), .timber);
                    pin(if (storey == 0) ground else girders[row][bay], pillar, v(x0, base, gz));
                    pin(pillar, before, v(x0, base + 2.7, gz));
                    pin(pillar, slot, v(x0, base + 2.7, gz));
                }
                if (bay == wide - 1) pin(right.top[col], slot, v(x1, beam, gz));
                before = slot;
                girders[row][bay] = slot;
            }
        }
        const boards: usize = @intFromFloat(inside_x * 4);
        for (0..deep) |row| {
            const z0 = if (row == 0) z - inside_z else z - d + f(row) * bay_width;
            const z1 = if (row == deep - 1) z + inside_z else z - d + f(row + 1) * bay_width;
            const middle = (z0 + z1) * 0.5;
            const side_col: usize = @intFromFloat((middle - z + inside_z) / column);
            var last = left.top[side_col];
            for (0..boards) |i| {
                const x = -inside_x + (f(i) + 0.5) * 0.5;
                const bay = @min(@as(usize, @intFromFloat((x + w) / bay_width)), wide - 1);
                const col: usize = @intFromFloat((x + w) / column);
                const slot = g.add(v(x, floor + 0.04, middle), v(0.24, 0.04, (z1 - z0) * 0.5 - 0.005), .timber);
                nail(if (row == 0) back.top[col] else girders[row][bay], slot, v(x, floor, z0));
                nail(if (row == deep - 1) front.top[col] else girders[row + 1][bay], slot, v(x, floor, z1));
                nail(last, slot, v(x - 0.25, floor, middle));
                last = slot;
            }
            nail(right.top[side_col], last, v(inside_x, floor, middle));
        }
    }

    const roof = f(storeys) * bay_width;
    for (walls) |side| {
        for ([_]usize{ 2, 4 }, 0..) |stride, course| {
            var c: usize = 0;
            while (c + 1 < side.columns) : (c += stride) side.lay(g, c, 2, roof + (f(course) + 0.5) * column, .brick);
        }
    }

    for (0..dummies) |i| {
        const along = i / 3 * 2 % wide + i / 3 * 2 / wide % 2;
        const bay = -w + (f(along) + 0.5) * bay_width;
        dummy(g, switch (i % 3) {
            0 => v(-w + f((along * cols + 4) / 4 * 4 + 3) * column, roof + column, front.from.z),
            1 => v(bay + 0.6, 0, 3.2 + f(i % 2)),
            else => v(bay, bay_width + 0.08, z + inside_z - 0.6),
        });
    }
}

pub fn build(g: *Game, level: Game.Level) void {
    switch (level) {
        .cottage => cottage(g),
        .bridge => bridge(g, 0, -2),
        .tower => tower(g, 0, 0, 20),
        .siege => {
            tower(g, -7, 0, 20);
            bridge(g, 9, -2);
            tower(g, -14, -8, 20);
            tower(g, -1, -12, 20);
            tower(g, 7, -14, 20);
            tower(g, -21, 0, 20);
        },
        .small => manor(g, 4, 2, 2, 6),
        .manor => manor(g, 6, 3, 3, 12),
        .great => manor(g, 8, 4, 4, 20),
        .roman, .keep, .castle, .star => fort(g, level),
    }
}

// Alternate half stones at the ends. Narrow pairs of stones leave an
// opening through two courses, with a full stone spanning it above.
fn curtain(g: *Game, x: f32, z: f32, angle: f32, length: f32, count: usize, rows: usize, gate: bool) void {
    const width = length / f(count);
    const turn = math.Quat.init(0, math.sine(angle * 0.5), 0, math.cosine(angle * 0.5));
    for (0..(rows + 1)) |r| {
        // Leave a three-metre passage. The lintel bears on both jambs.
        if (gate and r < 6) {
            const edge: f32 = if (r == 5) 1.8 else 1.2;
            const half = (length * 0.5 - edge) * 0.25;
            const y = (f(r) + 0.5) * 0.6;
            for (0..2) |k| {
                const offset = edge + (2.0 * f(k) + 1.0) * half;
                _ = g.add(v(-offset, y, z), v(half - 0.005, 0.3, 0.3), .stone);
                _ = g.add(v(offset, y, z), v(half - 0.005, 0.3, 0.3), .stone);
            }
            if (r == 5) {
                _ = g.add(v(0.0, y, z), v(1.795, 0.3, 0.3), .stone);
            }
            continue;
        }
        const slit = r == 3 or r == 4;
        const shift = !slit and r < rows and r % 2 == 1;
        for (0..count + @as(usize, @intFromBool(shift))) |i| {
            if (r == rows and i % 2 == 1) {
                continue;
            }
            var lo = (if (shift and i > 0) f(i) - 0.5 else f(i)) * width;
            var hi = (if (i == count) f(count) else f(i) + (if (shift) @as(f32, 0.5) else 1.0)) * width;
            if (slit and i % 2 == 1) {
                lo += 0.12;
            }
            if (slit and i % 2 == 0 and i + 1 < count) {
                hi -= 0.12;
            }
            const d = (lo + hi - length) * 0.5;
            _ = g.addRotated(v(x + d * math.cosine(angle), (f(r) + 0.5) * 0.6, z - d * math.sine(angle)), v((hi - lo) * 0.5 - 0.005, 0.3, 0.3), .stone, turn);
        }
    }
}

fn turret(g: *Game, x: f32, z: f32) void {
    for (0..12) |r| {
        for (0..12) |i| {
            if (r == 11 and i % 2 == 1) {
                continue;
            }
            const a = (f(i) + f(r % 2) * 0.5) * 0.5235988;
            _ = g.addRotated(v(x + 1.92 * math.sine(a), (f(r) + 0.5) * 0.6, z + 1.92 * math.cosine(a)), v(0.46, 0.3, 0.18), .stone, math.Quat.init(0, math.sine(a * 0.5), 0, math.cosine(a * 0.5)));
        }
    }
}

fn platform(g: *Game, canopy: bool, height: f32) void {
    var beams: [2]i32 = undefined;
    for (0..2) |k| {
        const z: f32 = if (k == 0) -1.25 else 1.25;
        const left = post(g, -1.75, z, 3, 0.15);
        const right = post(g, 1.75, z, 3, 0.15);
        const beam = g.add(v(0, 3.15, z), v(2, 0.15, 0.15), .timber);
        join(left, beam, v(-1.75, 3, z));
        join(right, beam, v(1.75, 3, z));
        beams[k] = beam;
        if (canopy) {
            const pole = g.add(v(0, 4.96, z), v(0.1, 1.54, 0.1), .timber);
            join(beam, pole, v(0, 3.3, z));
            const sheet = g.add(v(0, 6.54, z), v(2.4, 0.04, 1.24), .cloth);
            nail(pole, sheet, v(0, 6.5, z));
        }
    }
    for (0..8) |i| {
        const x = (f(i) - 3.5) * 0.5;
        const board = g.add(v(x, 3.36, 0), v(0.24, 0.06, 1.5), .timber);
        nail(beams[0], board, v(x, 3.3, -1.25));
        nail(beams[1], board, v(x, 3.3, 1.25));
    }
    // Each timber course supports the shorter one above it. The top is flush with the deck.
    for (0..9) |i| {
        const depth = 2.06 - f(i) * 0.2;
        _ = g.add(v(2.8, (f(i) + 0.5) * 0.38, depth - 1.5), v(0.75, 0.19, depth), .timber);
    }
    const mast = post(g, -1, -3, height, 0.09);
    const flag = g.add(v(0.11, height - 0.7, -3), v(1, 0.6, 0.04), .cloth);
    nail(mast, flag, v(-0.9, height - 0.7, -3));
}

fn fort(g: *Game, level: Game.Level) void {
    const side = 1.5707964;
    if (level == .roman) {
        curtain(g, 0, -5, 0, 16, 16, 5, false);
        for ([_]f32{ -1.0, 1.0 }) |s| {
            curtain(g, s * 7.7, 0, side, 9.38, 10, 5, false);
            curtain(g, s * 4.8, 5, 0, 6.4, 6, 5, false);
            tower(g, s * 4, 7.6, 9);
        }
        platform(g, true, 8);
    } else if (level == .keep) {
        for ([_]f32{ -1.0, 1.0 }) |s| {
            curtain(g, 0, s * 4, 0, 10, 6, 13, s > 0);
            curtain(g, s * 4.7, 0, side, 7.38, 6, 13, false);
            for ([_]f32{ -4.3, 4.3 }) |x| {
                curtain(g, x, s * 4.61, 0, 1.4, 1, 15, false);
            }
        }
        platform(g, false, 11);
    } else if (level == .castle) {
        for ([_]f32{ -1.0, 1.0 }) |s| {
            curtain(g, 0, s * 5, 0, 9.64, 8, 7, s > 0);
            curtain(g, s * 7, 0, side, 5.64, 4, 7, false);
            turret(g, -7, s * 5);
            turret(g, 7, s * 5);
        }
        platform(g, false, 9);
    } else {
        for ([_]f32{ -1.0, 1.0 }) |s| {
            curtain(g, 0, s * 5, 0, 6.58, 4, 5, s > 0);
            curtain(g, s * 5, 0, side, 6.58, 4, 5, false);
            for ([_]f32{ -1.0, 1.0 }) |t| {
                const a = s * t * 0.4;
                curtain(g, t * 3.6, s * 5.64, side, 1.86, 2, 5, false);
                curtain(g, s * 5.64, t * 3.6, 0, 1.86, 2, 5, false);
                curtain(g, t * 5.98, s * 7.61, -a, 4.54, 4, 6, false);
                curtain(g, s * 7.61, t * 5.98, a - side, 4.54, 4, 6, false);
            }
        }
        platform(g, false, 7);
    }
}
