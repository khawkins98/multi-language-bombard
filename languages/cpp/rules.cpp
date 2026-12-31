#include "game.hpp"
#include "phys.h"
#include <algorithm>
#include <array>
#include <span>

namespace {

constexpr std::uint32_t kSettleSteps = 150;
constexpr std::uint32_t kEndingSteps = 400;
constexpr std::uint32_t kReloadSteps = 60;
constexpr std::uint32_t kFuseSteps = 90;
constexpr float kCrackSpeed = 10.0f;
constexpr float kBlastRadius = 4.0f;
constexpr float kBlastImpulse = 4000.0f;

// What the physics layer writes for each hit by a shot.
struct Hit {
    Vec3 at;
    float speed;
    float slot;
    float solid;  // 1 for a part, 0 for the ground.
};
static_assert(sizeof(Hit) == 6 * sizeof(float));

}  // namespace

ShotSpec spec(ShotKind kind) {
    switch (kind) {
        case ShotKind::IronBall: return {.speed = 45, .radius = 0.355f, .density = 7000, .bounce = 0, .crack = 2.0f, .shade = 0.16f};
        case ShotKind::Boulder: return {.speed = 35, .radius = 0.72f, .density = 2600, .bounce = 0, .crack = 1.2f, .shade = 0.5f};
        case ShotKind::Bomb: return {.speed = 35, .radius = 0.36f, .density = 1000, .bounce = 0, .crack = 2.5f, .shade = 0.3f};
        case ShotKind::Bouncy: return {.speed = 40, .radius = 0.5f, .density = 1500, .bounce = 0.9f, .crack = 0, .shade = 0.7f};
    }
    return {};
}

void Game::start(Level level, bool free_play) {
    const ShotKind picked = picked_;
    phys_reset();
    *this = Game{};
    picked_ = picked;
    free_play_ = free_play;
    phase_ = {Phase::Kind::Settling, kSettleSteps};
    shots_left_ = shots_in(level);
    bombs_left_ = 1;
    build_level(*this, level);
    read_poses();
    move_ring();
}

int Game::add_part(Vec3 at, Vec3 half, float tilt, Material material) {
    float density = 2400, friction = 0.7f, base = 0.8f;
    if (material == Material::Timber) density = 600, friction = 0.5f, base = 0.62f;
    if (material == Material::Cart) density = 333, friction = 0.6f, base = 0.42f;
    const int slot = phys_box(at.x, at.y, at.z, half.x, half.y, half.z, tilt, density, friction);
    if (slot < 0) return slot;
    // A small repeatable variation, so neighbouring pieces read as separate.
    const float shade = base + static_cast<float>(slot * 37 % 11) * 0.012f;
    parts_.push_back({.half = half, .mass = 8.0f * half.x * half.y * half.z * density, .shade = shade, .material = material});
    return slot;
}

void Game::read_poses() {
    poses_.resize(parts_.size());
    phys_poses(reinterpret_cast<float*>(poses_.data()), poses_.size());
}

// ---------------------------------------------------------------- aiming

Vec3 Game::aim_dir() const {
    const float c = phys_cos(pitch_);
    return {phys_sin(yaw_) * c, phys_sin(pitch_), -phys_cos(yaw_) * c};
}

Vec3 Game::barrel_base() const { return {kEye.x + phys_sin(yaw_) * 2.4f, kEye.y - 1.4f, kEye.z - phys_cos(yaw_) * 2.4f}; }

Vec3 Game::muzzle() const { return barrel_base() + aim_dir() * 2.2f; }

// Where a shot is after a time in flight, if nothing gets in the way.
Vec3 Game::flight(float time) const {
    const Vec3 p = muzzle() + aim_dir() * (spec(picked_).speed * time);
    return {p.x, p.y - 5.0f * time * time, p.z};
}

// Follows the shot's path to the first thing it meets.
void Game::move_ring() {
    Vec3 from = muzzle();
    std::array<float, 3> point{};
    for (int i = 1; i <= 60; i++) {
        const Vec3 to = flight(static_cast<float>(i) * 0.05f);
        if (phys_ray(from.x, from.y, from.z, to.x, to.y, to.z, point.data(), point.size())) {
            ring_ = {point[0], point[1], point[2]};
            return;
        }
        from = to;
    }
    ring_ = from;
}

void Game::turn(float dx, float dy) {
    yaw_ = std::clamp(yaw_ + dx, -0.95f, 0.95f);
    pitch_ = std::clamp(pitch_ + dy, -0.08f, 0.75f);
    move_ring();
}

// Points the cannon so a shot passes through a target, allowing for the drop.
void Game::aim_at(Vec3 target) {
    const float speed = spec(picked_).speed;
    yaw_ = phys_atan2(target.x - kEye.x, kEye.z - target.z);
    for (int i = 0; i < 4; i++) {
        const Vec3 d = target - muzzle();
        const float flat = std::sqrt(d.x * d.x + d.z * d.z);
        const float time = flat / (speed * phys_cos(pitch_));
        pitch_ = phys_atan2(d.y + 5.0f * time * time, flat);
    }
    move_ring();
}

void Game::pick(ShotKind kind) {
    picked_ = kind;
    move_ring();
}

bool Game::fire() {
    const bool ready = phase_.kind == Phase::Kind::Playing && reload_ == 0 && shots_left_ > 0;
    if (!ready || (picked_ == ShotKind::Bomb && bombs_left_ == 0)) return false;
    const ShotSpec s = spec(picked_);
    const Vec3 p = muzzle(), v = aim_dir() * s.speed;
    if (phys_ball(p.x, p.y, p.z, v.x, v.y, v.z, s.radius, s.density, s.bounce) < 0) return false;
    parts_.push_back({.half = {s.radius, s.radius, s.radius}, .shade = s.shade, .material = Material::Shot, .shot = picked_});
    reload_ = kReloadSteps;
    kick_ = 1;
    play(Sound::Fire, 1000000.0f, p);
    if (!free_play_) {
        shots_left_--;
        if (picked_ == ShotKind::Bomb) bombs_left_--;
    }
    // A frame can be drawn before the next step, so the new shot needs a position now.
    read_poses();
    return true;
}

// ---------------------------------------------------------------- damage

// Swaps each stone block near a point for four smaller chunks.
void Game::crack(Vec3 at, float radius) {
    const std::size_t count = parts_.size();
    const std::uint32_t before = cracked_;
    for (std::size_t i = 0; i < count; i++) {
        // A copy, because adding chunks below can move the vector.
        const Part part = parts_[i];
        if (!part.live || part.material != Material::Stone) continue;
        const Vec3 d = poses_[i].at - at;
        if (dot(d, d) > radius * radius) continue;
        const int slot = static_cast<int>(i);
        for (int j = 0; j < 4; j++) {
            const float ox = j % 2 == 0 ? -0.11f : 0.11f;
            const float oy = j < 2 ? -0.11f : 0.11f;
            if (phys_chunk(slot, ox, oy, 0.1f, 2400) >= 0)
                parts_.push_back({.half = {0.1f, 0.1f, 0.1f}, .mass = 19.2f, .shade = part.shade, .material = Material::Rubble});
        }
        phys_remove(slot);
        parts_[i].live = false;
        cracked_++;
    }
    if (cracked_ > before) play(Sound::Crack, 20000.0f * static_cast<float>(cracked_ - before), at);
}

void Game::take_hits() {
    std::array<Hit, 64> buffer;
    const int n = phys_hits(reinterpret_cast<float*>(buffer.data()), buffer.size());
    for (const Hit& hit : std::span(buffer).first(static_cast<std::size_t>(n))) {
        const auto slot = static_cast<std::size_t>(hit.slot);
        Part& shot = parts_[slot];
        if (shot.spent) continue;
        switch (shot.shot) {
            case ShotKind::Bomb:
                shot.spent = true;
                fuses_.push_back({slot, kFuseSteps});
                break;
            case ShotKind::IronBall:
            case ShotKind::Boulder:
                if (hit.solid == 0 || hit.speed < kCrackSpeed) break;
                shot.spent = true;
                crack(hit.at, spec(shot.shot).crack);  // Invalidates shot.
                break;
            case ShotKind::Bouncy: break;
        }
    }
}

void Game::burn_fuses() {
    for (Fuse& fuse : fuses_) {
        if (--fuse.left > 0) continue;
        const Vec3 at = poses_[fuse.slot].at;
        crack(at, spec(ShotKind::Bomb).crack);
        phys_blast(at.x, at.y, at.z, kBlastRadius, kBlastImpulse);
        play(Sound::Blast, 5000000.0f, at);
        phys_remove(static_cast<int>(fuse.slot));
        parts_[fuse.slot].live = false;
    }
    std::erase_if(fuses_, [](const Fuse& f) { return f.left == 0; });
}

// ---------------------------------------------------------------- scoring and turns

// Mass times height, summed over everything except the shots.
// A part knocked off the edge of the ground falls for ever, so nothing counts below zero.
float Game::standing() const {
    float total = 0;
    for (std::size_t i = 0; i < parts_.size(); i++)
        if (parts_[i].live) total += parts_[i].mass * std::max(poses_[i].at.y, 0.0f);
    return total;
}

std::uint32_t Game::stars() const { return score_ >= 0.85f ? 3 : score_ >= 0.7f ? 2 : score_ >= 0.5f ? 1 : 0; }

std::size_t Game::live_parts() const { return static_cast<std::size_t>(std::ranges::count_if(parts_, &Part::live)); }

// One tick of the rules, after the physics has moved everything.
void Game::tick() {
    read_poses();
    make_sounds();
    take_hits();
    burn_fuses();
    read_poses();
    kick_ *= 0.88f;
    if (reload_ > 0) reload_--;
    const float total = standing();
    if (start_total_ > 0) score_ = std::clamp(1.0f - total / start_total_, 0.0f, 1.0f);
    switch (phase_.kind) {
        case Phase::Kind::Settling:
            if (--phase_.left == 0) {
                start_total_ = total;
                phase_ = {Phase::Kind::Playing};
            }
            break;
        case Phase::Kind::Playing:
            if (shots_left_ == 0) phase_ = {Phase::Kind::Ending, kEndingSteps};
            break;
        case Phase::Kind::Ending:
            if (--phase_.left == 0 || phys_awake() == 0) phase_ = {Phase::Kind::Finished};
            break;
        case Phase::Kind::Finished: break;
    }
    move_ring();
}
