const Vec3 = @import("../math.zig").Vec3;
const Quat = @import("../math.zig").Quat;
const vec = Vec3.init;

// Columns point along the axes of a turned part.
pub const Axes = struct {
    cols: [3]Vec3,

    pub fn from(q: Quat) Axes {
        const xx = q.x * q.x;
        const yy = q.y * q.y;
        const zz = q.z * q.z;
        const xy = q.x * q.y;
        const xz = q.x * q.z;
        const yz = q.y * q.z;
        const wx = q.w * q.x;
        const wy = q.w * q.y;
        const wz = q.w * q.z;
        return .{ .cols = .{
            vec(1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy)),
            vec(2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx)),
            vec(2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy)),
        } };
    }
    pub fn apply(m: *const Axes, v: Vec3) Vec3 {
        return m.cols[0].mul(v.x).add(m.cols[1].mul(v.y)).add(m.cols[2].mul(v.z));
    }
    pub fn local(m: *const Axes, v: Vec3) Vec3 {
        return vec(m.cols[0].dot(v), m.cols[1].dot(v), m.cols[2].dot(v));
    }
    pub fn span(m: *const Axes, v: Vec3) Vec3 {
        return m.cols[0].abs().mul(v.x).add(m.cols[1].abs().mul(v.y)).add(m.cols[2].abs().mul(v.z));
    }
};

// A symmetric matrix, such as a body's inverse inertia.
pub const Sym3 = struct {
    xx: f32 = 0,
    yy: f32 = 0,
    zz: f32 = 0,
    xy: f32 = 0,
    xz: f32 = 0,
    yz: f32 = 0,
    fn init(xx: f32, yy: f32, zz: f32, xy: f32, xz: f32, yz: f32) Sym3 {
        return .{ .xx = xx, .yy = yy, .zz = zz, .xy = xy, .xz = xz, .yz = yz };
    }
    pub fn apply(m: *const Sym3, v: Vec3) Vec3 {
        return vec(m.xx * v.x + m.xy * v.y + m.xz * v.z, m.xy * v.x + m.yy * v.y + m.yz * v.z, m.xz * v.x + m.yz * v.y + m.zz * v.z);
    }
    pub fn add(a: Sym3, b: Sym3) Sym3 {
        return init(a.xx + b.xx, a.yy + b.yy, a.zz + b.zz, a.xy + b.xy, a.xz + b.xz, a.yz + b.yz);
    }
    pub fn inverse(m: Sym3) Sym3 {
        const xx = m.yy * m.zz - m.yz * m.yz;
        const xy = m.xz * m.yz - m.xy * m.zz;
        const xz = m.xy * m.yz - m.xz * m.yy;
        const d = m.xx * xx + m.xy * xy + m.xz * xz;
        const k: f32 = if (d > 0) 1 / d else 0;
        return init(xx * k, (m.xx * m.zz - m.xz * m.xz) * k, (m.xx * m.yy - m.xy * m.xy) * k, xy * k, xz * k, (m.xy * m.xz - m.xx * m.yz) * k);
    }
    pub fn turned(m: *const Axes, d: Vec3) Sym3 {
        const a, const b, const c = m.cols;
        const x = a.mul(d.x);
        const y = b.mul(d.y);
        const z = c.mul(d.z);
        return init(
            x.x * a.x + y.x * b.x + z.x * c.x,
            x.y * a.y + y.y * b.y + z.y * c.y,
            x.z * a.z + y.z * b.z + z.z * c.z,
            x.x * a.y + y.x * b.y + z.x * c.y,
            x.x * a.z + y.x * b.z + z.x * c.z,
            x.y * a.z + y.y * b.z + z.y * c.z,
        );
    }
    // How much pushing at r moves that point by turning the part.
    pub fn atArm(m: *const Sym3, r: Vec3) Sym3 {
        const x = m.apply(vec(0, r.z, -r.y)).cross(r);
        const y = m.apply(vec(-r.z, 0, r.x)).cross(r);
        const z = m.apply(vec(r.y, -r.x, 0)).cross(r);
        return init(x.x, y.y, z.z, x.y, x.z, y.z);
    }
};
