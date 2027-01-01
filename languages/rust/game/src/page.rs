//! What the graphics module and the page offer the game; see ../../CONTRACT.md.

use math::{Quat, Vec3};

#[derive(Clone, Copy)]
#[repr(u8)]
pub enum Shape {
    Box,
    Ball,
}

#[derive(Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum Look {
    Ground,
    Timber,
    Brick,
    Stone,
    Glass,
    Metal,
    Dummy,
    Shot,
    Cart,
    Cloth,
}

/// `stress` runs from 0 to 1, or is this to keep the thing's own colour.
pub const NO_STRESS: f32 = -1.0;

/// One thing to draw: twenty-one floats.
#[repr(C)]
pub struct Thing {
    at: Vec3,
    turn: Quat,
    half: Vec3,
    shade: f32,
    shape: f32,
    look: f32,
    stress_neg: [f32; 3],
    stress_pos: [f32; 3],
    stress_mid: f32,
    damage: f32,
}

impl Thing {
    pub fn new(at: Vec3, turn: Quat, half: Vec3, shade: f32, shape: Shape, look: Look) -> Thing {
        Thing {
            at,
            turn,
            half,
            shade,
            shape: shape as u8 as f32,
            look: look as u8 as f32,
            stress_neg: [NO_STRESS; 3],
            stress_pos: [NO_STRESS; 3],
            stress_mid: 0.0,
            damage: 0.0,
        }
    }

    pub fn stressed(self, vals: [f32; 8]) -> Thing {
        Thing {
            stress_neg: [vals[0], vals[1], vals[2]],
            stress_pos: [vals[3], vals[4], vals[5]],
            stress_mid: vals[6],
            damage: vals[7],
            ..self
        }
    }

    pub fn damaged(self, damage: f32) -> Thing {
        Thing { damage, ..self }
    }
}

#[repr(C)]
pub struct Camera {
    pub eye: Vec3,
    pub direction: Vec3,
}

/// The numbers are in ../../CONTRACT.md.
#[derive(Clone, Copy)]
#[repr(i32)]
pub enum Sound {
    Fire,
    Timber,
    Stone,
    Ground,
    Bounce,
    Snap,
    Crack,
    Blast,
    Glass,
}

unsafe extern "C" {
    fn gfx_frame(things: *const Thing, count: usize, camera: *const Camera);
    pub safe fn snd_play(sound: Sound, energy: f32, x: f32, y: f32, z: f32);
}

pub fn frame(things: &[Thing], camera: &Camera) {
    unsafe { gfx_frame(things.as_ptr(), things.len(), camera) }
}
