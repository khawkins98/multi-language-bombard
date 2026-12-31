//! Safe wrappers over what the page supplies; see ../CONTRACT.md.

use crate::math::{Quat, Vec3};

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Instance {
    pub at: Vec3,
    pub turn: Quat,
    pub half: Vec3,
    pub shade: f32,
}

/// The numbers are in ../CONTRACT.md.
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
}

unsafe extern "C" {
    fn gl_mesh(data: *const f32, len: usize);
    fn gl_instances(data: *const Instance, count: usize);
    fn gl_begin_shadow(light: *const f32, len: usize);
    fn gl_begin_main(view: *const f32, view_len: usize, light: *const f32, light_len: usize, eye_and_sun: *const f32, len: usize);
    safe fn gl_draw(first: i32, count: i32, from_instance: i32, instances: i32);
    pub safe fn snd_play(sound: Sound, energy: f32, x: f32, y: f32, z: f32);
}

pub fn mesh(data: &[f32]) {
    unsafe { gl_mesh(data.as_ptr(), data.len()) }
}

pub fn instances(data: &[Instance]) {
    unsafe { gl_instances(data.as_ptr(), data.len()) }
}

pub fn begin_shadow(light: &[f32]) {
    unsafe { gl_begin_shadow(light.as_ptr(), light.len()) }
}

pub fn begin_main(view: &[f32], light: &[f32], eye_and_sun: &[f32]) {
    unsafe { gl_begin_main(view.as_ptr(), view.len(), light.as_ptr(), light.len(), eye_and_sun.as_ptr(), eye_and_sun.len()) }
}

pub fn draw(first: i32, count: i32, from_instance: usize, instances: usize) {
    gl_draw(first, count, from_instance as i32, instances as i32);
}
