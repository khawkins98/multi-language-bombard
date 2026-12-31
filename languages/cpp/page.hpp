// What the page supplies; see ../CONTRACT.md.
#pragma once
#include "math.hpp"
#include <cstddef>
#include <cstdint>

struct Instance {
    Vec3 at;
    Quat turn;
    Vec3 half;
    float shade;
};
static_assert(sizeof(Instance) == 11 * sizeof(float));

// The numbers are in ../CONTRACT.md.
enum class Sound : std::int32_t { Fire, Timber, Stone, Ground, Bounce, Snap, Crack, Blast };

extern "C" {
void gl_mesh(const float* data, std::size_t len);
void gl_instances(const Instance* data, std::size_t count);
void gl_begin_shadow(const float* light, std::size_t len);
void gl_begin_main(const float* view, std::size_t view_len, const float* light, std::size_t light_len, const float* eye_and_sun, std::size_t len);
void gl_draw(int first, int count, int from_instance, int instances);
void snd_play(Sound sound, float energy, float x, float y, float z);
}
