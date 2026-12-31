//! Everything the game decides. Nothing in this file draws.

use crate::levels::Level;
use crate::math::{Vec3, v3};
use crate::phys::{self, Hit, Pose, Slot};
use crate::sound::{Sound, play};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Material {
    Timber,
    Stone,
    Cart,
    Rubble,
    Shot(ShotKind),
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ShotKind {
    IronBall,
    Boulder,
    Bomb,
    Bouncy,
}

pub struct ShotSpec {
    pub speed: f32,
    pub radius: f32,
    pub density: f32,
    pub bounce: f32,
    pub crack: f32,
    pub shade: f32,
}

impl ShotKind {
    pub fn from_index(i: i32) -> ShotKind {
        match i {
            1 => ShotKind::Boulder,
            2 => ShotKind::Bomb,
            3 => ShotKind::Bouncy,
            _ => ShotKind::IronBall,
        }
    }

    pub fn spec(self) -> ShotSpec {
        match self {
            ShotKind::IronBall => ShotSpec { speed: 45.0, radius: 0.355, density: 7000.0, bounce: 0.0, crack: 2.0, shade: 0.16 },
            ShotKind::Boulder => ShotSpec { speed: 35.0, radius: 0.72, density: 2600.0, bounce: 0.0, crack: 1.2, shade: 0.5 },
            ShotKind::Bomb => ShotSpec { speed: 35.0, radius: 0.36, density: 1000.0, bounce: 0.0, crack: 2.5, shade: 0.3 },
            ShotKind::Bouncy => ShotSpec { speed: 40.0, radius: 0.5, density: 1500.0, bounce: 0.9, crack: 0.0, shade: 0.7 },
        }
    }
}

#[derive(Clone, Copy)]
pub struct Part {
    pub half: Vec3,
    pub mass: f32,
    pub shade: f32,
    pub material: Material,
    pub live: bool,
    /// A shot that has already done its damage.
    pub spent: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Phase {
    Settling(u32),
    Playing,
    Ending(u32),
    Finished,
}

struct Fuse {
    slot: Slot,
    left: u32,
}

pub struct Game {
    pub parts: Vec<Part>,
    pub poses: Vec<Pose>,
    fuses: Vec<Fuse>,
    pub phase: Phase,
    free_play: bool,
    pub picked: ShotKind,
    pub shots_left: u32,
    pub bombs_left: u32,
    pub reload: u32,
    pub cracked: u32,
    start_total: f32,
    pub score: f32,
    pub yaw: f32,
    pub pitch: f32,
    pub kick: f32,
    pub ring: Vec3,
}

pub const EYE: Vec3 = v3(0.0, 2.5, 30.0);
const SETTLE_STEPS: u32 = 150;
const ENDING_STEPS: u32 = 400;
const RELOAD_STEPS: u32 = 60;
const FUSE_STEPS: u32 = 90;
const CRACK_SPEED: f32 = 10.0;
const BLAST_RADIUS: f32 = 4.0;
const BLAST_IMPULSE: f32 = 4000.0;

impl Default for Game {
    fn default() -> Game {
        Game {
            parts: Vec::new(),
            poses: Vec::new(),
            fuses: Vec::new(),
            phase: Phase::Finished,
            free_play: false,
            picked: ShotKind::IronBall,
            shots_left: 0,
            bombs_left: 0,
            reload: 0,
            cracked: 0,
            start_total: 0.0,
            score: 0.0,
            yaw: 0.0,
            pitch: 0.06,
            kick: 0.0,
            ring: Vec3::default(),
        }
    }
}

impl Game {
    pub fn start(&mut self, level: Level, free_play: bool) {
        phys::reset();
        *self = Game {
            phase: Phase::Settling(SETTLE_STEPS),
            free_play,
            picked: self.picked,
            shots_left: level.shots(),
            bombs_left: 1,
            ..Game::default()
        };
        // A full world leaves the level part-built, which is still playable.
        let _ = level.build(self);
        self.read_poses();
        self.move_ring();
    }

    pub fn add_part(&mut self, at: Vec3, half: Vec3, tilt: f32, material: Material) -> Option<Slot> {
        let (density, friction, base) = match material {
            Material::Timber => (600.0, 0.5, 0.62),
            Material::Cart => (333.0, 0.6, 0.42),
            Material::Stone | Material::Rubble | Material::Shot(_) => (2400.0, 0.7, 0.8),
        };
        let slot = phys::block(at, half, tilt, density, friction)?;
        // A small repeatable variation, so neighbouring pieces read as separate.
        let shade = base + (slot * 37 % 11) as f32 * 0.012;
        let mass = 8.0 * half.x * half.y * half.z * density;
        self.parts.push(Part { half, mass, shade, material, live: true, spent: false });
        Some(slot)
    }

    fn read_poses(&mut self) {
        self.poses.resize(self.parts.len(), Pose::default());
        phys::poses(&mut self.poses);
    }

    // ------------------------------------------------------------ aiming

    pub fn aim_dir(&self) -> Vec3 {
        let c = phys::cos(self.pitch);
        v3(phys::sin(self.yaw) * c, phys::sin(self.pitch), -phys::cos(self.yaw) * c)
    }

    pub fn barrel_base(&self) -> Vec3 {
        v3(EYE.x + phys::sin(self.yaw) * 2.4, EYE.y - 1.4, EYE.z - phys::cos(self.yaw) * 2.4)
    }

    fn muzzle(&self) -> Vec3 {
        self.barrel_base() + self.aim_dir() * 2.2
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
        self.yaw = (self.yaw + dx).clamp(-0.95, 0.95);
        self.pitch = (self.pitch + dy).clamp(-0.08, 0.75);
        self.move_ring();
    }

    /// Points the cannon so a shot passes through a target, allowing for the drop.
    pub fn aim_at(&mut self, target: Vec3) {
        let speed = self.picked.spec().speed;
        self.yaw = phys::atan2(target.x - EYE.x, EYE.z - target.z);
        for _ in 0..4 {
            let d = target - self.muzzle();
            let flat = (d.x * d.x + d.z * d.z).sqrt();
            let time = flat / (speed * phys::cos(self.pitch));
            self.pitch = phys::atan2(d.y + 5.0 * time * time, flat);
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
        if phys::ball(self.muzzle(), self.aim_dir() * s.speed, s.radius, s.density, s.bounce).is_none() {
            return false;
        }
        self.parts.push(Part {
            half: v3(s.radius, s.radius, s.radius),
            mass: 0.0,
            shade: s.shade,
            material: Material::Shot(self.picked),
            live: true,
            spent: false,
        });
        self.reload = RELOAD_STEPS;
        self.kick = 1.0;
        play(Sound::Fire, 1000000.0, self.muzzle());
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

    /// Swaps each stone block near a point for four smaller chunks.
    fn crack(&mut self, at: Vec3, radius: f32) {
        let before = self.cracked;
        for slot in 0..self.parts.len() {
            let part = self.parts[slot];
            if !part.live || part.material != Material::Stone {
                continue;
            }
            let d = self.poses[slot].at - at;
            if d.dot(d) > radius * radius {
                continue;
            }
            for (ox, oy) in [(-0.11, -0.11), (0.11, -0.11), (-0.11, 0.11), (0.11, 0.11)] {
                if phys::chunk(slot, ox, oy, 0.1, 2400.0).is_some() {
                    let half = v3(0.1, 0.1, 0.1);
                    self.parts.push(Part { half, mass: 19.2, shade: part.shade, material: Material::Rubble, live: true, spent: false });
                }
            }
            phys::remove(slot);
            self.parts[slot].live = false;
            self.cracked += 1;
        }
        if self.cracked > before {
            play(Sound::Crack, 20000.0 * (self.cracked - before) as f32, at);
        }
    }

    fn take_hits(&mut self) {
        let mut buffer = [Hit::default(); 64];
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
                ShotKind::Bouncy => {}
            }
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
            phys::remove(slot);
            self.parts[slot].live = false;
        }
    }

    // ------------------------------------------------------------ scoring and turns

    /// Mass times height, summed over everything except the shots.
    /// A part knocked off the edge of the ground falls for ever, so nothing counts below zero.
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

    /// One tick of the rules, after the physics has moved everything.
    pub fn tick(&mut self) {
        self.read_poses();
        self.make_sounds();
        self.take_hits();
        self.burn_fuses();
        self.read_poses();
        self.kick *= 0.88;
        self.reload = self.reload.saturating_sub(1);
        let total = self.standing();
        if self.start_total > 0.0 {
            self.score = (1.0 - total / self.start_total).clamp(0.0, 1.0);
        }
        self.phase = match self.phase {
            Phase::Settling(left) if left > 1 => Phase::Settling(left - 1),
            Phase::Settling(_) => {
                self.start_total = total;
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
