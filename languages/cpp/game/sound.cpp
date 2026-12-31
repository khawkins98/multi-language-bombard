// What the player hears. The page makes the sounds.
#include "game.hpp"
#include <array>
#include <span>

namespace {

// Joules. Anything softer is not worth hearing.
constexpr float kQuiet = 20.0f;

bool bouncy(const Part& p) { return p.material == Material::Shot && p.shot == ShotKind::Bouncy; }
bool stone(const Part& p) { return p.look == Look::Stone || p.look == Look::Brick; }
bool glass(const Part& p) { return p.look == Look::Glass; }
bool timber(const Part& p) { return p.material == Material::Timber || p.material == Material::Cart; }

// The livelier of the two materials decides what a knock sounds like.
Sound knock_sound(const Part& a, const Part& b) {
    if (bouncy(a) || bouncy(b)) return Sound::Bounce;
    if (glass(a) || glass(b)) return Sound::Glass;
    if (stone(a) || stone(b)) return Sound::Stone;
    if (timber(a) || timber(b)) return Sound::Timber;
    return Sound::Ground;
}

}  // namespace

void play(Sound sound, float energy, Vec3 at) { snd_play(sound, energy, at.x, at.y, at.z); }

// Plays the last step's hardest knocks, and one snap for all the joints that broke in it.
void Game::make_sounds() const {
    std::array<Knock, 4> buffer;
    const int n = phys_knocks(buffer.data(), buffer.size());
    for (const Knock& k : std::span(buffer).first(static_cast<std::size_t>(n))) {
        if (k.energy < kQuiet) continue;
        const Part& a = parts[static_cast<std::size_t>(k.a)];
        play(knock_sound(a, k.b < 0 ? a : parts[static_cast<std::size_t>(k.b)]), k.energy, k.at);
    }
    Vec3 at;
    const int snapped = phys_snapped(&at);
    if (snapped > 0) play(Sound::Snap, 5000.0f * static_cast<float>(snapped), at);
}
