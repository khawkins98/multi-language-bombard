//! Vectors, rotations and trigonometry, shared by the three modules.

use std::f32::consts::{FRAC_2_PI, FRAC_PI_2, PI};
use std::ops::{Add, Mul, Neg, Sub};

#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct Vec3 {
    pub x: f32,
    pub y: f32,
    pub z: f32,
}

pub const fn v3(x: f32, y: f32, z: f32) -> Vec3 {
    Vec3 { x, y, z }
}

impl Add for Vec3 {
    type Output = Vec3;
    fn add(self, b: Vec3) -> Vec3 {
        v3(self.x + b.x, self.y + b.y, self.z + b.z)
    }
}

impl Sub for Vec3 {
    type Output = Vec3;
    fn sub(self, b: Vec3) -> Vec3 {
        v3(self.x - b.x, self.y - b.y, self.z - b.z)
    }
}

impl Neg for Vec3 {
    type Output = Vec3;
    fn neg(self) -> Vec3 {
        v3(-self.x, -self.y, -self.z)
    }
}

impl Mul<f32> for Vec3 {
    type Output = Vec3;
    fn mul(self, k: f32) -> Vec3 {
        v3(self.x * k, self.y * k, self.z * k)
    }
}

impl Vec3 {
    pub fn dot(self, b: Vec3) -> f32 {
        self.x * b.x + self.y * b.y + self.z * b.z
    }

    pub fn cross(self, b: Vec3) -> Vec3 {
        v3(self.y * b.z - self.z * b.y, self.z * b.x - self.x * b.z, self.x * b.y - self.y * b.x)
    }

    pub fn unit(self) -> Vec3 {
        self * (1.0 / self.dot(self).sqrt())
    }
}

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Quat {
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub w: f32,
}

impl Default for Quat {
    fn default() -> Quat {
        Quat { x: 0.0, y: 0.0, z: 0.0, w: 1.0 }
    }
}

/// Sine or cosine by the formula in CONTRACT.md, so that every language gets the same bits.
fn wave(x: f32, quarters: i32) -> f32 {
    let k = (x * FRAC_2_PI + 0.5).floor();
    let r = (x - k * FRAC_PI_2) + k * 4.371139e-8;
    let s = r * r;
    let q = (k as i32 + quarters) & 3;
    let v = if q & 1 == 1 {
        1.0 + s * (-0.5 + s * (0.041666638 + s * -0.0013888378))
    } else {
        r + r * s * (-0.16666667 + s * (0.008333331 + s * -0.00019840874))
    };
    if q & 2 == 2 { -v } else { v }
}

pub fn sin(x: f32) -> f32 {
    wave(x, 0)
}

pub fn cos(x: f32) -> f32 {
    wave(x, 1)
}

pub fn atan2(y: f32, x: f32) -> f32 {
    let (ax, ay) = (x.abs(), y.abs());
    let (low, high) = if ax < ay { (ax, ay) } else { (ay, ax) };
    if high == 0.0 {
        return 0.0;
    }
    let a = low / high;
    let s = a * a;
    let mut r = a * (0.999866 + s * (-0.3302995 + s * (0.180141 + s * (-0.085133 + s * 0.0208351))));
    if ay > ax {
        r = FRAC_PI_2 - r;
    }
    if x < 0.0 {
        r = PI - r;
    }
    if y < 0.0 { -r } else { r }
}
