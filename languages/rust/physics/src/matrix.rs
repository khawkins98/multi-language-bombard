//! Rotations, symmetric matrices and float ordering.

use math::{Quat, Vec3, v3};
use std::ops::{Add, Mul};

pub fn least(a: f32, b: f32) -> f32 {
    if a < b { a } else { b }
}

pub fn most(a: f32, b: f32) -> f32 {
    if a > b { a } else { b }
}

pub fn abs_v(v: Vec3) -> Vec3 {
    v3(v.x.abs(), v.y.abs(), v.z.abs())
}

pub fn length(v: Vec3) -> f32 {
    v.dot(v).sqrt()
}

/// A rotation, by columns: where the axes of a turned part point.
#[derive(Clone, Copy, Default)]
pub struct Axes {
    pub cols: [Vec3; 3],
}

impl Axes {
    pub fn mul_vec(self, v: Vec3) -> Vec3 {
        self.cols[0] * v.x + self.cols[1] * v.y + self.cols[2] * v.z
    }

    pub fn to_local(self, v: Vec3) -> Vec3 {
        v3(self.cols[0].dot(v), self.cols[1].dot(v), self.cols[2].dot(v))
    }
}

pub fn axes_of(q: Quat) -> Axes {
    let (xx, yy, zz) = (q.x * q.x, q.y * q.y, q.z * q.z);
    let (xy, xz, yz) = (q.x * q.y, q.x * q.z, q.y * q.z);
    let (wx, wy, wz) = (q.w * q.x, q.w * q.y, q.w * q.z);
    Axes {
        cols: [
            v3(1.0 - 2.0 * (yy + zz), 2.0 * (xy + wz), 2.0 * (xz - wy)),
            v3(2.0 * (xy - wz), 1.0 - 2.0 * (xx + zz), 2.0 * (yz + wx)),
            v3(2.0 * (xz + wy), 2.0 * (yz - wx), 1.0 - 2.0 * (xx + yy)),
        ],
    }
}

pub fn mul_quat(a: Quat, b: Quat) -> Quat {
    Quat {
        x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
        y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
        z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
        w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    }
}

pub fn reversed(q: Quat) -> Quat {
    Quat { x: -q.x, y: -q.y, z: -q.z, w: q.w }
}

pub fn unit_quat(q: Quat) -> Quat {
    let k = 1.0 / (q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w).sqrt();
    Quat { x: q.x * k, y: q.y * k, z: q.z * k, w: q.w * k }
}

/// A symmetric matrix, such as how hard something is to turn.
#[derive(Clone, Copy, Default)]
pub struct Sym3 {
    pub xx: f32,
    pub yy: f32,
    pub zz: f32,
    pub xy: f32,
    pub xz: f32,
    pub yz: f32,
}

impl Mul<Vec3> for Sym3 {
    type Output = Vec3;
    fn mul(self, v: Vec3) -> Vec3 {
        v3(
            self.xx * v.x + self.xy * v.y + self.xz * v.z,
            self.xy * v.x + self.yy * v.y + self.yz * v.z,
            self.xz * v.x + self.yz * v.y + self.zz * v.z,
        )
    }
}

impl Add for Sym3 {
    type Output = Sym3;
    fn add(self, b: Sym3) -> Sym3 {
        Sym3 { xx: self.xx + b.xx, yy: self.yy + b.yy, zz: self.zz + b.zz, xy: self.xy + b.xy, xz: self.xz + b.xz, yz: self.yz + b.yz }
    }
}

pub fn inverse(m: Sym3) -> Sym3 {
    let xx = m.yy * m.zz - m.yz * m.yz;
    let xy = m.xz * m.yz - m.xy * m.zz;
    let xz = m.xy * m.yz - m.xz * m.yy;
    let d = m.xx * xx + m.xy * xy + m.xz * xz;
    let k = if d > 0.0 { 1.0 / d } else { 0.0 };
    Sym3 {
        xx: xx * k,
        yy: (m.xx * m.zz - m.xz * m.xz) * k,
        zz: (m.xx * m.yy - m.xy * m.xy) * k,
        xy: xy * k,
        xz: xz * k,
        yz: (m.xy * m.xz - m.xx * m.yz) * k,
    }
}

/// `d` along each axis of a turned part, as seen from the world.
pub fn turned(a: Axes, d: Vec3) -> Sym3 {
    let (x, y, z) = (a.cols[0] * d.x, a.cols[1] * d.y, a.cols[2] * d.z);
    Sym3 {
        xx: x.x * a.cols[0].x + y.x * a.cols[1].x + z.x * a.cols[2].x,
        yy: x.y * a.cols[0].y + y.y * a.cols[1].y + z.y * a.cols[2].y,
        zz: x.z * a.cols[0].z + y.z * a.cols[1].z + z.z * a.cols[2].z,
        xy: x.x * a.cols[0].y + y.x * a.cols[1].y + z.x * a.cols[2].y,
        xz: x.x * a.cols[0].z + y.x * a.cols[1].z + z.x * a.cols[2].z,
        yz: x.y * a.cols[0].z + y.y * a.cols[1].z + z.y * a.cols[2].z,
    }
}

/// How much a push at `r` from the middle moves that same point by turning the part.
pub fn at_arm(inertia: Sym3, r: Vec3) -> Sym3 {
    let x = (inertia * v3(0.0, r.z, -r.y)).cross(r);
    let y = (inertia * v3(-r.z, 0.0, r.x)).cross(r);
    let z = (inertia * v3(r.y, -r.x, 0.0)).cross(r);
    Sym3 { xx: x.x, yy: y.y, zz: z.z, xy: x.y, xz: x.z, yz: y.z }
}
