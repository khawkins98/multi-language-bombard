// Lists what the graphics module should draw. Nothing here changes the rules.
#include "draw.hpp"
#include <algorithm>
#include <ranges>

namespace {

constexpr Stress kNoFaceStress{{kNoStress, kNoStress, kNoStress}, {kNoStress, kNoStress, kNoStress}, 0.0f, 0.0f};

Thing thing(Vec3 at, Quat turn, Vec3 half, float shade, Shape shape, Look look, Stress stress = kNoFaceStress) {
    return {at, turn, half, shade, static_cast<float>(shape), static_cast<float>(look), stress.neg, stress.pos, stress.mid, stress.damage};
}

}  // namespace

void DrawingList::put_weapon(const Game& game) {
    const float yaw = game.yaw, pitch = game.pitch;
    const Vec3 d = game.aim_dir();
    Vec3 mount = game.barrel_base();
    mount.y += game.step_offset;
    const Vec3 base = mount - d * (game.kick * 0.5f);
    const float cy = cosine(-yaw * 0.5f), sy = sine(-yaw * 0.5f);
    const float cp = cosine(pitch * 0.5f), sp = sine(pitch * 0.5f);
    const Quat q{cy * sp, sy * cp, -sy * sp, cy * cp};
    const Vec3 right{cosine(yaw), 0, sine(yaw)}, up = cross(right, d);
    const bool loaded = !game.reload && game.shots_left && (game.picked != ShotKind::Bomb || game.bombs_left);
    Thing model[32];
    const int count = gfx_weapon(static_cast<int>(game.picked), loaded, model, std::size(model));
    for (int i = 0; i < count; ++i) {
        Thing part = model[i];
        const Vec3 p = part.at;
        part.at = base + right * p.x + up * p.y + d * p.z;
        const float s = part.turn.z, c = part.turn.w;
        part.turn = {q.x * c + q.y * s, q.y * c - q.x * s, q.w * s + q.z * c, q.w * c - q.z * s};
        things_.push_back(part);
    }
    const Vec3 side = right * 0.55f;
    const Vec3 axle{base.x + d.x * 0.5f, mount.y - 0.5f, base.z + d.z * 0.5f};
    const Quat upright{0, sy, 0, cy};
    constexpr Vec3 wheel{0.08f, 0.6f, 0.6f};
    things_.push_back(thing(axle + side, upright, wheel, 0.4f, Shape::Ball, Look::Shot));
    things_.push_back(thing(axle - side, upright, wheel, 0.4f, Shape::Ball, Look::Shot));
}

void DrawingList::draw(const Game& game, bool show_stress) {
    things_.clear();
    things_.push_back(thing({0, -1, 0}, {}, {150, 1, 150}, 0.66f, Shape::Box, Look::Ground));
    put_weapon(game);
    stress_.resize(game.parts.size());
    phys_stress(stress_.data(), stress_.size());
    for (const auto& [part, pose, stress] : std::views::zip(game.parts, game.poses, stress_)) {
        if (!part.live) continue;
        const Shape shape = part.material == Material::Shot ? Shape::Ball : Shape::Box;
        const Stress shown = show_stress ? stress : Stress{{kNoStress, kNoStress, kNoStress}, {kNoStress, kNoStress, kNoStress}, 0.0f, stress.damage};
        things_.push_back(thing(pose.at, pose.turn, part.half, part.shade, shape, part.look, shown));
    }
    const Vec3 cam_eye{
        game.eye.x - sine(game.yaw) * (game.kick * 0.12f),
        game.eye.y + game.step_offset + game.kick * 0.04f,
        game.eye.z + cosine(game.yaw) * (game.kick * 0.12f),
    };
    const float look = game.pitch - 0.1f, c = cosine(look);
    const Camera camera{cam_eye, {sine(game.yaw) * c, sine(look), -cosine(game.yaw) * c}};
    gfx_frame(things_.data(), things_.size(), &camera);
}
