//! What the player hears. The page makes the sounds; the numbers are in ../CONTRACT.md.

use crate::math::Vec3;
use crate::phys::{self, Knock};
use crate::rules::{Game, Material, ShotKind};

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
    safe fn snd_play(sound: Sound, energy: f32, x: f32, y: f32, z: f32);
}

/// Joules. Anything softer is not worth hearing.
const QUIET: f32 = 20.0;

pub fn play(sound: Sound, energy: f32, at: Vec3) {
    snd_play(sound, energy, at.x, at.y, at.z);
}

/// The livelier of the two materials decides what a knock sounds like.
fn knock_sound(a: Material, b: Material) -> Sound {
    use Material::*;
    match (a, b) {
        (Shot(ShotKind::Bouncy), _) | (_, Shot(ShotKind::Bouncy)) => Sound::Bounce,
        (Stone | Rubble, _) | (_, Stone | Rubble) => Sound::Stone,
        (Timber | Cart, _) | (_, Timber | Cart) => Sound::Timber,
        (Shot(_), Shot(_)) => Sound::Ground,
    }
}

impl Game {
    /// Plays the last step's hardest knocks, and one snap for all the joints that broke in it.
    pub fn make_sounds(&self) {
        let mut buffer = [Knock::default(); 4];
        for knock in phys::knocks(&mut buffer).iter().filter(|k| k.energy >= QUIET) {
            let (a, b) = knock.slots();
            let a = self.parts[a].material;
            let b = b.map_or(a, |b| self.parts[b].material);
            play(knock_sound(a, b), knock.energy, knock.at);
        }
        if let Some((count, at)) = phys::snapped() {
            play(Sound::Snap, 5000.0 * count as f32, at);
        }
    }
}
