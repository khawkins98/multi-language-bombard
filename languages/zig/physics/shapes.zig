//! Contact points between oriented boxes, balls and the ground.
const std = @import("std");
const World = @import("world.zig");
const Vec3 = @import("../math.zig").Vec3;
const vec = Vec3.init;
const Body = World.Body;
const margin = World.margin;
const far = std.math.floatMax(f32);
const faces_first: f32 = 0.004;
const Three = [3]f32;
const signs = [_]f32{ -1, 1 };

fn list(v: Vec3) Three {
    return .{ v.x, v.y, v.z };
}
fn vector(v: Three) Vec3 {
    return vec(v[0], v[1], v[2]);
}
fn sideOf(x: f32) f32 {
    return if (x < 0) -1 else 1;
}

const Point = struct { from_a: Vec3, from_b: Vec3, gap: f32 };
pub const Manifold = struct {
    normal: Vec3,
    count: usize = 0,
    axis: ?usize = null,
    points: [4]Point = undefined,
    fn add(m: *Manifold, a: Vec3, b: Vec3, gap: f32) void {
        m.points[m.count] = .{ .from_a = a, .from_b = b, .gap = gap };
        m.count += 1;
    }
};

// Coordinates across a face, and the gap to it.
const Corner = struct {
    u: f32,
    v: f32,
    gap: f32,
    fn area(p: Corner, a: Corner, b: Corner) f32 {
        return (p.u - a.u) * (b.v - a.v) - (p.v - a.v) * (b.u - a.u);
    }
};
const Outline = struct {
    corners: [8]Corner = undefined,
    count: usize = 0,
    fn add(o: *Outline, c: Corner) void {
        o.corners[o.count] = c;
        o.count += 1;
    }
    fn take(out: *Outline, in: *Outline, i: usize) void {
        out.add(in.corners[i]);
        in.count -= 1;
        in.corners[i] = in.corners[in.count];
    }
    // Write to the caller's outline, and count in a local so each corner saves a load.
    fn cut(in: *const Outline, out: *Outline, comptime along: []const u8, sign: f32, limit: f32) void {
        const corners = in.corners[0..in.count];
        var n: usize = 0;
        for (corners, 0..) |p, i| {
            const q = corners[if (i + 1 < corners.len) i + 1 else 0];
            const dp = sign * @field(p, along) - limit;
            const dq = sign * @field(q, along) - limit;
            if (dp <= 0) {
                out.corners[n] = p;
                n += 1;
            }
            if ((dp <= 0) != (dq <= 0)) {
                const t = dp / (dp - dq);
                out.corners[n] = .{ .u = p.u + (q.u - p.u) * t, .v = p.v + (q.v - p.v) * t, .gap = p.gap + (q.gap - p.gap) * t };
                n += 1;
            }
        }
        out.count = n;
    }
    // Keep at most four points that span a large area. Bias towards earlier
    // corners so a small movement does not switch the set of contacts.
    fn four(in: *const Outline) Outline {
        var near = Outline{};
        for (in.corners[0..in.count]) |p| {
            if (p.gap <= margin) near.add(p);
        }
        if (near.count <= 4) return near;
        const bias: f32 = 0.95;
        const tol = margin * margin;
        var out = Outline{};
        var idx = near.count;
        var best: f32 = -far;
        for (near.corners[0..near.count], 0..) |p, i| {
            const score = -p.gap - 0.45359612 * p.u + 0.89120736 * p.v;
            if (idx == near.count or score > best + 0.05 * @abs(best)) {
                best = score;
                idx = i;
            }
        }
        out.take(&near, idx);
        const a = out.corners[0];
        best = 0;
        idx = near.count;
        for (near.corners[0..near.count], 0..) |p, i| {
            const du = p.u - a.u;
            const dv = p.v - a.v;
            const deep = @max(0, -p.gap);
            const score = du * du + dv * dv + 4 * deep * deep;
            if (bias * score > best) {
                best = score;
                idx = i;
            }
        }
        if (best < tol or idx == near.count) return out;
        out.take(&near, idx);
        const b = out.corners[1];
        best = tol;
        idx = near.count;
        var area: f32 = 0;
        for (near.corners[0..near.count], 0..) |p, i| {
            const s = b.area(a, p);
            if (bias * @abs(s) >= best) {
                best = @abs(s);
                idx = i;
                area = s;
            }
        }
        if (idx == near.count) return out;
        out.take(&near, idx);
        const c = out.corners[2];
        best = tol;
        idx = near.count;
        const sign = sideOf(area);
        for (near.corners[0..near.count], 0..) |p, i| {
            const score = @max(sign * p.area(a, b), sign * p.area(b, c), sign * p.area(c, a));
            if (bias * score > best) {
                best = score;
                idx = i;
            }
        }
        if (idx < near.count) out.take(&near, idx);
        return out;
    }
};

// Project the most nearly parallel face of the other box onto face k.
fn sharedFace(box: Three, other: Three, to: Three, turn: *const [3]Three, k: usize, sign: f32) Outline {
    var j: usize = 0;
    for (1..3) |i| {
        if (@abs(turn[k][i]) > @abs(turn[k][j])) j = i;
    }
    const u = (k + 1) % 3;
    const v = (k + 2) % 3;
    const j1 = (j + 1) % 3;
    const j2 = (j + 2) % 3;
    const side = if (sign * turn[k][j] > 0) -other[j] else other[j];
    var face = Outline{};
    var spare = Outline{};
    for ([_][2]f32{ .{ -1, -1 }, .{ 1, -1 }, .{ 1, 1 }, .{ -1, 1 } }) |s| {
        var p: Three = undefined;
        inline for (0..3) |i| p[i] = to[i] + turn[i][j] * side + turn[i][j1] * (s[0] * other[j1]) + turn[i][j2] * (s[1] * other[j2]);
        face.add(.{ .u = p[u], .v = p[v], .gap = sign * p[k] - box[k] });
    }
    for (signs) |s| {
        face.cut(&spare, "u", s, box[u]);
        spare.cut(&face, "v", s, box[v]);
    }
    return face.four();
}

fn edgeCentre(b: *const Body, edge: usize, n: Vec3) Vec3 {
    const local = b.axes.local(n);
    const copy = std.math.copysign;
    return b.axes.apply(vec(if (edge == 0) 0 else copy(b.half.x, local.x), if (edge == 1) 0 else copy(b.half.y, local.y), if (edge == 2) 0 else copy(b.half.z, local.z)));
}
fn boxes(a: *const Body, b: *const Body, hint: ?usize, out: *Manifold) bool {
    const apart = b.at.sub(a.at);
    const to_b = list(a.axes.local(apart));
    const to_a = list(b.axes.local(apart).neg());
    const ha = list(a.half);
    const hb = list(b.half);
    var turn: [3]Three = undefined;
    var size: [3]Three = undefined;
    inline for (0..3) |i| {
        inline for (0..3) |j| {
            turn[i][j] = a.axes.cols[i].dot(b.axes.cols[j]);
            size[i][j] = @abs(turn[i][j]);
        }
    }

    // Test the six faces and nine edge pairs for a separating axis.
    var best: f32 = -far;
    var face: usize = 0;
    for (0..3) |i| {
        const gap = @abs(to_b[i]) - (ha[i] + hb[0] * size[i][0] + hb[1] * size[i][1] + hb[2] * size[i][2]);
        if (gap > margin) return false;
        const score = gap + @as(f32, if (i == hint) 0.005 else 0);
        if (score > best) {
            best = score;
            face = i;
        }
    }
    for (0..3) |j| {
        const gap = @abs(to_a[j]) - (hb[j] + ha[0] * size[0][j] + ha[1] * size[1][j] + ha[2] * size[2][j]);
        if (gap > margin) return false;
        const score = gap + @as(f32, if (3 + j == hint) 0.005 else -faces_first);
        if (score > best) {
            best = score;
            face = 3 + j;
        }
    }
    var edge: f32 = -far;
    var ia: usize = 0;
    var ib: usize = 0;
    for (0..3) |i| {
        for (0..3) |j| {
            const l2 = 1 - turn[i][j] * turn[i][j];
            if (l2 < 0.003) continue;
            const next_i = (i + 1) % 3;
            const prev_i = (i + 2) % 3;
            const j1 = (j + 1) % 3;
            const j2 = (j + 2) % 3;
            const middle = @abs(to_b[prev_i] * turn[next_i][j] - to_b[next_i] * turn[prev_i][j]);
            const span = ha[next_i] * size[prev_i][j] + ha[prev_i] * size[next_i][j] + hb[j1] * size[i][j2] + hb[j2] * size[i][j1];
            const inv = 1 / @sqrt(l2);
            const gap = (middle - span) * inv;
            if (gap > margin) return false;
            const limit = 0.1 / inv;
            if (size[next_i][j] <= limit or size[prev_i][j] <= limit or size[i][j1] <= limit or size[i][j2] <= limit) continue;
            if (gap > edge) {
                edge = gap;
                ia = i;
                ib = j;
            }
        }
    }
    if (edge > best + faces_first) {
        const ea = a.axes.cols[ia];
        const eb = b.axes.cols[ib];
        var n = ea.cross(eb).unit();
        if (n.dot(apart) < 0) n = n.neg();
        const pa = edgeCentre(a, ia, n);
        const pb = apart.sub(edgeCentre(b, ib, n));
        const between = pb.sub(pa);
        const cosine = turn[ia][ib];
        const along_a = between.dot(ea);
        const along_b = between.dot(eb);
        const scale = 1 / (1 - cosine * cosine);
        const qa = pa.add(ea.mul((along_a - cosine * along_b) * scale));
        const qb = pb.add(eb.mul((cosine * along_a - along_b) * scale));
        const middle = qa.add(qb).mul(0.5);
        out.* = .{ .normal = n };
        out.add(middle, middle.sub(apart), edge);
        return true;
    }

    const on_a = face < 3;
    const k = face % 3;
    const box = if (on_a) a else b;
    const sign = sideOf(if (on_a) to_b[k] else to_a[k]);
    var back: [3]Three = undefined;
    if (!on_a) {
        inline for (0..3) |i| {
            inline for (0..3) |j| back[i][j] = turn[j][i];
        }
    }
    const shared = if (on_a) sharedFace(ha, hb, to_b, &turn, k, sign) else sharedFace(hb, ha, to_a, &back, k, sign);
    if (shared.count == 0) return false;
    out.* = .{ .normal = box.axes.cols[k].mul(if (on_a) sign else -sign), .axis = face };
    for (shared.corners[0..shared.count]) |c| {
        var place: Three = undefined;
        place[(k + 1) % 3] = c.u;
        place[(k + 2) % 3] = c.v;
        place[k] = sign * (box.half.comp(k) + c.gap * 0.5);
        const p = box.axes.apply(vector(place));
        if (on_a) out.add(p, p.sub(apart), c.gap) else out.add(p.add(apart), p, c.gap);
    }
    return true;
}

// Intersect a segment with the box expanded by the travelling ball's radius.
const Crossing = struct { t: f32, axis: usize };
fn intersect(from: Three, move: Three, half: Three, radius: f32) ?Crossing {
    var enter: f32 = if (radius > 0) 0 else -1;
    var leave: f32 = if (radius > 0) 1 else 2;
    var axis: usize = 3;
    for (0..3) |i| {
        const reach = half[i] + radius;
        if (@abs(move[i]) < 1e-9) {
            if (@abs(from[i]) > reach) return null;
            continue;
        }
        const side = -sideOf(move[i]);
        const t0 = (side * reach - from[i]) / move[i];
        const t1 = (-side * reach - from[i]) / move[i];
        if (t0 > enter) {
            enter = t0;
            axis = i;
        }
        leave = @min(leave, t1);
    }
    if (axis == 3 or enter > leave or enter < 0) return null;
    return .{ .t = enter, .axis = axis };
}
fn ballAndBox(ball: *const Body, box: *const Body, approach: Vec3, first: bool, out: *Manifold) bool {
    const middle = box.axes.local(ball.at.sub(box.at));
    const radius = ball.half.x;
    const h = box.half;
    const closest = vec(@min(@max(middle.x, -h.x), h.x), @min(@max(middle.y, -h.y), h.y), @min(@max(middle.z, -h.z), h.z));
    const off = middle.sub(closest);
    const distance = off.length();
    var n: Vec3 = undefined;
    var on_box: Vec3 = undefined;
    var gap = distance - radius;
    if (distance <= 1e-6) {
        const deep = h.sub(middle.abs());
        const i: usize = if (deep.x <= deep.y and deep.x <= deep.z) 0 else if (deep.y <= deep.z) 1 else 2;
        var axis: Three = @splat(0);
        axis[i] = sideOf(middle.comp(i));
        n = vector(axis);
        gap = -deep.comp(i) - radius;
        on_box = middle;
    } else if (gap > margin) {
        const path = box.axes.local(approach);
        const hit = intersect(list(middle), list(path), list(h), radius) orelse return false;
        const i = hit.axis;
        const side = -sideOf(path.comp(i));
        var axis: Three = @splat(0);
        var place = list(middle.add(path.mul(hit.t)));
        axis[i] = side;
        place[i] = side * h.comp(i);
        n = vector(axis);
        on_box = vector(place);
        gap = side * middle.comp(i) - h.comp(i) - radius;
    } else {
        n = off.mul(1 / distance);
        on_box = closest;
    }
    const normal = box.axes.apply(n);
    const from_box = box.axes.apply(on_box);
    const from_ball = normal.mul(-radius);
    out.* = .{ .normal = if (first) normal.neg() else normal };
    if (first) out.add(from_ball, from_box, gap) else out.add(from_box, from_ball, gap);
    return true;
}
pub fn collide(a: *const Body, b: *const Body, approach: Vec3, hint: ?usize, out: *Manifold) bool {
    if (a.ball and b.ball) {
        const apart = b.at.sub(a.at);
        const distance = apart.length();
        const gap = distance - a.half.x - b.half.x;
        if (gap > margin) return false;
        const n = if (distance > 1e-6) apart.mul(1 / distance) else vec(0, 1, 0);
        out.* = .{ .normal = n };
        out.add(n.mul(a.half.x), n.mul(-b.half.x), gap);
        return true;
    }
    if (b.ball) return ballAndBox(b, a, approach, false, out);
    if (a.ball) return ballAndBox(a, b, approach.neg(), true, out);
    return boxes(a, b, hint, out);
}

pub fn ground(b: *const Body, box: World.Aabb, velocity: Vec3, out: *Manifold) bool {
    const reach = margin + @max(-velocity.y * World.dt, 0);
    if (box.low.y > reach or @abs(b.at.x) > 150 or @abs(b.at.z) > 150) return false;
    out.* = .{ .normal = vec(0, 1, 0) };
    if (b.ball) {
        out.add(vec(b.at.x, 0, b.at.z), vec(0, -b.half.x, 0), b.at.y - b.half.x);
        return true;
    }
    var all = Outline{};
    const x = b.axes.cols[0].mul(b.half.x);
    const y = b.axes.cols[1].mul(b.half.y);
    const z = b.axes.cols[2].mul(b.half.z);
    for (signs) |sx| {
        for (signs) |sy| {
            for (signs) |sz| {
                const p = b.at.add(x.mul(sx)).add(y.mul(sy)).add(z.mul(sz));
                all.add(.{ .u = p.x, .v = p.z, .gap = p.y });
            }
        }
    }
    // Exclude the four highest corners even when an entire box is buried.
    for (0..4) |_| {
        var best: usize = 0;
        for (1..all.count) |i| {
            if (all.corners[i].gap < all.corners[best].gap) best = i;
        }
        const c = all.corners[best];
        if (c.gap > reach) break;
        const p = vec(c.u, c.gap * 0.5, c.v);
        out.add(p, p.sub(b.at), c.gap);
        all.count -= 1;
        all.corners[best] = all.corners[all.count];
    }
    return out.count > 0;
}

pub fn meet(b: *const Body, from: Vec3, to: Vec3) f32 {
    const d = to.sub(from);
    const o = from.sub(b.at);
    if (b.ball) {
        const aa = d.dot(d);
        const half_b = o.dot(d);
        const c = o.dot(o) - b.half.x * b.half.x;
        const under = half_b * half_b - aa * c;
        if (under < 0 or aa == 0) return 2;
        const t = (-half_b - @sqrt(under)) / aa;
        return if (t < 0) 2 else t;
    }
    const hit = intersect(list(b.axes.local(o)), list(b.axes.local(d)), list(b.half), 0) orelse return 2;
    return hit.t;
}
