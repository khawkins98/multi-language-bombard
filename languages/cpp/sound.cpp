// What the player hears. The page makes the sounds; the numbers are in ../CONTRACT.md.
#include "game.hpp"
#include "phys.h"
#include <array>
#include <span>

extern "C" void snd_play(int sound, float energy, float x, float y, float z);

namespace {

// Joules. Anything softer is not worth hearing.
constexpr float kQuiet = 20.0f;

// Two things meeting. b is -1 when the other one is the ground.
struct Knock {
    Vec3 at;
    float energy, a, b;
};
static_assert(sizeof(Knock) == 6 * sizeof(float));

bool bouncy(const Part& p) { return p.material == Material::Shot && p.shot == ShotKind::Bouncy; }
bool stone(const Part& p) { return p.material == Material::Stone || p.material == Material::Rubble; }
bool timber(const Part& p) { return p.material == Material::Timber || p.material == Material::Cart; }

// The livelier of the two materials decides what a knock sounds like.
Sound knock_sound(const Part& a, const Part& b) {
    if (bouncy(a) || bouncy(b)) return Sound::Bounce;
    if (stone(a) || stone(b)) return Sound::Stone;
    if (timber(a) || timber(b)) return Sound::Timber;
    return Sound::Ground;
}

}  // namespace

void play(Sound sound, float energy, Vec3 at) { snd_play(static_cast<int>(sound), energy, at.x, at.y, at.z); }

// Plays the last step's hardest knocks, and one snap for all the joints that broke in it.
void Game::make_sounds() const {
    std::array<Knock, 4> buffer;
    const int n = phys_knocks(reinterpret_cast<float*>(buffer.data()), buffer.size());
    for (const Knock& k : std::span(buffer).first(static_cast<std::size_t>(n))) {
        if (k.energy < kQuiet) continue;
        const Part& a = parts_[static_cast<std::size_t>(k.a)];
        play(knock_sound(a, k.b < 0 ? a : parts_[static_cast<std::size_t>(k.b)]), k.energy, k.at);
    }
    std::array<float, 3> at{};
    const int snapped = phys_snapped(at.data(), at.size());
    if (snapped > 0) play(Sound::Snap, 5000.0f * static_cast<float>(snapped), {at[0], at[1], at[2]});
}
