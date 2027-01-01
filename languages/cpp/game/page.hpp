// What the graphics module and the page offer the game. See ../../CONTRACT.md.
#pragma once
#include "../math.hpp"
#include <cstddef>
#include <cstdint>

enum class Shape : std::uint8_t { Box, Ball };
enum class Look : std::uint8_t { Ground, Timber, Brick, Stone, Glass, Metal, Dummy, Shot, Cart, Cloth };

// One thing to draw.
// `stress` runs from 0 to 1, or is this to keep the thing's own colour.
constexpr float kNoStress = -1.0f;

struct Thing {
    Vec3 at;
    Quat turn;
    Vec3 half;
    float shade, shape, look;
    Vec3 stress_neg;
    Vec3 stress_pos;
    float stress_mid;
    float damage;
};
static_assert(sizeof(Thing) == 21 * sizeof(float));

struct Camera {
    Vec3 eye, direction;
};

// The numbers are in ../../CONTRACT.md.
enum class Sound : std::int32_t { Fire, Timber, Stone, Ground, Bounce, Snap, Crack, Blast, Glass };

extern "C" {
int gfx_weapon(int shot, int loaded, Thing* out, std::size_t capacity);
void gfx_frame(const Thing* things, std::size_t count, const Camera* camera);
void snd_play(Sound sound, float energy, float x, float y, float z);
}
