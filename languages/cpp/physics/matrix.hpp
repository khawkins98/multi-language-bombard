#pragma once
#include "../math.hpp"

inline float least(float a, float b) { return a < b ? a : b; }
inline float most(float a, float b) { return a > b ? a : b; }
inline Vec3 absolute(Vec3 v) { return {std::fabs(v.x), std::fabs(v.y), std::fabs(v.z)}; }

// A rotation, by columns: where the axes of a turned part point.
struct Axes {
    Vec3 x, y, z;
    const Vec3& operator[](int i) const { return i == 0 ? x : i == 1 ? y : z; }
};

constexpr Vec3 operator*(const Axes& m, Vec3 v) { return m.x * v.x + m.y * v.y + m.z * v.z; }
constexpr Vec3 to_local(const Axes& m, Vec3 v) { return {dot(m.x, v), dot(m.y, v), dot(m.z, v)}; }

constexpr Axes axes_of(Quat q) {
    const float xx = q.x * q.x, yy = q.y * q.y, zz = q.z * q.z, xy = q.x * q.y, xz = q.x * q.z, yz = q.y * q.z;
    const float wx = q.w * q.x, wy = q.w * q.y, wz = q.w * q.z;
    return {{1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy)}, {2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx)}, {2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy)}};
}

constexpr Quat operator*(Quat a, Quat b) {
    return {a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y, a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x, a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
            a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z};
}
constexpr Quat reversed(Quat q) { return {-q.x, -q.y, -q.z, q.w}; }
inline Quat unit(Quat q) {
    const float k = 1.0f / std::sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    return {q.x * k, q.y * k, q.z * k, q.w * k};
}

// A symmetric matrix, such as how hard something is to turn.
struct Sym3 {
    float xx{}, yy{}, zz{}, xy{}, xz{}, yz{};
};

constexpr Vec3 operator*(const Sym3& m, Vec3 v) { return {m.xx * v.x + m.xy * v.y + m.xz * v.z, m.xy * v.x + m.yy * v.y + m.yz * v.z, m.xz * v.x + m.yz * v.y + m.zz * v.z}; }
constexpr Sym3 operator+(const Sym3& a, const Sym3& b) { return {a.xx + b.xx, a.yy + b.yy, a.zz + b.zz, a.xy + b.xy, a.xz + b.xz, a.yz + b.yz}; }

constexpr Sym3 inverse(const Sym3& m) {
    const float xx = m.yy * m.zz - m.yz * m.yz, xy = m.xz * m.yz - m.xy * m.zz, xz = m.xy * m.yz - m.xz * m.yy;
    const float d = m.xx * xx + m.xy * xy + m.xz * xz, k = d > 0 ? 1.0f / d : 0.0f;
    return {xx * k, (m.xx * m.zz - m.xz * m.xz) * k, (m.xx * m.yy - m.xy * m.xy) * k, xy * k, xz * k, (m.xy * m.xz - m.xx * m.yz) * k};
}

// `d` along each axis of a turned part, as seen from the world.
constexpr Sym3 turned(const Axes& a, Vec3 d) {
    const Vec3 x = a.x * d.x, y = a.y * d.y, z = a.z * d.z;
    return {x.x * a.x.x + y.x * a.y.x + z.x * a.z.x, x.y * a.x.y + y.y * a.y.y + z.y * a.z.y, x.z * a.x.z + y.z * a.y.z + z.z * a.z.z,
            x.x * a.x.y + y.x * a.y.y + z.x * a.z.y, x.x * a.x.z + y.x * a.y.z + z.x * a.z.z, x.y * a.x.z + y.y * a.y.z + z.y * a.z.z};
}

// How much a push at `r` from the middle moves that same point by turning the part.
constexpr Sym3 at_arm(const Sym3& inertia, Vec3 r) {
    const Vec3 x = cross(inertia * Vec3{0, r.z, -r.y}, r), y = cross(inertia * Vec3{-r.z, 0, r.x}, r), z = cross(inertia * Vec3{r.y, -r.x, 0}, r);
    return {x.x, y.y, z.z, x.y, x.z, y.z};
}
