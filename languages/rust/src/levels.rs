//! Places a level's parts. The rules never look at the level again once it is built.

use crate::math::{Vec3, v3};
use crate::phys::{self, Slot};
use crate::rules::{Game, Material};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Cottage,
    Footbridge,
    Watchtower,
    Siege,
}

const FRAME_FORCE: f32 = 60000.0;
const BOARD_FORCE: f32 = 9000.0;

impl Level {
    pub fn from_index(i: i32) -> Level {
        match i {
            0 => Level::Cottage,
            1 => Level::Footbridge,
            2 => Level::Watchtower,
            _ => Level::Siege,
        }
    }

    pub fn shots(self) -> u32 {
        match self {
            Level::Cottage | Level::Watchtower => 3,
            Level::Footbridge => 2,
            Level::Siege => 8,
        }
    }

    /// Answers `None` if the physics world runs out of room.
    pub fn build(self, game: &mut Game) -> Option<()> {
        match self {
            Level::Cottage => cottage(game, 0.0, 0.0),
            Level::Footbridge => bridge(game, 0.0, -2.0, 5),
            Level::Watchtower => tower(game, 0.0, 0.0, 20),
            Level::Siege => {
                tower(game, -7.0, 0.0, 20)?;
                bridge(game, 9.0, -2.0, 5)?;
                tower(game, -14.0, -8.0, 20)?;
                tower(game, -1.0, -12.0, 20)?;
                tower(game, 7.0, -14.0, 20)?;
                tower(game, -21.0, 0.0, 20)
            }
        }
    }
}

fn timber(g: &mut Game, at: Vec3, half: Vec3) -> Option<Slot> {
    g.add_part(at, half, 0.0, Material::Timber)
}

fn join(a: Slot, b: Slot, at: Vec3, force: f32) {
    phys::weld(Some(a), b, at, force);
}

/// A post in two halves, so it can snap in the middle. Answers the upper half.
fn post(g: &mut Game, x: f32, z: f32, h: f32, r: f32) -> Option<Slot> {
    let low = timber(g, v3(x, h * 0.25, z), v3(r, h * 0.25, r))?;
    let high = timber(g, v3(x, h * 0.75, z), v3(r, h * 0.25, r))?;
    phys::weld(None, low, v3(x, 0.0, z), FRAME_FORCE);
    join(low, high, v3(x, h * 0.5, z), FRAME_FORCE);
    Some(high)
}

/// A 4.5 m square tower. Each row turns the corner the other way, so the blocks interlock.
fn tower(g: &mut Game, x: f32, z: f32, rows: u32) -> Option<()> {
    let (along_x, along_z) = (v3(0.5, 0.25, 0.25), v3(0.25, 0.25, 0.5));
    for r in 0..rows {
        let y = 0.25 + r as f32 * 0.5;
        let shift = if r % 2 == 1 { 0.5 } else { 0.0 };
        for i in 0..4 {
            let a = -1.75 + i as f32 + shift;
            g.add_part(v3(x + a, y, z - 2.0), along_x, 0.0, Material::Stone)?;
            g.add_part(v3(x + 2.0, y, z + a), along_z, 0.0, Material::Stone)?;
            g.add_part(v3(x - a, y, z + 2.0), along_x, 0.0, Material::Stone)?;
            g.add_part(v3(x - 2.0, y, z - a), along_z, 0.0, Material::Stone)?;
        }
    }
    Some(())
}

/// A timber trestle bridge along x: 4 m spans, 5 m high, with an 800 kg cart in the middle.
fn bridge(g: &mut Game, x: f32, z: f32, spans: u32) -> Option<()> {
    let (h, r) = (5.0, 0.15);
    let x0 = x - spans as f32 * 2.0;
    let mut last: [Option<Slot>; 2] = [None; 2];
    for i in 0..=spans {
        let px = x0 + i as f32 * 4.0;
        let tops = [post(g, px, z - 1.0, h, r)?, post(g, px, z + 1.0, h, r)?];
        let brace = timber(g, v3(px, 3.1, z), v3(0.09, r, 1.0 - r))?;
        join(brace, tops[0], v3(px, 3.1, z - 1.0 + r), FRAME_FORCE);
        join(brace, tops[1], v3(px, 3.1, z + 1.0 - r), FRAME_FORCE);
        for (top, (last, bz)) in tops.into_iter().zip(last.iter_mut().zip([z - 1.0, z + 1.0])) {
            if i == spans {
                if let Some(last) = *last {
                    join(last, top, v3(px, h, bz), FRAME_FORCE);
                }
                continue;
            }
            let near = timber(g, v3(px + 1.0, h + r, bz), v3(1.0, r, r))?;
            join(top, near, v3(px, h, bz), FRAME_FORCE);
            if let Some(last) = *last {
                join(last, near, v3(px, h + r, bz), FRAME_FORCE);
            }
            let far = timber(g, v3(px + 3.0, h + r, bz), v3(1.0, r, r))?;
            join(near, far, v3(px + 2.0, h + r, bz), FRAME_FORCE);
            *last = Some(far);
        }
    }
    for i in 0..spans * 8 {
        timber(g, v3(x0 + 0.25 + i as f32 * 0.5, h + 2.0 * r + 0.05, z), v3(0.24, 0.05, 1.2))?;
    }
    g.add_part(v3(x, h + 2.0 * r + 0.6, z), v3(1.0, 0.5, 0.6), 0.0, Material::Cart)?;
    Some(())
}

/// A one-storey timber cottage, 5 m by 4 m, with boarded walls and a pitched roof.
fn cottage(g: &mut Game, x: f32, z: f32) -> Option<()> {
    let (h, r, rise) = (2.6, 0.12, 1.4);
    let eave = h + 2.0 * r;
    let mut posts = [[0; 3]; 2];
    let mut beams = [[0; 2]; 2];
    let mut ridge = [0; 2];
    for side in 0..2 {
        let wz = if side == 0 { z - 2.0 } else { z + 2.0 };
        for (i, slot) in posts[side].iter_mut().enumerate() {
            *slot = post(g, x - 2.5 + i as f32 * 2.5, wz, h, r)?;
        }
        for i in 0..2 {
            let bx = x - 1.25 + i as f32 * 2.5;
            let (left, right) = (posts[side][i], posts[side][i + 1]);
            let beam = timber(g, v3(bx, h + r, wz), v3(1.25, r, r))?;
            join(left, beam, v3(bx - 1.25, h, wz), FRAME_FORCE);
            join(right, beam, v3(bx + 1.25, h, wz), FRAME_FORCE);
            beams[side][i] = beam;
            // The front wall, nearest the cannon, leaves a doorway on the left.
            let first_board = if side == 1 && i == 0 { 8 } else { 0 };
            for b in first_board..10 {
                let y = 0.13 + b as f32 * 0.255;
                let board = timber(g, v3(bx, y, wz), v3(1.12, 0.12, 0.03))?;
                join(left, board, v3(bx - 1.12, y, wz), BOARD_FORCE);
                join(right, board, v3(bx + 1.12, y, wz), BOARD_FORCE);
            }
        }
    }
    for end in 0..3 {
        let ex = x - 2.5 + end as f32 * 2.5;
        let tie = timber(g, v3(ex, h + r, z), v3(r, r, 1.88))?;
        join(posts[0][end], tie, v3(ex, h, z - 1.88), FRAME_FORCE);
        join(posts[1][end], tie, v3(ex, h, z + 1.88), FRAME_FORCE);
        let king = timber(g, v3(ex, eave + rise * 0.5 - 0.1, z), v3(0.08, rise * 0.5 - 0.1, 0.08))?;
        join(tie, king, v3(ex, eave, z), FRAME_FORCE);
        if end > 0 {
            let beam = timber(g, v3(ex - 1.25, eave + rise - 0.1, z), v3(1.25, 0.1, 0.1))?;
            join(king, beam, v3(ex, eave + rise - 0.2, z), FRAME_FORCE);
            ridge[end - 1] = beam;
        }
    }
    join(ridge[0], ridge[1], v3(x, eave + rise - 0.1, z), FRAME_FORCE);
    let slope = phys::atan2(rise, 2.0);
    let (run, drop) = (phys::cos(slope) * 1.3, phys::sin(slope) * 1.3);
    for i in 0..10 {
        let bx = x - 2.25 + i as f32 * 0.5;
        let half = if i < 5 { 0 } else { 1 };
        for (side, s) in [-1.0, 1.0].into_iter().enumerate() {
            let at = v3(bx, eave + rise + 0.09 - drop, z + s * run);
            let board = g.add_part(at, v3(0.24, 0.03, 1.25), s * slope, Material::Timber)?;
            join(ridge[half], board, v3(bx, eave + rise, z), BOARD_FORCE);
            join(beams[side][half], board, v3(bx, eave, z + s * 2.0), BOARD_FORCE);
        }
    }
    Some(())
}
