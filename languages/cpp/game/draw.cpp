// Lists what the graphics module should draw. Nothing here changes the rules.
#include "draw.hpp"
#include <algorithm>
#include <ranges>

namespace {

// The camera looks at where a shot is after this much flat distance.
constexpr float kLookRange = 23.5f;

constexpr Stress kNoFaceStress{{kNoStress, kNoStress, kNoStress}, {kNoStress, kNoStress, kNoStress}, 0.0f, 0.0f};

Thing thing(Vec3 at, Quat turn, Vec3 half, float shade, Shape shape, Look look, Stress stress = kNoFaceStress) {
    return {at, turn, half, shade, static_cast<float>(shape), static_cast<float>(look), stress.neg, stress.pos, stress.mid, stress.damage};
}

}  // namespace

// Two boxes make an eight-sided barrel, with a breech and two wheels.
void DrawingList::put_cannon(const Game& game) {
    const float yaw = game.yaw, pitch = game.pitch;
    const Vec3 d = game.aim_dir();
    const Vec3 base = game.barrel_base() - d * (game.kick * 0.5f);
    const float cy = cosine(-yaw * 0.5f), sy = sine(-yaw * 0.5f);
    const float cp = cosine(pitch * 0.5f), sp = sine(pitch * 0.5f);
    const Quat q{cy * sp, sy * cp, -sy * sp, cy * cp};
    // The same turn, then 45 degrees about the barrel's own length.
    constexpr float s = 0.3826834f, c = 0.9238795f;
    const Quat q45{q.x * c + q.y * s, q.y * c - q.x * s, q.w * s + q.z * c, q.w * c - q.z * s};
    const Vec3 mid = base + d * 0.8f;
    constexpr Vec3 barrel{0.17f, 0.17f, 1.1f};
    things_.push_back(thing(mid, q, barrel, 0.24f, Shape::Box, Look::Metal));
    things_.push_back(thing(mid, q45, barrel, 0.22f, Shape::Box, Look::Metal));
    things_.push_back(thing(base + d * -0.3f, q, {0.24f, 0.24f, 0.24f}, 0.2f, Shape::Ball, Look::Shot));
    const Vec3 side = Vec3{cosine(yaw), 0, sine(yaw)} * 0.45f;
    const Vec3 axle{base.x + d.x * 0.5f, 0.6f, base.z + d.z * 0.5f};
    const Quat upright{0, sy, 0, cy};
    constexpr Vec3 wheel{0.08f, 0.6f, 0.6f};
    things_.push_back(thing(axle + side, upright, wheel, 0.4f, Shape::Ball, Look::Shot));
    things_.push_back(thing(axle - side, upright, wheel, 0.4f, Shape::Ball, Look::Shot));
}

void DrawingList::draw(const Game& game, bool show_stress) {
    things_.clear();
    things_.push_back(thing({0, -1, 0}, {}, {150, 1, 150}, 0.66f, Shape::Box, Look::Ground));
    put_cannon(game);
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
        game.eye.y + game.kick * 0.04f,
        game.eye.z + cosine(game.yaw) * (game.kick * 0.12f),
    };
    const Vec3 target = game.flight(kLookRange / (spec(game.picked).speed * cosine(game.pitch)));
    const Camera camera{cam_eye, unit(target - cam_eye)};
    gfx_frame(things_.data(), things_.size(), &camera);
}
