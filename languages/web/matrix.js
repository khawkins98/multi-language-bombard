// The solver keeps its vectors, rotations and inertia matrices between steps.
// Each operation writes to the receiver, so temporaries are explicit and reusable.
export const STEP = 1 / 60, SUB = STEP / 6, MARGIN = 0.008;

export function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
export function length(a) { return Math.sqrt(dot(a, a)); }
export function clamp(a, lo, hi) { return Math.min(Math.max(a, lo), hi); }
export function dist2(a, b) {
    const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z;
    return x * x + y * y + z * z;
}

export class Vec {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    get(i) { return i === 0 ? this.x : i === 1 ? this.y : this.z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    copy(a) { return this.set(a.x, a.y, a.z); }
    zero() { return this.set(0, 0, 0); }
    sub(a, b) { return this.set(a.x - b.x, a.y - b.y, a.z - b.z); }
    scale(a, k) { return this.set(a.x * k, a.y * k, a.z * k); }
    add(a, k = 1) { return this.set(this.x + a.x * k, this.y + a.y * k, this.z + a.z * k); }
    cross(a, b) { return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
    local(axes, v) { return this.set(dot(axes[0], v), dot(axes[1], v), dot(axes[2], v)); }
    world(axes, v) {
        const a = axes[0], b = axes[1], c = axes[2];
        return this.set(a.x * v.x + b.x * v.y + c.x * v.z,
            a.y * v.x + b.y * v.y + c.y * v.z, a.z * v.x + b.z * v.y + c.z * v.z);
    }
    mul(m, v) {
        return this.set(m.xx * v.x + m.xy * v.y + m.xz * v.z,
            m.xy * v.x + m.yy * v.y + m.yz * v.z, m.xz * v.x + m.yz * v.y + m.zz * v.z);
    }
}

export class Quat {
    constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
    mul(a, b) {
        const x = a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y;
        const y = a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x;
        const z = a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w;
        this.w = a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z;
        this.x = x; this.y = y; this.z = z;
        return this;
    }
    reverse(q) {
        this.x = -q.x; this.y = -q.y; this.z = -q.z; this.w = q.w;
        return this;
    }
    rotate(d) {
        const { x, y, z, w } = this;
        const a = x + 0.5 * (d.x * w + d.y * z - d.z * y);
        const b = y + 0.5 * (-d.x * z + d.y * w + d.z * x);
        const c = z + 0.5 * (d.x * y - d.y * x + d.z * w);
        const f = w - 0.5 * (d.x * x + d.y * y + d.z * z);
        const k = 1 / Math.sqrt(a * a + b * b + c * c + f * f);
        this.x = a * k; this.y = b * k; this.z = c * k; this.w = f * k;
    }
    axes(out) {
        const { x, y, z, w } = this;
        out[0].set(1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y));
        out[1].set(2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x));
        out[2].set(2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y));
    }
}

// Symmetric 3 by 3 matrix.
export class Sym {
    constructor() { this.xx = this.yy = this.zz = this.xy = this.xz = this.yz = 0; }
    turned(axes, d) {
        const x = axes[0], y = axes[1], z = axes[2];
        const xx = x.x * d.x, xy = x.y * d.x, xz = x.z * d.x;
        const yx = y.x * d.y, yy = y.y * d.y, yz = y.z * d.y;
        const zx = z.x * d.z, zy = z.y * d.z, zz = z.z * d.z;
        this.xx = xx * x.x + yx * y.x + zx * z.x;
        this.yy = xy * x.y + yy * y.y + zy * z.y;
        this.zz = xz * x.z + yz * y.z + zz * z.z;
        this.xy = xx * x.y + yx * y.y + zx * z.y;
        this.xz = xx * x.z + yx * y.z + zx * z.z;
        this.yz = xy * x.z + yy * y.z + zy * z.z;
    }
    sum(a, b) {
        this.xx = a.xx + b.xx; this.yy = a.yy + b.yy; this.zz = a.zz + b.zz;
        this.xy = a.xy + b.xy; this.xz = a.xz + b.xz; this.yz = a.yz + b.yz;
    }
    // Add how much a push at r moves the same point by turning the part.
    addArm(m, r) {
        const { x, y, z } = r;
        const ax = m.xy * z - m.xz * y, ay = m.yy * z - m.yz * y, az = m.yz * z - m.zz * y;
        const bx = m.xz * x - m.xx * z, by = m.yz * x - m.xy * z, bz = m.zz * x - m.xz * z;
        this.xx += ay * z - az * y;
        this.yy += bz * x - bx * z;
        this.zz += (m.xx * y - m.xy * x) * y - (m.xy * y - m.yy * x) * x;
        this.xy += az * x - ax * z;
        this.xz += ax * y - ay * x;
        this.yz += bx * y - by * x;
    }
    invert() {
        const { xx, yy, zz, xy, xz, yz } = this;
        const a = yy * zz - yz * yz, b = xz * yz - xy * zz, c = xy * yz - xz * yy;
        const d = xx * a + xy * b + xz * c, k = d > 0 ? 1 / d : 0;
        this.xx = a * k; this.yy = (xx * zz - xz * xz) * k; this.zz = (xx * yy - xy * xy) * k;
        this.xy = b * k; this.xz = c * k; this.yz = (xy * xz - xx * yz) * k;
    }
}
