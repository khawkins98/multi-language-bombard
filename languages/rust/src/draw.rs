//! Turns the game into draw calls. Nothing in this file changes the game.

use crate::math::{Quat, Vec3, look, mul, ortho, perspective, v3};
use crate::phys;
use crate::rules::{EYE, Game, Material};
use std::f32::consts::{PI, TAU};

mod gl {
    unsafe extern "C" {
        fn gl_mesh(data: *const f32, len: usize);
        fn gl_instances(data: *const f32, len: usize);
        fn gl_begin_shadow(light: *const f32, len: usize);
        fn gl_begin_main(view: *const f32, view_len: usize, light: *const f32, light_len: usize, eye_and_sun: *const f32, len: usize);
        fn gl_draw(first: i32, count: i32, from_instance: i32, instances: i32);
    }

    pub fn mesh(data: &[f32]) {
        unsafe { gl_mesh(data.as_ptr(), data.len()) }
    }

    pub fn instances(data: &[super::Instance]) {
        // Safe because Instance is repr(C) and holds only floats.
        unsafe { gl_instances(data.as_ptr().cast(), size_of_val(data) / size_of::<f32>()) }
    }

    pub fn begin_shadow(light: &[f32]) {
        unsafe { gl_begin_shadow(light.as_ptr(), light.len()) }
    }

    pub fn begin_main(view: &[f32], light: &[f32], eye_and_sun: &[f32]) {
        unsafe { gl_begin_main(view.as_ptr(), view.len(), light.as_ptr(), light.len(), eye_and_sun.as_ptr(), eye_and_sun.len()) }
    }

    pub fn draw(first: i32, count: i32, from_instance: usize, instances: usize) {
        unsafe { gl_draw(first, count, from_instance as i32, instances as i32) }
    }
}

#[derive(Clone, Copy)]
#[repr(C)]
struct Instance {
    at: Vec3,
    turn: Quat,
    half: Vec3,
    shade: f32,
}

pub struct Renderer {
    boxes: Vec<Instance>,
    balls: Vec<Instance>,
    sphere_verts: i32,
    /// Where the landing ring is on screen, from 0 to 1.
    pub ring: (f32, f32),
}

const CUBE_VERTS: i32 = 36;
const RINGS: usize = 12;
const SIDES: usize = 18;
/// The camera looks at where a shot is after this much flat distance.
const LOOK_RANGE: f32 = 23.5;

/// A unit cube, then a unit sphere: position and normal for each corner.
fn build_mesh() -> Vec<f32> {
    let mut m = Vec::new();
    for axis in 0..3 {
        for s in [-1.0, 1.0] {
            for (u, v) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                let (mut p, mut n) = ([0.0; 3], [0.0; 3]);
                p[axis] = s;
                p[(axis + 1) % 3] = u * s;
                p[(axis + 2) % 3] = v;
                n[axis] = s;
                m.extend(p);
                m.extend(n);
            }
        }
    }
    for i in 0..RINGS {
        for j in 0..SIDES {
            for (di, dj) in [(0, 0), (0, 1), (1, 1), (0, 0), (1, 1), (1, 0)] {
                let a = PI * (i + di) as f32 / RINGS as f32;
                let b = TAU * (j + dj) as f32 / SIDES as f32;
                let p = [phys::sin(a) * phys::cos(b), phys::cos(a), phys::sin(a) * phys::sin(b)];
                m.extend(p);
                m.extend(p);
            }
        }
    }
    m
}

impl Renderer {
    pub fn new() -> Renderer {
        let mesh = build_mesh();
        gl::mesh(&mesh);
        let sphere_verts = (mesh.len() / 6) as i32 - CUBE_VERTS;
        Renderer { boxes: Vec::new(), balls: Vec::new(), sphere_verts, ring: (0.0, 0.0) }
    }

    /// Two boxes make an eight-sided barrel, with a breech and two wheels.
    fn put_cannon(&mut self, game: &Game) {
        let d = game.aim_dir();
        let base = game.barrel_base() - d * (game.kick * 0.5);
        let (cy, sy) = (phys::cos(-game.yaw * 0.5), phys::sin(-game.yaw * 0.5));
        let (cp, sp) = (phys::cos(game.pitch * 0.5), phys::sin(game.pitch * 0.5));
        let turn = Quat { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
        // The same turn, then 45 degrees about the barrel's own length.
        let (s, c) = (0.3826834, 0.9238795);
        let turn45 =
            Quat { x: turn.x * c + turn.y * s, y: turn.y * c - turn.x * s, z: turn.w * s + turn.z * c, w: turn.w * c - turn.z * s };
        let (at, half) = (base + d * 0.8, v3(0.17, 0.17, 1.1));
        self.boxes.push(Instance { at, turn, half, shade: 0.24 });
        self.boxes.push(Instance { at, turn: turn45, half, shade: 0.22 });
        self.balls.push(Instance { at: base + d * -0.3, turn, half: v3(0.24, 0.24, 0.24), shade: 0.2 });
        let side = v3(phys::cos(game.yaw), 0.0, phys::sin(game.yaw)) * 0.45;
        let axle = v3(base.x + d.x * 0.5, 0.6, base.z + d.z * 0.5);
        let turn = Quat { x: 0.0, y: sy, z: 0.0, w: cy };
        for at in [axle + side, axle - side] {
            self.balls.push(Instance { at, turn, half: v3(0.08, 0.6, 0.6), shade: 0.4 });
        }
    }

    fn put_parts(&mut self, game: &Game) {
        for (part, pose) in game.parts.iter().zip(&game.poses).filter(|(part, _)| part.live) {
            let list = if matches!(part.material, Material::Shot(_)) { &mut self.balls } else { &mut self.boxes };
            list.push(Instance { at: pose.at, turn: pose.turn, half: part.half, shade: part.shade });
        }
    }

    fn draw_all(&self, boxes: usize) {
        gl::draw(0, CUBE_VERTS, 0, boxes);
        gl::draw(CUBE_VERTS, self.sphere_verts, boxes, self.balls.len());
    }

    pub fn draw(&mut self, game: &Game, aspect: f32) {
        self.boxes.clear();
        self.balls.clear();
        self.boxes.push(Instance { at: v3(0.0, -1.0, 0.0), turn: Quat::default(), half: v3(150.0, 1.0, 150.0), shade: 0.66 });
        self.put_cannon(game);
        self.put_parts(game);
        let boxes = self.boxes.len();
        self.boxes.extend_from_slice(&self.balls);
        gl::instances(&self.boxes);

        let sun = v3(0.45, 0.75, 0.5).unit();
        let light = mul(&ortho(34.0, 1.0, 140.0), &look(v3(-2.0, 2.0, 4.0) + sun * 70.0, sun * -1.0));
        gl::begin_shadow(&light);
        self.draw_all(boxes);

        // Keep about the same width in view on a tall phone as on a wide screen, within reason.
        let half_tan = (0.62 / aspect).clamp(0.42, 0.85);
        let eye = v3(EYE.x, EYE.y + game.kick * 0.04, EYE.z + game.kick * 0.12);
        let target = game.flight(LOOK_RANGE / (game.picked.spec().speed * phys::cos(game.pitch)));
        let view = mul(&perspective(half_tan, aspect, 0.1, 400.0), &look(eye, (target - eye).unit()));
        gl::begin_main(&view, &light, &[eye.x, eye.y, eye.z, sun.x, sun.y, sun.z]);
        self.draw_all(boxes);

        let r = game.ring;
        let row = |i: usize| view[i] * r.x + view[i + 4] * r.y + view[i + 8] * r.z + view[i + 12];
        let w = row(3);
        self.ring = (row(0) / w * 0.5 + 0.5, 0.5 - row(1) / w * 0.5);
    }
}
