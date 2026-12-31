#pragma once
#include <array>
#include <cmath>
#include <numbers>

struct Vec3 {
    float x{}, y{}, z{};

    friend constexpr Vec3 operator+(Vec3 a, Vec3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
    friend constexpr Vec3 operator-(Vec3 a, Vec3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
    friend constexpr Vec3 operator-(Vec3 a) { return {-a.x, -a.y, -a.z}; }
    friend constexpr Vec3 operator*(Vec3 a, float k) { return {a.x * k, a.y * k, a.z * k}; }
    constexpr Vec3& operator+=(Vec3 b) { return *this = *this + b; }
    constexpr Vec3& operator-=(Vec3 b) { return *this = *this - b; }
};

constexpr float dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
constexpr Vec3 cross(Vec3 a, Vec3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline float length(Vec3 a) { return std::sqrt(dot(a, a)); }
inline Vec3 unit(Vec3 a) { return a * (1.0f / length(a)); }

struct Quat {
    float x{}, y{}, z{}, w{1};
};

// Trigonometry by the formulas in CONTRACT.md, so that every language gets the same bits.
inline float wave(float x, int quarters) {
    const float k = std::floor(x * 0.63661977f + 0.5f);
    const float r = (x - k * 1.5707964f) + k * 4.371139e-8f, s = r * r;
    const int q = (static_cast<int>(k) + quarters) & 3;
    const float v = q & 1 ? 1.0f + s * (-0.5f + s * (0.041666638f + s * -0.0013888378f))
                          : r + r * s * (-0.16666667f + s * (0.008333331f + s * -0.00019840874f));
    return q & 2 ? -v : v;
}
inline float sine(float x) { return wave(x, 0); }
inline float cosine(float x) { return wave(x, 1); }

inline float arctangent(float y, float x) {
    const float ax = std::fabs(x), ay = std::fabs(y);
    const float low = ax < ay ? ax : ay, high = ax < ay ? ay : ax;
    if (high == 0) return 0;
    const float a = low / high, s = a * a;
    float r = a * (0.999866f + s * (-0.3302995f + s * (0.180141f + s * (-0.085133f + s * 0.0208351f))));
    if (ay > ax) r = 1.5707964f - r;
    if (x < 0) r = std::numbers::pi_v<float> - r;
    return y < 0 ? -r : r;
}
