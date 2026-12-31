//! Lists what the graphics module should draw. Nothing in this file changes the game.

use crate::page::{self, Camera, Look, Shape, Thing};
use crate::phys;
use crate::rules::{Game, Material};
use math::{Quat, cos, sin, v3};

/// The camera looks at where a shot is after this much flat distance.
const LOOK_RANGE: f32 = 23.5;

#[derive(Default)]
pub struct DrawingList {
    things: Vec<Thing>,
    stress: Vec<[f32; 8]>,
}

impl DrawingList {
    /// Two boxes make an eight-sided barrel, with a breech and two wheels.
    fn put_cannon(&mut self, game: &Game) {
        let d = game.aim_dir();
        let base = game.barrel_base() - d * (game.kick * 0.5);
        let (cy, sy) = (cos(-game.yaw * 0.5), sin(-game.yaw * 0.5));
        let (cp, sp) = (cos(game.pitch * 0.5), sin(game.pitch * 0.5));
        let q = Quat { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
        // The same turn, then 45 degrees about the barrel's own length.
        let (s, c) = (0.3826834, 0.9238795);
        let q45 = Quat { x: q.x * c + q.y * s, y: q.y * c - q.x * s, z: q.w * s + q.z * c, w: q.w * c - q.z * s };
        let (mid, barrel) = (base + d * 0.8, v3(0.17, 0.17, 1.1));
        self.things.push(Thing::new(mid, q, barrel, 0.24, Shape::Box, Look::Metal));
        self.things.push(Thing::new(mid, q45, barrel, 0.22, Shape::Box, Look::Metal));
        self.things.push(Thing::new(base + d * -0.3, q, v3(0.24, 0.24, 0.24), 0.2, Shape::Ball, Look::Shot));
        let side = v3(cos(game.yaw), 0.0, sin(game.yaw)) * 0.45;
        let axle = v3(base.x + d.x * 0.5, 0.6, base.z + d.z * 0.5);
        let upright = Quat { x: 0.0, y: sy, z: 0.0, w: cy };
        for at in [axle + side, axle - side] {
            self.things.push(Thing::new(at, upright, v3(0.08, 0.6, 0.6), 0.4, Shape::Ball, Look::Shot));
        }
    }

    pub fn draw(&mut self, game: &Game, show_stress: bool) {
        self.things.clear();
        self.things.reserve(game.parts.len() + 6);
        self.things.push(Thing::new(v3(0.0, -1.0, 0.0), Quat::default(), v3(150.0, 1.0, 150.0), 0.66, Shape::Box, Look::Ground));
        self.put_cannon(game);
        self.stress.resize(game.parts.len(), [0.0; 8]);
        phys::stress(&mut self.stress);
        let live = game.parts.iter().zip(&game.poses).zip(&self.stress).filter(|((part, _), _)| part.live);
        if show_stress {
            self.things.extend(live.map(|((part, pose), &stress)| {
                let shape = if matches!(part.material, Material::Shot(_)) { Shape::Ball } else { Shape::Box };
                Thing::new(pose.at, pose.turn, part.half, part.shade, shape, part.look).stressed(stress)
            }));
        } else {
            self.things.extend(live.map(|((part, pose), &stress)| {
                let shape = if matches!(part.material, Material::Shot(_)) { Shape::Ball } else { Shape::Box };
                Thing::new(pose.at, pose.turn, part.half, part.shade, shape, part.look).damaged(stress[7])
            }));
        }
        let eye = v3(
            game.eye.x - sin(game.yaw) * (game.kick * 0.12),
            game.eye.y + game.kick * 0.04,
            game.eye.z + cos(game.yaw) * (game.kick * 0.12),
        );
        let target = game.flight(LOOK_RANGE / (game.picked.spec().speed * cos(game.pitch)));
        page::frame(&self.things, &Camera { eye, direction: (target - eye).unit() });
    }
}
