#include "draw.hpp"
#include "phys.h"
#include <algorithm>
#include <numbers>

extern "C" {
void gl_mesh(const float* data, std::size_t len);
void gl_instances(const float* data, std::size_t len);
void gl_begin_shadow(const float* light, std::size_t len);
void gl_begin_main(const float* view, std::size_t view_len, const float* light, std::size_t light_len, const float* eye_and_sun, std::size_t len);
void gl_draw(int first, int count, int from_instance, int instances);
}

namespace {

constexpr int kCubeVerts = 36;
constexpr int kRings = 12;
constexpr int kSides = 18;
// The camera looks at where a shot is after this much flat distance.
constexpr float kLookRange = 23.5f;

struct Vertex {
    Vec3 at, normal;
};

// ---------------------------------------------------------------- mesh: a unit cube, then a unit sphere

Vertex cube_vertex(int axis, float sign, float u, float v) {
    std::array<float, 3> p{}, n{};
    p[axis] = sign;
    p[(axis + 1) % 3] = u * sign;
    p[(axis + 2) % 3] = v;
    n[axis] = sign;
    return {{p[0], p[1], p[2]}, {n[0], n[1], n[2]}};
}

Vertex sphere_vertex(int i, int j) {
    const float a = std::numbers::pi_v<float> * static_cast<float>(i) / static_cast<float>(kRings);
    const float b = 2.0f * std::numbers::pi_v<float> * static_cast<float>(j) / static_cast<float>(kSides);
    const Vec3 p{phys_sin(a) * phys_cos(b), phys_cos(a), phys_sin(a) * phys_sin(b)};
    return {p, p};
}

std::vector<Vertex> build_mesh() {
    std::vector<Vertex> m;
    for (int axis = 0; axis < 3; axis++)
        for (float s : {-1.0f, 1.0f})
            for (auto [u, v] : {std::array{-1.0f, -1.0f}, {1.0f, -1.0f}, {1.0f, 1.0f}, {-1.0f, -1.0f}, {1.0f, 1.0f}, {-1.0f, 1.0f}})
                m.push_back(cube_vertex(axis, s, u, v));
    for (int i = 0; i < kRings; i++)
        for (int j = 0; j < kSides; j++)
            for (auto [di, dj] : {std::array{0, 0}, {0, 1}, {1, 1}, {0, 0}, {1, 1}, {1, 0}}) m.push_back(sphere_vertex(i + di, j + dj));
    return m;
}

}  // namespace

Renderer::Renderer() {
    const auto mesh = build_mesh();
    gl_mesh(&mesh[0].at.x, mesh.size() * 6);
    sphere_verts_ = static_cast<int>(mesh.size()) - kCubeVerts;
}

// ---------------------------------------------------------------- instances

// Two boxes make an eight-sided barrel, with a breech and two wheels.
void Renderer::put_cannon(const Game& game) {
    const float yaw = game.yaw(), pitch = game.pitch();
    const Vec3 d = game.aim_dir();
    const Vec3 base = game.barrel_base() - d * (game.kick() * 0.5f);
    const float cy = phys_cos(-yaw * 0.5f), sy = phys_sin(-yaw * 0.5f);
    const float cp = phys_cos(pitch * 0.5f), sp = phys_sin(pitch * 0.5f);
    const Quat q{cy * sp, sy * cp, -sy * sp, cy * cp};
    // The same turn, then 45 degrees about the barrel's own length.
    constexpr float s = 0.3826834f, c = 0.9238795f;
    const Quat q45{q.x * c + q.y * s, q.y * c - q.x * s, q.w * s + q.z * c, q.w * c - q.z * s};
    const Vec3 mid = base + d * 0.8f;
    constexpr Vec3 barrel{0.17f, 0.17f, 1.1f};
    boxes_.push_back({mid, q, barrel, 0.24f});
    boxes_.push_back({mid, q45, barrel, 0.22f});
    balls_.push_back({base + d * -0.3f, q, {0.24f, 0.24f, 0.24f}, 0.2f});
    const Vec3 side = Vec3{phys_cos(yaw), 0, phys_sin(yaw)} * 0.45f;
    const Vec3 axle{base.x + d.x * 0.5f, 0.6f, base.z + d.z * 0.5f};
    const Quat upright{0, sy, 0, cy};
    constexpr Vec3 wheel{0.08f, 0.6f, 0.6f};
    balls_.push_back({axle + side, upright, wheel, 0.4f});
    balls_.push_back({axle - side, upright, wheel, 0.4f});
}

void Renderer::put_parts(const Game& game) {
    const auto& parts = game.parts();
    const auto& poses = game.poses();
    for (std::size_t i = 0; i < parts.size(); i++) {
        const Part& part = parts[i];
        if (!part.live) continue;
        auto& list = part.material == Material::Shot ? balls_ : boxes_;
        list.push_back({poses[i].at, poses[i].turn, part.half, part.shade});
    }
}

void Renderer::draw(const Game& game, float aspect) {
    boxes_.clear();
    balls_.clear();
    boxes_.push_back({{0, -1, 0}, {}, {150, 1, 150}, 0.66f});
    put_cannon(game);
    put_parts(game);
    const int boxes = static_cast<int>(boxes_.size()), balls = static_cast<int>(balls_.size());
    boxes_.insert(boxes_.end(), balls_.begin(), balls_.end());
    gl_instances(&boxes_[0].at.x, boxes_.size() * 11);

    const auto draw_all = [&] {
        gl_draw(0, kCubeVerts, 0, boxes);
        gl_draw(kCubeVerts, sphere_verts_, boxes, balls);
    };
    const Vec3 sun = unit({0.45f, 0.75f, 0.5f});
    const Mat4 light = ortho(34, 1, 140) * look(Vec3{-2, 2, 4} + sun * 70.0f, sun * -1.0f);
    gl_begin_shadow(light.data(), light.size());
    draw_all();

    // Keep about the same width in view on a tall phone as on a wide screen, within reason.
    const float half_tan = std::clamp(0.62f / aspect, 0.42f, 0.85f);
    const Vec3 eye{kEye.x, kEye.y + game.kick() * 0.04f, kEye.z + game.kick() * 0.12f};
    const Vec3 target = game.flight(kLookRange / (spec(game.picked()).speed * phys_cos(game.pitch())));
    const Mat4 view = perspective(half_tan, aspect, 0.1f, 400) * look(eye, unit(target - eye));
    const std::array eye_and_sun{eye.x, eye.y, eye.z, sun.x, sun.y, sun.z};
    gl_begin_main(view.data(), view.size(), light.data(), light.size(), eye_and_sun.data(), eye_and_sun.size());
    draw_all();

    const Vec3 r = game.ring();
    const float w = view[3] * r.x + view[7] * r.y + view[11] * r.z + view[15];
    ring_x_ = (view[0] * r.x + view[4] * r.y + view[8] * r.z + view[12]) / w * 0.5f + 0.5f;
    ring_y_ = 0.5f - (view[1] * r.x + view[5] * r.y + view[9] * r.z + view[13]) / w * 0.5f;
}
