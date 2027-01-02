//! Lists what the graphics module should draw. Nothing in this file changes the game.

use crate::page::{self, Camera, Look, Shape, Thing};
use crate::phys;
use crate::rules::{Game, Material, ShotKind};
use math::{Quat, cos, sin, v3};

const MAX_WEAPON: usize = 32;

#[derive(Default)]
pub struct DrawingList {
    things: Vec<Thing>,
    stress: Vec<[f32; 8]>,
}

impl DrawingList {
    fn put_weapon(&mut self, game: &Game) {
        let d = game.aim_dir();
        let mut mount = game.barrel_base();
        mount.y += game.step_offset;
        let base = mount - d * (game.kick * 0.5);
        let (cy, sy) = (cos(-game.yaw * 0.5), sin(-game.yaw * 0.5));
        let (cp, sp) = (cos(game.pitch * 0.5), sin(game.pitch * 0.5));
        let q = Quat { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
        let right = v3(cos(game.yaw), 0.0, sin(game.yaw));
        let up = right.cross(d);
        let loaded = game.reload == 0 && game.shots_left > 0 && (game.picked != ShotKind::Bomb || game.bombs_left > 0);
        let mut model = [Thing::default(); MAX_WEAPON];
        for part in page::weapon(game.picked as u32, loaded, &mut model) {
            let p = part.at;
            part.at = base + right * p.x + up * p.y + d * p.z;
            let (s, c) = (part.turn.z, part.turn.w);
            part.turn = Quat { x: q.x * c + q.y * s, y: q.y * c - q.x * s, z: q.w * s + q.z * c, w: q.w * c - q.z * s };
            self.things.push(*part);
        }
        let side = right * 0.55;
        let axle = v3(base.x + d.x * 0.5, mount.y - 0.5, base.z + d.z * 0.5);
        let upright = Quat { x: 0.0, y: sy, z: 0.0, w: cy };
        for at in [axle + side, axle - side] {
            self.things.push(Thing::new(at, upright, v3(0.08, 0.6, 0.6), 0.4, Shape::Ball, Look::Shot));
        }
    }

    pub fn draw(&mut self, game: &Game, show_stress: bool) {
        self.things.clear();
        self.things.reserve(game.parts.len() + 3 + MAX_WEAPON);
        self.things.push(Thing::new(v3(0.0, -1.0, 0.0), Quat::default(), v3(150.0, 1.0, 150.0), 0.66, Shape::Box, Look::Ground));
        self.put_weapon(game);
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
            game.eye.y + game.step_offset + game.kick * 0.04,
            game.eye.z + cos(game.yaw) * (game.kick * 0.12),
        );
        let look = game.pitch - 0.1;
        let c = cos(look);
        let direction = v3(sin(game.yaw) * c, sin(look), -cos(game.yaw) * c);
        page::frame(&self.things, &Camera { eye, direction });
    }
}
