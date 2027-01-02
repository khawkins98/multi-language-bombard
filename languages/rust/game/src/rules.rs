//! Everything the game decides. Nothing in this file draws.

use crate::levels::Level;
use crate::page::{Look, Sound};
use crate::phys::{self, Hit, Pose, Slot};
use crate::sound::play;
use math::{Quat, Vec3, atan2, cos, sin, v3};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Material {
    Timber,
    Stone,
    Cart,
    Cloth,
    Brick,
    Glass,
    Rubble,
    Dummy,
    Shot(ShotKind),
}

pub struct MaterialSpec {
    pub density: f32,
    pub friction: f32,
    pub strength: f32,
    pub shade: f32,
    pub look: Look,
}

impl Material {
    pub fn spec(self) -> MaterialSpec {
        let (density, friction, strength, shade, look) = match self {
            Material::Timber => (600.0, 0.5, 200000.0, 0.62, Look::Timber),
            Material::Cloth => (80.0, 0.5, 5000.0, 0.9, Look::Cloth),
            Material::Cart => (333.0, 0.6, 400000.0, 0.42, Look::Cart),
            Material::Brick => (1800.0, 0.7, 150000.0, 0.7, Look::Brick),
            Material::Glass => (1000.0, 0.4, 5000.0, 0.8, Look::Glass),
            Material::Dummy => (900.0, 0.6, 40000.0, 0.75, Look::Dummy),
            Material::Stone | Material::Rubble | Material::Shot(_) => (2400.0, 0.7, 500000.0, 0.8, Look::Stone),
        };
        MaterialSpec { density, friction, strength, shade, look }
    }
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum ShotKind {
    #[default]
    IronBall,
    Boulder,
    Bomb,
    Bouncy,
    Grapeshot,
}

pub struct ShotSpec {
    pub speed: f32,
    pub radius: f32,
    pub density: f32,
    pub bounce: f32,
    pub crack: f32,
    pub shade: f32,
    /// Balls in one shot.
    pub count: usize,
}

impl ShotKind {
    pub fn from_index(i: i32) -> ShotKind {
        match i {
            1 => ShotKind::Boulder,
            2 => ShotKind::Bomb,
            3 => ShotKind::Bouncy,
            4 => ShotKind::Grapeshot,
            _ => ShotKind::IronBall,
        }
    }

    pub fn spec(self) -> ShotSpec {
        let (speed, radius, density, bounce, crack, shade, count) = match self {
            ShotKind::IronBall => (45.0, 0.355, 7000.0, 0.0, 2.0, 0.16, 1),
            ShotKind::Boulder => (35.0, 0.72, 2600.0, 0.0, 1.2, 0.5, 1),
            ShotKind::Bomb => (35.0, 0.36, 1000.0, 0.0, 2.5, 0.3, 1),
            ShotKind::Bouncy => (40.0, 0.5, 1500.0, 0.9, 0.0, 0.7, 1),
            ShotKind::Grapeshot => (60.0, 0.09, 7000.0, 0.0, 0.0, 0.16, 40),
        };
        ShotSpec { speed, radius, density, bounce, crack, shade, count }
    }
}

#[derive(Clone, Copy)]
pub struct Part {
    pub half: Vec3,
    /// Counts towards the score. 0 for shots and dummies.
    pub mass: f32,
    pub shade: f32,
    pub material: Material,
    pub look: Look,
    pub live: bool,
    /// A shot that has already done its damage.
    pub spent: bool,
    pub generation: u8,
}

#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum Phase {
    Settling(u32),
    Playing,
    Ending(u32),
    #[default]
    Finished,
}

struct Fuse {
    slot: Slot,
    left: u32,
}

pub struct Dummy {
    pub head: Slot,
    /// Of the head when play starts.
    height: f32,
    down: bool,
}

impl Dummy {
    pub fn new(head: Slot) -> Dummy {
        Dummy { head, height: 0.0, down: false }
    }
}

#[derive(Default)]
pub struct Game {
    pub parts: Vec<Part>,
    pub poses: Vec<Pose>,
    fuses: Vec<Fuse>,
    pub dummies: Vec<Dummy>,
    pub phase: Phase,
    free_play: bool,
    pub picked: ShotKind,
    pub shots_left: u32,
    pub bombs_left: u32,
    pub reload: u32,
    pub cracked: u32,
    start_total: f32,
    pub score: f32,
    pub eye: Vec3,
    pub yaw: f32,
    pub pitch: f32,
    pub kick: f32,
    pub step_offset: f32,
    pub flying: bool,
    vertical_speed: f32,
    pub ring: Vec3,
}

const EYE: Vec3 = v3(0.0, 2.5, 30.0);
const MOVE_STEP: f32 = 0.2;
const MOVE_LIMIT: f32 = 60.0;
const SETTLE_STEPS: u32 = 150;
const ENDING_STEPS: u32 = 400;
const RELOAD_STEPS: u32 = 60;
const FUSE_STEPS: u32 = 90;
const CRACK_SPEED: f32 = 10.0;
const BLAST_RADIUS: f32 = 4.0;
const BLAST_IMPULSE: f32 = 4000.0;
const DOWN_DROP: f32 = 0.6;

// How wide a shot of many balls starts, how deep, and how fast it spreads.
const CLUSTER_RADIUS: f32 = 0.55;
const CLUSTER_STEP: f32 = 0.25;
const SPREAD: f32 = 4.0;

impl Game {
    pub fn new() -> Game {
        Game { eye: EYE, pitch: 0.06, ..Game::default() }
    }

    pub fn start(&mut self, level: Level, free_play: bool) {
        phys::reset();
        phys::hold(true); // Nothing breaks while the level comes to rest under its own weight.
        *self = Game {
            phase: Phase::Settling(SETTLE_STEPS),
            free_play,
            picked: self.picked,
            shots_left: level.shots(),
            bombs_left: 1,
            ..Game::new()
        };
        level.build(self);
        self.read_poses();
        self.move_ring();
    }

    pub fn add_part(&mut self, at: Vec3, half: Vec3, material: Material) -> Slot {
        self.add_turned_part(at, Quat::default(), half, material)
    }

    pub fn add_turned_part(&mut self, at: Vec3, turn: Quat, half: Vec3, material: Material) -> Slot {
        let m = material.spec();
        let slot = phys::block(at, turn, half, m.density, m.friction, m.strength);
        // A small repeatable variation, so neighbouring pieces read as separate.
        let shade = m.shade + (slot * 37 % 11) as f32 * 0.012;
        let mass = if material == Material::Dummy { 0.0 } else { 8.0 * half.x * half.y * half.z * m.density };
        self.parts.push(Part { half, mass, shade, material, look: m.look, live: true, spent: false, generation: 0 });
        slot
    }

    fn read_poses(&mut self) {
        self.poses.resize(self.parts.len(), Pose::default());
        phys::poses(&mut self.poses);
    }

    // ------------------------------------------------------------ aiming

    pub fn aim_dir(&self) -> Vec3 {
        let c = cos(self.pitch);
        v3(sin(self.yaw) * c, sin(self.pitch), -cos(self.yaw) * c)
    }

    pub fn barrel_base(&self) -> Vec3 {
        let tilt = (self.pitch + 0.08).min(0.0);
        let ahead = 2.4 * cos(tilt) + 1.4 * sin(tilt);
        let rise = 2.4 * sin(tilt) - 1.4 * cos(tilt);
        v3(self.eye.x + sin(self.yaw) * ahead, self.eye.y + rise, self.eye.z - cos(self.yaw) * ahead)
    }

    fn muzzle(&self) -> Vec3 {
        let end = self.barrel_base() + self.aim_dir() * 2.2;
        if end.y >= 0.8 {
            return end;
        }
        self.eye + (end - self.eye) * ((self.eye.y - 0.8) / (self.eye.y - end.y))
    }

    /// Where a shot is after a time in flight, if nothing gets in the way.
    pub fn flight(&self, time: f32) -> Vec3 {
        let p = self.muzzle() + self.aim_dir() * (self.picked.spec().speed * time);
        v3(p.x, p.y - 5.0 * time * time, p.z)
    }

    /// Follows the shot's path to the first thing it meets.
    fn move_ring(&mut self) {
        let mut from = self.muzzle();
        for i in 1..=60 {
            let to = self.flight(i as f32 * 0.05);
            if let Some(point) = phys::ray(from, to) {
                self.ring = point;
                return;
            }
            from = to;
        }
        self.ring = from;
    }

    pub fn turn(&mut self, dx: f32, dy: f32) {
        self.yaw += dx;
        while self.yaw > std::f32::consts::PI {
            self.yaw -= std::f32::consts::TAU;
        }
        while self.yaw < -std::f32::consts::PI {
            self.yaw += std::f32::consts::TAU;
        }
        self.pitch = (self.pitch + dy).clamp(-1.42, 1.52);
        self.move_ring();
    }

    // Clip a vertical line against the three pairs of faces of each live box.
    // The projected foot radius also covers gaps between neighbouring planks.
    fn clearance(&self, x: f32, z: f32, rise: f32) -> (f32, f32) {
        let (mut floor, mut ceiling) = (EYE.y, MOVE_LIMIT);
        for (part, pose) in self.parts.iter().zip(&self.poses) {
            if !part.live || part.mass == 0.0 || part.material == Material::Cloth { continue; }
            let h = part.half;
            let (dx, dz, span) = (x - pose.at.x, z - pose.at.z, h.x + h.y + h.z + 0.5);
            if dx.abs() > span || dz.abs() > span { continue; }
            let (mut lo, mut hi) = (-span, span);
            let mut clip = |a: f32, b: f32, c: f32, half: f32| {
                let offset = a * dx + c * dz;
                let extent = half + 0.28 * (a * a + c * c).sqrt();
                if b.abs() < 0.0001 { return offset.abs() <= extent; }
                let (centre, reach) = (-offset / b, extent / b.abs());
                lo = lo.max(centre - reach);
                hi = hi.min(centre + reach);
                lo <= hi
            };
            let Quat { x: u, y: v, z: w, w: t } = pose.turn;
            if !clip(1.0-2.0*(v*v+w*w), 2.0*(u*v+t*w), 2.0*(u*w-t*v), h.x)
                || !clip(2.0*(u*v-t*w), 1.0-2.0*(u*u+w*w), 2.0*(v*w+t*u), h.y)
                || !clip(2.0*(u*w+t*v), 2.0*(v*w-t*u), 1.0-2.0*(u*u+v*v), h.z) { continue; }
            let top = pose.at.y + hi + EYE.y;
            let bottom = pose.at.y + lo - 0.15;
            // Debris can land inside the player. Leave a vertical escape route.
            if x == self.eye.x && z == self.eye.z && bottom < self.eye.y - 0.02 && top > self.eye.y + rise { continue; }
            if top <= self.eye.y + rise { floor = floor.max(top); }
            else { ceiling = ceiling.min(bottom); }
        }
        (floor, ceiling)
    }

    fn grounded(&self) -> bool {
        !self.flying && self.vertical_speed == 0.0
            && (self.eye.y == EYE.y || self.clearance(self.eye.x, self.eye.z, 0.02).0 >= self.eye.y - 0.02)
    }

    fn vertical(&mut self, target: f32) {
        let (floor, ceiling) = self.clearance(self.eye.x, self.eye.z, 0.02);
        self.eye.y = target.clamp(floor, floor.max(ceiling));
        if self.eye.y != target { self.vertical_speed = 0.0; }
    }

    fn walk(&mut self, x: f32, z: f32, stairs: bool) {
        if x == self.eye.x && z == self.eye.z { return; }
        let (floor, ceiling) = self.clearance(x, z, if stairs { 0.43 } else { 0.02 });
        let y = if stairs && floor >= self.eye.y - 0.43 { floor } else { floor.max(self.eye.y) };
        if y > ceiling + 0.0001 { return; }
        self.step_offset = (self.step_offset + (self.eye.y - y)).clamp(-0.5, (ceiling - y).min(0.5));
        self.eye = v3(x, y, z);
    }

    pub fn jump(&mut self, toggle_flight: bool) {
        if toggle_flight {
            self.flying = !self.flying;
            self.vertical_speed = 0.0;
        } else if self.grounded() {
            self.vertical_speed = 7.0;
        }
    }

    pub fn move_by(&mut self, forward: f32, right: f32, up: f32) {
        if self.flying && up != 0.0 {
            self.vertical(self.eye.y + up.clamp(-1.0, 1.0) * MOVE_STEP);
        }
        let len_sq = forward * forward + right * right;
        if len_sq == 0.0 && (!self.flying || up == 0.0) {
            return;
        }
        let scale = if len_sq > 1.0 { 1.0 / len_sq.sqrt() } else { 1.0 };
        let step = MOVE_STEP * scale;
        let f = forward * step;
        let r = right * step;
        let (sy, cy) = (sin(self.yaw), cos(self.yaw));
        let stairs = self.grounded();
        self.walk(((self.eye.x + sy * f) + cy * r).clamp(-MOVE_LIMIT, MOVE_LIMIT), self.eye.z, stairs);
        self.walk(self.eye.x, ((self.eye.z - cy * f) + sy * r).clamp(-MOVE_LIMIT, MOVE_LIMIT), stairs);
        self.move_ring();
    }

    /// Points the cannon so a shot passes through a target, allowing for the drop.
    pub fn aim_at(&mut self, target: Vec3) {
        let speed = self.picked.spec().speed;
        self.yaw = atan2(target.x - self.eye.x, self.eye.z - target.z);
        if self.pitch.abs() > 0.75 {
            self.pitch = 0.06;
        }
        for _ in 0..4 {
            let d = target - self.muzzle();
            let flat = (d.x * d.x + d.z * d.z).sqrt();
            let time = flat / (speed * cos(self.pitch));
            self.pitch = atan2(d.y + 5.0 * time * time, flat);
        }
        self.move_ring();
    }

    pub fn pick(&mut self, kind: ShotKind) {
        self.picked = kind;
        self.move_ring();
    }

    pub fn fire(&mut self) -> bool {
        let ready = self.phase == Phase::Playing && self.reload == 0 && self.shots_left > 0;
        if !ready || (self.picked == ShotKind::Bomb && self.bombs_left == 0) {
            return false;
        }
        let s = self.picked.spec();
        let (d, start) = (self.aim_dir(), self.muzzle());
        let right = d.cross(v3(0.0, 1.0, 0.0)).unit();
        let up = right.cross(d);
        for i in 0..s.count {
            // Many balls fill a disc in a sunflower pattern, four layers deep.
            let turn = i as f32 * 2.3999631;
            let ring = if s.count == 1 { 0.0 } else { ((i as f32 + 0.5) / s.count as f32).sqrt() };
            let side = right * (cos(turn) * ring) + up * (sin(turn) * ring);
            let at = start + side * CLUSTER_RADIUS + d * ((i % 4) as f32 * CLUSTER_STEP);
            if phys::ball(at, d * s.speed + side * SPREAD, s.radius, s.density, s.bounce).is_none() {
                if i == 0 {
                    return false;
                }
                break;
            }
            self.parts.push(Part {
                half: v3(s.radius, s.radius, s.radius),
                mass: 0.0,
                shade: s.shade,
                material: Material::Shot(self.picked),
                look: Look::Shot,
                live: true,
                spent: false,
                generation: 0,
            });
        }
        self.reload = RELOAD_STEPS;
        self.kick = 1.0;
        play(Sound::Fire, 1000000.0, start);
        if !self.free_play {
            self.shots_left -= 1;
            if self.picked == ShotKind::Bomb {
                self.bombs_left -= 1;
            }
        }
        // A frame can be drawn before the next step, so the new shot needs a position now.
        self.read_poses();
        true
    }

    // ------------------------------------------------------------ damage

    /// Adds a smaller piece of a part, if there is room for it.
    fn add_chunk(&mut self, slot: Slot, at: Vec3, half: Vec3, spall: f32) {
        let part = self.parts[slot];
        let density = part.material.spec().density;
        if phys::chunk(slot, at, half, density, 0.0, spall).is_some() {
            let mass = 8.0 * half.x * half.y * half.z * density;
            self.parts.push(Part { half, mass, material: Material::Rubble, generation: 2, ..part });
        }
    }

    fn remove(&mut self, slot: Slot) {
        phys::remove(slot);
        self.parts[slot].live = false;
    }

    /// Swaps a part for a grid of smaller pieces of itself.
    fn split(&mut self, slot: Slot, [nx, ny, nz]: [i32; 3], spall: f32) {
        let whole = self.parts[slot].half;
        let half = v3(whole.x / nx as f32, whole.y / ny as f32, whole.z / nz as f32);
        let small = half * 0.96; // A little space, so the pieces do not start out pressed together.
        for x in 0..nx {
            for y in 0..ny {
                for z in 0..nz {
                    let at = |i: i32, n: i32, half: f32| (2 * i + 1 - n) as f32 * half;
                    self.add_chunk(slot, v3(at(x, nx, half.x), at(y, ny, half.y), at(z, nz, half.z)), small, spall);
                }
            }
        }
        self.remove(slot);
    }

    /// Breaks a brick or a pane in two along its length, and into this many layers.
    fn halve(&mut self, slot: Slot, layers: i32) {
        let half = self.parts[slot].half;
        self.split(slot, if half.x > half.z { [2, layers, 1] } else { [1, layers, 2] }, 0.0);
    }

    /// Splits a brick, stone or beam at normalized position `t` in `[-0.6, 0.6]` along `axis`.
    fn split_at(&mut self, slot: Slot, axis: usize, t: f32, transfer_joints: bool) {
        let part = self.parts[slot];
        let whole = part.half;
        let full = axis_get(whole, axis);
        let halves = [0.5 * (1.0 + t) * full, 0.5 * (1.0 - t) * full];
        let offsets = [0.5 * (t - 1.0) * full, 0.5 * (t + 1.0) * full];
        let m = part.material.spec();
        let allow_resplit = transfer_joints && (part.generation + 1 < 2) && (self.parts.len() < 10000);
        let mut children: [Option<Slot>; 2] = [None, None];
        for k in 0..2 {
            let mut offset = Vec3::default();
            axis_set(&mut offset, axis, offsets[k]);
            let mut half_k = whole;
            axis_set(&mut half_k, axis, halves[k]);
            let small = half_k * 0.96;
            let child_h = small.x.max(small.y.max(small.z));
            let keep_mat = allow_resplit && child_h >= 0.35;
            let strength = if keep_mat { m.strength } else { 0.0 };
            if let Some(child) = phys::chunk(slot, offset, small, m.density, strength, 0.0) {
                let mass = 8.0 * small.x * small.y * small.z * m.density;
                self.parts.push(Part {
                    half: small,
                    mass,
                    shade: part.shade,
                    material: if keep_mat { part.material } else { Material::Rubble },
                    look: part.look,
                    live: true,
                    spent: false,
                    generation: if keep_mat { part.generation + 1 } else { 2 },
                });
                children[k] = Some(child);
            }
        }
        if transfer_joints {
            phys::transfer_joints(slot, children[0], children[1], axis, t * full);
        }
        self.remove(slot);
    }

    /// Breaks each stone block or brick near a point.
    fn crack(&mut self, at: Vec3, radius: f32) {
        let before = self.cracked;
        for slot in 0..self.parts.len() {
            let part = self.parts[slot];
            if !part.live || !matches!(part.material, Material::Stone | Material::Brick) {
                continue;
            }
            let d = self.poses[slot].at - at;
            if d.dot(d) > radius * radius {
                continue;
            }
            if part.material == Material::Brick {
                self.halve(slot, 1);
            } else {
                for (x, y) in [(-0.11, -0.11), (0.11, -0.11), (-0.11, 0.11), (0.11, 0.11)] {
                    self.add_chunk(slot, v3(x, y, 0.0), v3(0.1, 0.1, 0.1), 0.0);
                }
                self.remove(slot);
            }
            self.cracked += 1;
        }
        if self.cracked > before {
            play(Sound::Crack, 20000.0 * (self.cracked - before) as f32, at);
        }
    }

    fn take_hits(&mut self) {
        let mut buffer = [Hit::default(); 256];
        for hit in phys::hits(&mut buffer) {
            let slot = hit.slot();
            let part = &mut self.parts[slot];
            let Material::Shot(kind) = part.material else { continue };
            if part.spent {
                continue;
            }
            match kind {
                ShotKind::Bomb => {
                    part.spent = true;
                    self.fuses.push(Fuse { slot, left: FUSE_STEPS });
                }
                ShotKind::IronBall | ShotKind::Boulder => {
                    if hit.solid() && hit.speed >= CRACK_SPEED {
                        part.spent = true;
                        self.crack(hit.at, kind.spec().crack);
                    }
                }
                ShotKind::Bouncy | ShotKind::Grapeshot => {}
            }
        }
    }

    /// Glass shatters, brick and stone crush or split, and long beams snap when overloaded.
    fn take_crushed(&mut self) {
        let mut buffer = [phys::Crushed::default(); 256];
        let (mut panes, mut last_glass) = (0, Vec3::default());
        let (mut beams, mut last_beam) = (0, Vec3::default());
        let (mut masonry, mut last_masonry) = (0, Vec3::default());
        for record in phys::crushed(&mut buffer) {
            let slot = record.slot();
            let part = self.parts[slot];
            if !part.live {
                continue;
            }
            match part.material {
                Material::Glass => {
                    self.halve(slot, 3);
                    panes += 1;
                    last_glass = self.poses[slot].at;
                }
                Material::Brick | Material::Stone => {
                    let h = part.half;
                    let axis = long_axis(h);
                    if record.mode > 0.5 && self.parts.len() < 10000 {
                        let min_axis = if h.x <= h.y && h.x <= h.z {
                            0
                        } else if h.y <= h.z {
                            1
                        } else {
                            2
                        };
                        let grid =
                            [if min_axis == 0 { 1 } else { 2 }, if min_axis == 1 { 1 } else { 2 }, if min_axis == 2 { 1 } else { 2 }];
                        self.split(slot, grid, 1.8);
                        self.cracked += 1;
                        masonry += 1;
                        last_masonry = self.poses[slot].at;
                    } else if axis_get(h, axis) >= 0.2 {
                        self.split_at(slot, axis, record.split_along, true);
                        self.cracked += 1;
                        masonry += 1;
                        last_masonry = self.poses[slot].at;
                    }
                }
                Material::Timber => {
                    let axis = long_axis(part.half);
                    if axis_get(part.half, axis) >= 0.35 {
                        self.split_at(slot, axis, record.split_along, true);
                        beams += 1;
                        last_beam = self.poses[slot].at;
                    }
                }
                _ => {}
            }
        }
        if panes > 0 {
            play(Sound::Glass, 3000.0 * panes as f32, last_glass);
        }
        if beams > 0 {
            play(Sound::Snap, 5000.0 * beams as f32, last_beam);
        }
        if masonry > 0 {
            play(Sound::Crack, 12000.0 * masonry as f32, last_masonry);
        }
    }

    fn burn_fuses(&mut self) {
        for fuse in &mut self.fuses {
            fuse.left -= 1;
        }
        let burnt: Vec<Slot> = self.fuses.extract_if(.., |f| f.left == 0).map(|f| f.slot).collect();
        for slot in burnt {
            let at = self.poses[slot].at;
            self.crack(at, ShotKind::Bomb.spec().crack);
            phys::blast(at, BLAST_RADIUS, BLAST_IMPULSE);
            play(Sound::Blast, 5000000.0, at);
            self.remove(slot);
        }
    }

    fn watch_dummies(&mut self) {
        for dummy in &mut self.dummies {
            dummy.down |= self.poses[dummy.head].at.y < dummy.height - DOWN_DROP;
        }
    }

    // ------------------------------------------------------------ scoring and turns

    /// Mass times height, summed over everything except shots and dummies.
    /// A part can fall off the edge of the ground, so nothing counts below zero.
    fn standing(&self) -> f32 {
        let live = self.parts.iter().zip(&self.poses).filter(|(part, _)| part.live);
        live.fold(0.0, |sum, (part, pose)| sum + part.mass * pose.at.y.max(0.0))
    }

    pub fn stars(&self) -> u32 {
        match self.score {
            s if s >= 0.85 => 3,
            s if s >= 0.7 => 2,
            s if s >= 0.5 => 1,
            _ => 0,
        }
    }

    pub fn live_parts(&self) -> usize {
        self.parts.iter().filter(|part| part.live).count()
    }

    pub fn dummies_down(&self) -> usize {
        self.dummies.iter().filter(|dummy| dummy.down).count()
    }

    /// One tick of the rules, after the physics has moved everything.
    pub fn tick(&mut self) {
        self.read_poses();
        self.make_sounds();
        self.take_hits();
        self.take_crushed();
        self.burn_fuses();
        self.read_poses();
        if !self.flying && (self.vertical_speed != 0.0 || self.eye.y > EYE.y) {
            self.vertical_speed -= 0.3;
            self.vertical(self.eye.y + self.vertical_speed / 60.0);
        }
        self.step_offset *= 0.7;
        self.kick *= 0.88;
        self.reload = self.reload.saturating_sub(1);
        let total = self.standing();
        if self.start_total > 0.0 {
            self.score = (1.0 - total / self.start_total).clamp(0.0, 1.0);
        }
        if matches!(self.phase, Phase::Playing | Phase::Ending(_)) {
            self.watch_dummies();
        }
        self.phase = match self.phase {
            Phase::Settling(left) if left > 1 && phys::awake() > 0 => Phase::Settling(left - 1),
            Phase::Settling(_) => {
                phys::hold(false);
                self.start_total = total;
                for dummy in &mut self.dummies {
                    dummy.height = self.poses[dummy.head].at.y;
                }
                Phase::Playing
            }
            Phase::Playing if self.shots_left == 0 => Phase::Ending(ENDING_STEPS),
            Phase::Ending(left) if left > 1 && phys::awake() > 0 => Phase::Ending(left - 1),
            Phase::Ending(_) => Phase::Finished,
            phase @ (Phase::Playing | Phase::Finished) => phase,
        };
        self.move_ring();
    }
}

fn long_axis(half: Vec3) -> usize {
    if half.x >= half.y && half.x >= half.z {
        0
    } else if half.y >= half.z {
        1
    } else {
        2
    }
}

fn axis_get(v: Vec3, axis: usize) -> f32 {
    match axis {
        0 => v.x,
        1 => v.y,
        _ => v.z,
    }
}

fn axis_set(v: &mut Vec3, axis: usize, val: f32) {
    match axis {
        0 => v.x = val,
        1 => v.y = val,
        _ => v.z = val,
    }
}
