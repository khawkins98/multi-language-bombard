//! What the player hears. The page makes the sounds.

use crate::page::{Look, Sound, snd_play};
use crate::phys::{self, Knock};
use crate::rules::{Game, Material, Part, ShotKind};
use math::Vec3;

/// Joules. Anything softer is not worth hearing.
const QUIET: f32 = 20.0;

pub fn play(sound: Sound, energy: f32, at: Vec3) {
    snd_play(sound, energy, at.x, at.y, at.z);
}

/// The livelier of the two materials decides what a knock sounds like.
fn knock_sound(a: &Part, b: &Part) -> Sound {
    let either = |test: fn(&Part) -> bool| test(a) || test(b);
    if either(|p| p.material == Material::Shot(ShotKind::Bouncy)) {
        Sound::Bounce
    } else if either(|p| p.look == Look::Glass) {
        Sound::Glass
    } else if either(|p| matches!(p.look, Look::Stone | Look::Brick)) {
        Sound::Stone
    } else if either(|p| matches!(p.material, Material::Timber | Material::Cart)) {
        Sound::Timber
    } else {
        Sound::Ground
    }
}

impl Game {
    /// Plays the last step's hardest knocks, and one snap for all the joints that broke in it.
    pub fn make_sounds(&self) {
        let mut buffer = [Knock::default(); 4];
        for knock in phys::knocks(&mut buffer).iter().filter(|k| k.energy >= QUIET) {
            let (a, b) = knock.slots();
            let a = &self.parts[a];
            let b = b.map_or(a, |b| &self.parts[b]);
            play(knock_sound(a, b), knock.energy, knock.at);
        }
        if let Some((count, at)) = phys::snapped() {
            play(Sound::Snap, 5000.0 * count as f32, at);
        }
    }
}
