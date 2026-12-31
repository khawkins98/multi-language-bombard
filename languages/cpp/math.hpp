#pragma once
#include <array>
#include <cmath>

struct Vec3 {
    float x{}, y{}, z{};

    friend constexpr Vec3 operator+(Vec3 a, Vec3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
    friend constexpr Vec3 operator-(Vec3 a, Vec3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
    friend constexpr Vec3 operator*(Vec3 a, float k) { return {a.x * k, a.y * k, a.z * k}; }
};

constexpr float dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
constexpr Vec3 cross(Vec3 a, Vec3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline Vec3 unit(Vec3 a) { return a * (1.0f / std::sqrt(dot(a, a))); }

struct Quat {
    float x{}, y{}, z{}, w{1};
};

// Column-major, as WebGL expects.
using Mat4 = std::array<float, 16>;

inline Mat4 operator*(const Mat4& a, const Mat4& b) {
    Mat4 m{};
    for (int c = 0; c < 4; c++)
        for (int r = 0; r < 4; r++)
            for (int k = 0; k < 4; k++) m[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
    return m;
}

inline Mat4 look(Vec3 eye, Vec3 dir) {
    const Vec3 s = unit(cross(dir, {0, 1, 0}));
    const Vec3 u = cross(s, dir);
    return {
        s.x, u.x, -dir.x, 0,
        s.y, u.y, -dir.y, 0,
        s.z, u.z, -dir.z, 0,
        -dot(s, eye), -dot(u, eye), dot(dir, eye), 1,
    };
}

inline Mat4 perspective(float half_tan, float aspect, float near, float far) {
    const float f = 1.0f / half_tan;
    return {
        f / aspect, 0, 0, 0,
        0, f, 0, 0,
        0, 0, (far + near) / (near - far), -1,
        0, 0, 2.0f * far * near / (near - far), 0,
    };
}

inline Mat4 ortho(float half, float near, float far) {
    return {
        1.0f / half, 0, 0, 0,
        0, 1.0f / half, 0, 0,
        0, 0, 2.0f / (near - far), 0,
        0, 0, (far + near) / (near - far), 1,
    };
}
