use std::ops::{Add, Mul, Sub};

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

/// Column-major, as WebGL expects.
pub type Mat4 = [f32; 16];

pub fn mul(a: &Mat4, b: &Mat4) -> Mat4 {
    std::array::from_fn(|i| {
        let (c, r) = (i / 4, i % 4);
        (0..4).fold(0.0, |sum, k| sum + a[k * 4 + r] * b[c * 4 + k])
    })
}

#[rustfmt::skip]
pub fn look(eye: Vec3, dir: Vec3) -> Mat4 {
    let s = dir.cross(v3(0.0, 1.0, 0.0)).unit();
    let u = s.cross(dir);
    [
        s.x, u.x, -dir.x, 0.0,
        s.y, u.y, -dir.y, 0.0,
        s.z, u.z, -dir.z, 0.0,
        -s.dot(eye), -u.dot(eye), dir.dot(eye), 1.0,
    ]
}

#[rustfmt::skip]
pub fn perspective(half_tan: f32, aspect: f32, near: f32, far: f32) -> Mat4 {
    let f = 1.0 / half_tan;
    [
        f / aspect, 0.0, 0.0, 0.0,
        0.0, f, 0.0, 0.0,
        0.0, 0.0, (far + near) / (near - far), -1.0,
        0.0, 0.0, 2.0 * far * near / (near - far), 0.0,
    ]
}

#[rustfmt::skip]
pub fn ortho(half: f32, near: f32, far: f32) -> Mat4 {
    [
        1.0 / half, 0.0, 0.0, 0.0,
        0.0, 1.0 / half, 0.0, 0.0,
        0.0, 0.0, 2.0 / (near - far), 0.0,
        0.0, 0.0, (far + near) / (near - far), 1.0,
    ]
}
