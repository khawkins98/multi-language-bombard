// Narrow phase. The world reuses one manifold and two outlines for all candidate pairs.
import { Vec, dot, length, clamp, MARGIN, STEP } from "./matrix.js";

const { abs, max, min, sqrt } = Math;

class Outline {
    constructor() {
        this.points = Array.from({ length: 8 }, () => ({ u: 0, v: 0, gap: 0 }));
        this.n = 0;
    }
    add(u, v, gap) {
        const p = this.points[this.n++];
        p.u = u; p.v = v; p.gap = gap;
    }
    take(src, i) {
        const p = src.points[i];
        this.add(p.u, p.v, p.gap);
        src.points[i] = src.points[--src.n];
        src.points[src.n] = p;
    }
    cut(src, alongU, sign, limit) {
        this.n = 0;
        for (let i = 0; i < src.n; i++) {
            const p = src.points[i], q = src.points[i + 1 < src.n ? i + 1 : 0];
            const dp = sign * (alongU ? p.u : p.v) - limit, dq = sign * (alongU ? q.u : q.v) - limit;
            if (dp <= 0) this.add(p.u, p.v, p.gap);
            if ((dp <= 0) !== (dq <= 0)) {
                const t = dp / (dp - dq);
                this.add(p.u + (q.u - p.u) * t, p.v + (q.v - p.v) * t, p.gap + (q.gap - p.gap) * t);
            }
        }
    }
    // Keep four corners spanning the widest area, favouring deep overlap.
    four(out) {
        let n = 0;
        for (let i = 0; i < this.n; i++) {
            const p = this.points[i];
            if (p.gap > MARGIN) continue;
            const q = this.points[n++];
            q.u = p.u; q.v = p.v; q.gap = p.gap;
        }
        this.n = n;
        if (n <= 4) return this;
        out.n = 0;
        const tol = MARGIN * MARGIN;
        let best = -Infinity, index = -1;
        for (let i = 0; i < n; i++) {
            const p = this.points[i], score = -p.gap - 0.45359612 * p.u + 0.89120736 * p.v;
            if (index < 0 || score > best + 0.05 * abs(best)) { best = score; index = i; }
        }
        out.take(this, index);
        const a = out.points[0];
        best = 0;
        for (let i = 0; i < this.n; i++) {
            const p = this.points[i], du = p.u - a.u, dv = p.v - a.v, deep = max(0, -p.gap);
            const score = du * du + dv * dv + 4 * deep * deep;
            if (0.95 * score > best) { best = score; index = i; }
        }
        if (best < tol) return out;
        out.take(this, index);
        const b = out.points[1], bu = b.u - a.u, bv = b.v - a.v;
        best = tol; index = -1;
        let sign = 1;
        for (let i = 0; i < this.n; i++) {
            const p = this.points[i], area = bu * (p.v - a.v) - bv * (p.u - a.u);
            if (0.95 * abs(area) >= best) { best = abs(area); index = i; sign = area < 0 ? -1 : 1; }
        }
        if (index < 0) return out;
        out.take(this, index);
        const c = out.points[2];
        best = tol; index = -1;
        for (let i = 0; i < this.n; i++) {
            const p = this.points[i];
            const u1 = sign * ((p.u - a.u) * bv - (p.v - a.v) * bu);
            const u2 = sign * ((p.u - b.u) * (c.v - b.v) - (p.v - b.v) * (c.u - b.u));
            const u3 = sign * ((p.u - c.u) * (a.v - c.v) - (p.v - c.v) * (a.u - c.u));
            const score = max(u1, u2, u3);
            if (0.95 * score > best) { best = score; index = i; }
        }
        if (index >= 0) out.take(this, index);
        return out;
    }
}

function edgeCentre(out, body, edge, normal) {
    const h = body.half;
    out.local(body.axes, normal);
    out.set(edge === 0 ? 0 : out.x < 0 ? -h.x : h.x, edge === 1 ? 0 : out.y < 0 ? -h.y : h.y,
        edge === 2 ? 0 : out.z < 0 ? -h.z : h.z);
    return out.world(body.axes, out);
}

function along(i, to, m, j, j1, j2, side, a, b) {
    return to[i] + m[3 * i + j] * side + m[3 * i + j1] * a + m[3 * i + j2] * b;
}

export class Manifold {
    constructor() {
        this.normal = new Vec();
        this.count = 0;
        this.axis = -1;
        this.points = Array.from({ length: 4 }, () => ({ fromA: new Vec(), fromB: new Vec(), gap: 0 }));
        this.face = new Outline();
        this.clip = new Outline();
        this.turn = Array(9).fill(0);
        this.size = Array(9).fill(0);
        this.back = Array(9).fill(0);
        this.toA = [0, 0, 0];
        this.toB = [0, 0, 0];
        this.place = [0, 0, 0];
        this.apart = new Vec();
        this.tmp = new Vec();
        this.path = new Vec();
    }

    ground(b) {
        const margin = MARGIN + max(-b.v.y * STEP, 0);
        if (b.low.y > margin || abs(b.at.x) > 150 || abs(b.at.z) > 150) return false;
        this.normal.set(0, 1, 0);
        this.axis = -1;
        if (b.ball) {
            this.count = 1;
            const p = this.points[0];
            p.fromA.set(b.at.x, 0, b.at.z);
            p.fromB.set(0, -b.half.x, 0);
            p.gap = b.at.y - b.half.x;
            return true;
        }
        // Take just the four lowest corners, even for a thin, buried box.
        const all = this.face;
        all.n = 0;
        for (let i = 0; i < 8; i++) {
            const p = this.tmp.copy(b.at).add(b.axes[0], i & 4 ? b.half.x : -b.half.x)
                .add(b.axes[1], i & 2 ? b.half.y : -b.half.y).add(b.axes[2], i & 1 ? b.half.z : -b.half.z);
            all.add(p.x, p.z, p.y);
        }
        this.count = 0;
        for (let k = 0; k < 4; k++) {
            let best = 0;
            for (let i = 1; i < all.n; i++) if (all.points[i].gap < all.points[best].gap) best = i;
            const c = all.points[best];
            if (c.gap > margin) break;
            const p = this.points[this.count++];
            p.fromA.set(c.u, c.gap * 0.5, c.v);
            p.fromB.sub(p.fromA, b.at);
            p.gap = c.gap;
            all.points[best] = all.points[--all.n];
            all.points[all.n] = c;
        }
        return this.count > 0;
    }

    collide(a, b, hint) {
        this.apart.sub(b.at, a.at);
        if (!a.ball && !b.ball) return this.boxes(a, b, hint);
        this.count = 1;
        this.axis = -1;
        if (!a.ball || !b.ball) return a.ball ? this.ballBox(a, b, true) : this.ballBox(b, a, false);
        const distance = length(this.apart), gap = distance - a.half.x - b.half.x;
        if (gap > MARGIN) return false;
        if (distance > 1e-6) this.normal.scale(this.apart, 1 / distance);
        else this.normal.set(0, 1, 0);
        const p = this.points[0];
        p.fromA.scale(this.normal, a.half.x);
        p.fromB.scale(this.normal, -b.half.x);
        p.gap = gap;
        return true;
    }

    ballBox(ball, box, first) {
        const middle = this.tmp.sub(ball.at, box.at);
        middle.local(box.axes, middle);
        const radius = ball.half.x, h = box.half, p = this.points[0], n = this.normal;
        const onBox = first ? p.fromB : p.fromA, onBall = first ? p.fromA : p.fromB;
        onBox.set(clamp(middle.x, -h.x, h.x), clamp(middle.y, -h.y, h.y), clamp(middle.z, -h.z, h.z));
        const distance = length(n.sub(middle, onBox));
        if (distance <= 1e-6) {
            const x = h.x - abs(middle.x), y = h.y - abs(middle.y), z = h.z - abs(middle.z);
            if (x <= y && x <= z) n.set(middle.x < 0 ? -1 : 1, 0, 0);
            else if (y <= z) n.set(0, middle.y < 0 ? -1 : 1, 0);
            else n.set(0, 0, middle.z < 0 ? -1 : 1);
            p.gap = -min(x, y, z) - radius;
            onBox.copy(middle);
        } else if (distance - radius <= MARGIN) {
            n.scale(n, 1 / distance);
            p.gap = distance - radius;
        } else {
            // Sweep a fast ball along its path so it cannot tunnel through a pane.
            const path = this.path.sub(ball.v, box.v);
            path.local(box.axes, path).scale(path, STEP);
            let enter = 0, leave = 1, axis = -1;
            for (let i = 0; i < 3; i++) {
                const reach = h.get(i) + radius, move = path.get(i), from = middle.get(i);
                if (abs(move) < 1e-9) {
                    if (abs(from) > reach) return false;
                    continue;
                }
                const edge = move < 0 ? reach : -reach, t = (edge - from) / move;
                if (t > enter) { enter = t; axis = i; }
                leave = min(leave, (-edge - from) / move);
            }
            if (axis < 0 || enter > leave) return false;
            const side = path.get(axis) < 0 ? 1 : -1;
            n.set(axis === 0 ? side : 0, axis === 1 ? side : 0, axis === 2 ? side : 0);
            onBox.copy(middle).add(path, enter);
            if (axis === 0) onBox.x = side * h.x;
            else if (axis === 1) onBox.y = side * h.y;
            else onBox.z = side * h.z;
            p.gap = side * middle.get(axis) - h.get(axis) - radius;
        }
        n.world(box.axes, n);
        onBox.world(box.axes, onBox);
        onBall.scale(n, -radius);
        if (first) n.scale(n, -1);
        return true;
    }

    boxes(a, b, hint) {
        const { apart, toA, toB, turn, size } = this, ha = a.extents, hb = b.extents;
        for (let i = 0; i < 3; i++) {
            toB[i] = dot(a.axes[i], apart);
            toA[i] = -dot(b.axes[i], apart);
            for (let j = 0; j < 3; j++) {
                const t = dot(a.axes[i], b.axes[j]);
                turn[3 * i + j] = t;
                size[3 * i + j] = abs(t);
            }
        }
        // Separating-axis tests along faces, then edge pairs. Prefer last step's face.
        let best = -Infinity, face = 0;
        for (let i = 0; i < 3; i++) {
            const r = 3 * i;
            const gap = abs(toB[i]) - (ha[i] + hb[0] * size[r] + hb[1] * size[r + 1] + hb[2] * size[r + 2]);
            if (gap > MARGIN) return false;
            const score = gap + (i === hint ? 0.005 : 0);
            if (score > best) { best = score; face = i; }
        }
        for (let j = 0; j < 3; j++) {
            const gap = abs(toA[j]) - (hb[j] + ha[0] * size[j] + ha[1] * size[3 + j] + ha[2] * size[6 + j]);
            if (gap > MARGIN) return false;
            const score = gap + (3 + j === hint ? 0.005 : -0.004);
            if (score > best) { best = score; face = 3 + j; }
        }
        let edge = -Infinity, ia = 0, ib = 0;
        for (let i = 0; i < 3; i++) {
            const i1 = (i + 1) % 3, i2 = (i + 2) % 3;
            for (let j = 0; j < 3; j++) {
                const t = turn[3 * i + j], l2 = 1 - t * t;
                if (l2 < 0.003) continue;
                const j1 = (j + 1) % 3, j2 = (j + 2) % 3;
                const u = 3 * i1 + j, v = 3 * i2 + j, s = 3 * i + j1, r = 3 * i + j2;
                const middle = abs(toB[i2] * turn[u] - toB[i1] * turn[v]);
                const span = ha[i1] * size[v] + ha[i2] * size[u] + hb[j1] * size[r] + hb[j2] * size[s];
                const inv = 1 / sqrt(l2), gap = (middle - span) * inv;
                if (gap > MARGIN) return false;
                if (min(size[u], size[v], size[s], size[r]) <= 0.1 / inv) continue;
                if (gap > edge) { edge = gap; ia = i; ib = j; }
            }
        }
        if (edge > best + 0.004) {
            const ea = a.axes[ia], eb = b.axes[ib], n = this.normal.cross(ea, eb);
            n.scale(n, (dot(n, apart) < 0 ? -1 : 1) / length(n));
            const p = this.points[0], pa = edgeCentre(p.fromA, a, ia, n), pb = edgeCentre(p.fromB, b, ib, n);
            pb.sub(apart, pb);
            const between = this.tmp.sub(pb, pa);
            const cos = turn[3 * ia + ib], x = dot(between, ea), y = dot(between, eb), k = 1 / (1 - cos * cos);
            pa.add(ea, (x - cos * y) * k);
            pb.add(eb, (cos * x - y) * k);
            pa.add(pb).scale(pa, 0.5);
            pb.sub(pa, apart);
            p.gap = edge;
            this.count = 1;
            this.axis = -1;
            return true;
        }
        this.axis = face;
        if (face < 3) return this.sharedFace(a, hb, toB, turn, face, true);
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) this.back[3 * i + j] = turn[3 * j + i];
        return this.sharedFace(b, ha, toA, this.back, face - 3, false);
    }

    sharedFace(box, other, to, m, k, first) {
        const h = box.extents, sign = to[k] < 0 ? -1 : 1;
        let j = 0;
        for (let i = 1; i < 3; i++) if (abs(m[3 * k + i]) > abs(m[3 * k + j])) j = i;
        const u = (k + 1) % 3, v = (k + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
        const side = sign * m[3 * k + j] > 0 ? -other[j] : other[j];
        const { face, clip, place } = this;
        face.n = 0;
        for (let i = 0; i < 4; i++) {
            const a = i === 1 || i === 2 ? other[j1] : -other[j1], b = i < 2 ? -other[j2] : other[j2];
            face.add(along(u, to, m, j, j1, j2, side, a, b), along(v, to, m, j, j1, j2, side, a, b),
                sign * along(k, to, m, j, j1, j2, side, a, b) - h[k]);
        }
        for (let s = -1; s <= 1; s += 2) {
            clip.cut(face, true, s, h[u]);
            face.cut(clip, false, s, h[v]);
        }
        const shared = face.four(clip);
        this.count = shared.n;
        this.normal.scale(box.axes[k], first ? sign : -sign);
        for (let i = 0; i < this.count; i++) {
            const c = shared.points[i], p = this.points[i];
            place[u] = c.u; place[v] = c.v; place[k] = sign * (h[k] + c.gap * 0.5);
            const local = this.tmp.set(place[0], place[1], place[2]);
            if (first) p.fromB.sub(p.fromA.world(box.axes, local), this.apart);
            else p.fromA.copy(p.fromB.world(box.axes, local)).add(this.apart);
            p.gap = c.gap;
        }
        return this.count > 0;
    }
}

// Fraction of a line before first contact, or 2 on a miss.
export function meet(b, from, d, offset) {
    const o = offset.sub(from, b.at);
    if (b.ball) {
        const aa = dot(d, d), halfB = dot(o, d), c = dot(o, o) - b.half.x * b.half.x;
        const under = halfB * halfB - aa * c;
        if (under < 0 || aa === 0) return 2;
        const t = (-halfB - sqrt(under)) / aa;
        return t < 0 ? 2 : t;
    }
    let enter = -1, leave = 2;
    for (let i = 0; i < 3; i++) {
        const h = b.extents[i], origin = dot(o, b.axes[i]), step = dot(d, b.axes[i]);
        if (abs(step) < 1e-9) {
            if (abs(origin) > h) return 2;
            continue;
        }
        const side = step < 0 ? h : -h;
        enter = max(enter, (side - origin) / step);
        leave = min(leave, (-side - origin) / step);
    }
    return enter < 0 || enter > leave ? 2 : enter;
}
