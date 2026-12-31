//! Where two shapes meet.

use crate::matrix::{abs_v, least, length, most};
use crate::world::{Body, K_MARGIN, K_STEP, Manifold, Point};
use math::{Vec3, v3};

const K_FACES_FIRST: f32 = 0.004;

fn list(v: Vec3) -> [f32; 3] {
    [v.x, v.y, v.z]
}

fn vector(v: [f32; 3]) -> Vec3 {
    v3(v[0], v[1], v[2])
}

#[derive(Clone, Copy, Default)]
struct Corner {
    u: f32,
    v: f32,
    gap: f32,
}

#[derive(Clone, Copy, Default)]
struct Outline {
    count: usize,
    corners: [Corner; 8],
}

impl Outline {
    fn add(&mut self, c: Corner) {
        self.corners[self.count] = c;
        self.count += 1;
    }

    fn take(&mut self, idx: usize) -> Corner {
        let c = self.corners[idx];
        self.count -= 1;
        self.corners[idx] = self.corners[self.count];
        c
    }
}

/// Cuts away what lies past `limit` along u (axis=0) or v (axis=1), on the side of `sign`.
fn cut(input: &Outline, along_v: bool, sign: f32, limit: f32) -> Outline {
    let mut out = Outline::default();
    for i in 0..input.count {
        let p = input.corners[i];
        let q = input.corners[if i + 1 < input.count { i + 1 } else { 0 }];
        let vp = if along_v { p.v } else { p.u };
        let vq = if along_v { q.v } else { q.u };
        let dp = sign * vp - limit;
        let dq = sign * vq - limit;
        if dp <= 0.0 {
            out.add(p);
        }
        if (dp <= 0.0) != (dq <= 0.0) {
            let t = dp / (dp - dq);
            out.add(Corner { u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t, gap: p.gap + (q.gap - p.gap) * t });
        }
    }
    out
}

/// Keeps up to four corners that span the widest area, favouring deep overlap and keeping the choice steady.
fn four_of(input: &Outline, margin: f32) -> Outline {
    let mut near = Outline::default();
    for i in 0..input.count {
        if input.corners[i].gap <= margin {
            near.add(input.corners[i]);
        }
    }
    if near.count <= 4 {
        return near;
    }
    const K_BIAS: f32 = 0.95;
    let tol = K_MARGIN * K_MARGIN;
    let mut out = Outline::default();

    let mut best_i = near.count;
    let mut best = -f32::MAX;
    for i in 0..near.count {
        let c = near.corners[i];
        let score = -c.gap - 0.45359612 * c.u + 0.89120736 * c.v;
        if best_i == near.count || score > best + 0.05 * best.abs() {
            best = score;
            best_i = i;
        }
    }
    out.add(near.take(best_i));

    let a = out.corners[0];
    best = 0.0;
    best_i = near.count;
    for i in 0..near.count {
        let c = near.corners[i];
        let (du, dv) = (c.u - a.u, c.v - a.v);
        let deep = most(0.0, -c.gap);
        let score = du * du + dv * dv + 4.0 * deep * deep;
        if K_BIAS * score > best {
            best = score;
            best_i = i;
        }
    }
    if best < tol || best_i == near.count {
        return out;
    }
    out.add(near.take(best_i));

    let b = out.corners[1];
    best = tol;
    best_i = near.count;
    let mut best_area = 0.0;
    let (bau, bav) = (b.u - a.u, b.v - a.v);
    for i in 0..near.count {
        let c = near.corners[i];
        let area = bau * (c.v - a.v) - bav * (c.u - a.u);
        if K_BIAS * area.abs() >= best {
            best = area.abs();
            best_i = i;
            best_area = area;
        }
    }
    if best_i == near.count {
        return out;
    }
    out.add(near.take(best_i));

    let c = out.corners[2];
    best = tol;
    best_i = near.count;
    let sign = if best_area < 0.0 { -1.0 } else { 1.0 };
    for i in 0..near.count {
        let p = near.corners[i];
        let u1 = sign * ((p.u - a.u) * bav - (p.v - a.v) * bau);
        let u2 = sign * ((p.u - b.u) * (c.v - b.v) - (p.v - b.v) * (c.u - b.u));
        let u3 = sign * ((p.u - c.u) * (a.v - c.v) - (p.v - c.v) * (a.u - c.u));
        let score = most(u1, most(u2, u3));
        if K_BIAS * score > best {
            best = score;
            best_i = i;
        }
    }
    if best_i < near.count {
        out.add(near.take(best_i));
    }
    out
}

/// Lays the face of `other` that looks at face `k` of `box_half` onto that face.
fn shared_face(box_half: [f32; 3], other: [f32; 3], to_other: [f32; 3], turn: [[f32; 3]; 3], k: usize, sign: f32) -> Outline {
    let mut j = 0;
    for i in 1..3 {
        if turn[k][i].abs() > turn[k][j].abs() {
            j = i;
        }
    }
    let (u, v) = ((k + 1) % 3, (k + 2) % 3);
    let (j1, j2) = ((j + 1) % 3, (j + 2) % 3);
    let side = if sign * turn[k][j] > 0.0 { -other[j] } else { other[j] };
    let mut face = Outline::default();
    for [s1, s2] in [[-1.0_f32, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]] {
        let along = |i: usize| to_other[i] + turn[i][j] * side + turn[i][j1] * (s1 * other[j1]) + turn[i][j2] * (s2 * other[j2]);
        face.add(Corner { u: along(u), v: along(v), gap: sign * along(k) - box_half[k] });
    }
    for s in [-1.0_f32, 1.0] {
        face = cut(&face, false, s, box_half[u]);
        face = cut(&face, true, s, box_half[v]);
    }
    four_of(&face, K_MARGIN)
}

fn boxes(a: &Body, b: &Body, hint: i32, out: &mut Manifold) -> bool {
    let apart = b.at - a.at;
    let to_b = list(a.axes.to_local(apart));
    let to_a = list(-b.axes.to_local(apart));
    let (ha, hb) = (list(a.half), list(b.half));
    let mut turn = [[0.0_f32; 3]; 3];
    let mut size = [[0.0_f32; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            turn[i][j] = a.axes.cols[i].dot(b.axes.cols[j]);
            size[i][j] = turn[i][j].abs();
        }
    }

    let mut best_face = -f32::MAX;
    let mut face = 0;
    for i in 0..3 {
        let gap = to_b[i].abs() - (ha[i] + hb[0] * size[i][0] + hb[1] * size[i][1] + hb[2] * size[i][2]);
        if gap > K_MARGIN {
            return false;
        }
        let score = gap + if i as i32 == hint { 0.005 } else { 0.0 };
        if score > best_face {
            best_face = score;
            face = i;
        }
    }
    for j in 0..3 {
        let gap = to_a[j].abs() - (hb[j] + ha[0] * size[0][j] + ha[1] * size[1][j] + ha[2] * size[2][j]);
        if gap > K_MARGIN {
            return false;
        }
        let score = gap + if (3 + j) as i32 == hint { 0.005 } else { -K_FACES_FIRST };
        if score > best_face {
            best_face = score;
            face = 3 + j;
        }
    }

    let mut edge = -f32::MAX;
    let (mut edge_a, mut edge_b) = (0, 0);
    for i in 0..3 {
        for j in 0..3 {
            let l2 = 1.0 - turn[i][j] * turn[i][j];
            if l2 < 0.003 {
                continue;
            }
            let (i1, i2) = ((i + 1) % 3, (i + 2) % 3);
            let (j1, j2) = ((j + 1) % 3, (j + 2) % 3);
            let middle = (to_b[i2] * turn[i1][j] - to_b[i1] * turn[i2][j]).abs();
            let span = ha[i1] * size[i2][j] + ha[i2] * size[i1][j] + hb[j1] * size[i][j2] + hb[j2] * size[i][j1];
            let inv = 1.0 / l2.sqrt();
            let gap = (middle - span) * inv;
            if gap > K_MARGIN {
                return false;
            }
            let limit = 0.1 / inv;
            if size[i1][j] <= limit || size[i2][j] <= limit || size[i][j1] <= limit || size[i][j2] <= limit {
                continue;
            }
            if gap > edge {
                edge = gap;
                edge_a = i;
                edge_b = j;
            }
        }
    }

    if edge > best_face + K_FACES_FIRST {
        let (ea, eb) = (a.axes.cols[edge_a], b.axes.cols[edge_b]);
        let mut n = ea.cross(eb).unit();
        if n.dot(apart) < 0.0 {
            n = -n;
        }
        let (na, nb) = (a.axes.to_local(n), b.axes.to_local(n));
        let pa = a.axes.mul_vec(v3(
            if edge_a == 0 { 0.0 } else { ha[0].copysign(na.x) },
            if edge_a == 1 { 0.0 } else { ha[1].copysign(na.y) },
            if edge_a == 2 { 0.0 } else { ha[2].copysign(na.z) },
        ));
        let pb = apart
            - b.axes.mul_vec(v3(
                if edge_b == 0 { 0.0 } else { hb[0].copysign(nb.x) },
                if edge_b == 1 { 0.0 } else { hb[1].copysign(nb.y) },
                if edge_b == 2 { 0.0 } else { hb[2].copysign(nb.z) },
            ));
        let between = pb - pa;
        let cosine = turn[edge_a][edge_b];
        let (along_a, along_b) = (between.dot(ea), between.dot(eb));
        let k = 1.0 / (1.0 - cosine * cosine);
        let qa = pa + ea * ((along_a - cosine * along_b) * k);
        let qb = pb + eb * ((cosine * along_a - along_b) * k);
        let middle = (qa + qb) * 0.5;
        out.normal = n;
        out.count = 1;
        out.axis = -1;
        out.points[0] = Point { from_a: middle, from_b: middle - apart, gap: edge };
        return true;
    }

    let on_a = face < 3;
    let k = face % 3;
    let rbox = if on_a { a } else { b };
    let sign = if (if on_a { to_b[k] } else { to_a[k] }) < 0.0 { -1.0 } else { 1.0 };
    let mut back = [[0.0_f32; 3]; 3];
    if !on_a {
        for i in 0..3 {
            for j in 0..3 {
                back[i][j] = turn[j][i];
            }
        }
    }
    let shared = if on_a { shared_face(ha, hb, to_b, turn, k, sign) } else { shared_face(hb, ha, to_a, back, k, sign) };
    if shared.count == 0 {
        return false;
    }
    out.normal = rbox.axes.cols[k] * if on_a { sign } else { -sign };
    out.axis = face as i32;
    out.count = 0;
    for i in 0..shared.count {
        let c = shared.corners[i];
        let mut place = [0.0_f32; 3];
        place[(k + 1) % 3] = c.u;
        place[(k + 2) % 3] = c.v;
        place[k] = sign * ((if on_a { ha[k] } else { hb[k] }) + c.gap * 0.5);
        let p = rbox.axes.mul_vec(vector(place));
        out.points[out.count] =
            if on_a { Point { from_a: p, from_b: p - apart, gap: c.gap } } else { Point { from_a: p + apart, from_b: p, gap: c.gap } };
        out.count += 1;
    }
    true
}

fn ball_and_box(ball: &Body, rbox: &Body, approach: Vec3, ball_first: bool, out: &mut Manifold) -> bool {
    let middle = rbox.axes.to_local(ball.at - rbox.at);
    let radius = ball.half.x;
    let closest = v3(
        least(most(middle.x, -rbox.half.x), rbox.half.x),
        least(most(middle.y, -rbox.half.y), rbox.half.y),
        least(most(middle.z, -rbox.half.z), rbox.half.z),
    );
    let off = middle - closest;
    let distance = length(off);
    let (n, on_box, gap);
    if distance > 1e-6 {
        let g = distance - radius;
        if g > K_MARGIN {
            let path = rbox.axes.to_local(approach);
            let (from, mv, half) = (list(middle), list(path), list(rbox.half));
            let (mut enter, mut leave, mut axis) = (0.0_f32, 1.0_f32, 3usize);
            for i in 0..3 {
                let reach = half[i] + radius;
                if mv[i].abs() < 1e-9 {
                    if from[i].abs() > reach {
                        return false;
                    }
                    continue;
                }
                let side = if mv[i] < 0.0 { 1.0 } else { -1.0 };
                let (t0, t1) = ((side * reach - from[i]) / mv[i], (-side * reach - from[i]) / mv[i]);
                if t0 > enter {
                    enter = t0;
                    axis = i;
                }
                leave = least(leave, t1);
            }
            if axis == 3 || enter > leave {
                return false;
            }
            let side = if mv[axis] < 0.0 { 1.0 } else { -1.0 };
            let mut normal_arr = [0.0_f32; 3];
            let mut place = list(middle + path * enter);
            normal_arr[axis] = side;
            place[axis] = side * half[axis];
            n = vector(normal_arr);
            on_box = vector(place);
            gap = side * from[axis] - half[axis] - radius;
        } else {
            gap = g;
            n = off * (1.0 / distance);
            on_box = closest;
        }
    } else {
        let deep = rbox.half - abs_v(middle);
        let (sx, sy, sz) =
            (if middle.x < 0.0 { -1.0 } else { 1.0 }, if middle.y < 0.0 { -1.0 } else { 1.0 }, if middle.z < 0.0 { -1.0 } else { 1.0 });
        if deep.x <= deep.y && deep.x <= deep.z {
            n = v3(sx, 0.0, 0.0);
            gap = -deep.x - radius;
        } else if deep.y <= deep.z {
            n = v3(0.0, sy, 0.0);
            gap = -deep.y - radius;
        } else {
            n = v3(0.0, 0.0, sz);
            gap = -deep.z - radius;
        }
        on_box = middle;
    }
    let (normal, from_box) = (rbox.axes.mul_vec(n), rbox.axes.mul_vec(on_box));
    let from_ball = normal * -radius;
    out.count = 1;
    out.normal = if ball_first { -normal } else { normal };
    out.points[0] =
        if ball_first { Point { from_a: from_ball, from_b: from_box, gap } } else { Point { from_a: from_box, from_b: from_ball, gap } };
    true
}

fn balls(a: &Body, b: &Body, out: &mut Manifold) -> bool {
    let apart = b.at - a.at;
    let distance = length(apart);
    let gap = distance - a.half.x - b.half.x;
    if gap > K_MARGIN {
        return false;
    }
    let n = if distance > 1e-6 { apart * (1.0 / distance) } else { v3(0.0, 1.0, 0.0) };
    out.normal = n;
    out.count = 1;
    out.points[0] = Point { from_a: n * a.half.x, from_b: n * -b.half.x, gap };
    true
}

/// `approach` is how far b moves in the coming step, as seen from a.
pub fn collide(a: &Body, b: &Body, approach: Vec3, hint: i32, out: &mut Manifold) -> bool {
    if a.ball && b.ball {
        return balls(a, b, out);
    }
    if b.ball {
        return ball_and_box(b, a, approach, false, out);
    }
    if a.ball {
        return ball_and_box(a, b, -approach, true, out);
    }
    boxes(a, b, hint, out)
}

pub fn collide_ground(b: &Body, velocity: Vec3, out: &mut Manifold) -> bool {
    let margin = K_MARGIN + most(-velocity.y * K_STEP, 0.0);
    if b.low.y > margin || b.at.x.abs() > 150.0 || b.at.z.abs() > 150.0 {
        return false;
    }
    out.normal = v3(0.0, 1.0, 0.0);
    out.count = 0;
    out.axis = -1;
    if b.ball {
        out.points[0] = Point { from_a: v3(b.at.x, 0.0, b.at.z), from_b: v3(0.0, -b.half.x, 0.0), gap: b.at.y - b.half.x };
        out.count = 1;
        return true;
    }
    let mut all = Outline::default();
    let (x, y, z) = (b.axes.cols[0] * b.half.x, b.axes.cols[1] * b.half.y, b.axes.cols[2] * b.half.z);
    for sx in [-1.0_f32, 1.0] {
        for sy in [-1.0_f32, 1.0] {
            for sz in [-1.0_f32, 1.0] {
                let p = b.at + x * sx + y * sy + z * sz;
                all.add(Corner { u: p.x, v: p.z, gap: p.y });
            }
        }
    }
    let mut corners = Outline::default();
    for _ in 0..4 {
        let mut best = 0;
        for i in 1..all.count {
            if all.corners[i].gap < all.corners[best].gap {
                best = i;
            }
        }
        corners.add(all.take(best));
    }
    let low = four_of(&corners, margin);
    for i in 0..low.count {
        let c = low.corners[i];
        let p = v3(c.u, c.gap * 0.5, c.v);
        out.points[out.count] = Point { from_a: p, from_b: p - b.at, gap: c.gap };
        out.count += 1;
    }
    out.count > 0
}

/// Where along a line, from 0 to 1, it first meets a part. 2 when it does not.
pub fn meet(b: &Body, from: Vec3, to: Vec3) -> f32 {
    if b.ball {
        let (d, o) = (to - from, from - b.at);
        let (aa, half_b) = (d.dot(d), o.dot(d));
        let c = o.dot(o) - b.half.x * b.half.x;
        let under = half_b * half_b - aa * c;
        if under < 0.0 || aa == 0.0 {
            return 2.0;
        }
        let t = (-half_b - under.sqrt()) / aa;
        return if t < 0.0 { 2.0 } else { t };
    }
    let (o, d, half) = (list(b.axes.to_local(from - b.at)), list(b.axes.to_local(to - from)), list(b.half));
    let (mut enter, mut leave) = (-1.0_f32, 2.0_f32);
    for i in 0..3 {
        if d[i].abs() < 1e-9 {
            if o[i].abs() > half[i] {
                return 2.0;
            }
            continue;
        }
        let side = if d[i] < 0.0 { 1.0 } else { -1.0 };
        enter = most(enter, (side * half[i] - o[i]) / d[i]);
        leave = least(leave, (-side * half[i] - o[i]) / d[i]);
    }
    if enter < 0.0 || enter > leave { 2.0 } else { enter }
}
