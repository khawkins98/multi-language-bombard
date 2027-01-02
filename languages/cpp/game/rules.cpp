#include "game.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <ranges>
#include <span>

namespace {

constexpr std::uint32_t kSettleSteps = 150;
constexpr std::uint32_t kEndingSteps = 400;
constexpr std::uint32_t kReloadSteps = 60;
constexpr std::uint32_t kFuseSteps = 90;
constexpr float kCrackSpeed = 10.0f;
constexpr float kBlastRadius = 4.0f;
constexpr float kBlastImpulse = 4000.0f;
constexpr float kDownDrop = 0.6f;

// How wide a shot of many balls starts, how deep, and how fast it spreads.
constexpr float kClusterRadius = 0.55f;
constexpr float kClusterStep = 0.25f;
constexpr float kSpread = 4.0f;

}  // namespace

ShotSpec spec(ShotKind kind) {
    switch (kind) {
        case ShotKind::IronBall: return {.speed = 45, .radius = 0.355f, .density = 7000, .bounce = 0, .crack = 2.0f, .shade = 0.16f};
        case ShotKind::Boulder: return {.speed = 35, .radius = 0.72f, .density = 2600, .bounce = 0, .crack = 1.2f, .shade = 0.5f};
        case ShotKind::Bomb: return {.speed = 35, .radius = 0.36f, .density = 1000, .bounce = 0, .crack = 2.5f, .shade = 0.3f};
        case ShotKind::Bouncy: return {.speed = 40, .radius = 0.5f, .density = 1500, .bounce = 0.9f, .crack = 0, .shade = 0.7f};
        case ShotKind::Grapeshot: return {.speed = 60, .radius = 0.09f, .density = 7000, .bounce = 0, .crack = 0, .shade = 0.16f, .count = 40};
    }
    return {};
}

MaterialSpec spec(Material material) {
    switch (material) {
        case Material::Timber: return {600, 0.5f, 200000, 0.62f, Look::Timber};
        case Material::Cloth: return {80, 0.5f, 5000, 0.9f, Look::Cloth};
        case Material::Cart: return {333, 0.6f, 400000, 0.42f, Look::Cart};
        case Material::Brick: return {1800, 0.7f, 150000, 0.7f, Look::Brick};
        case Material::Glass: return {1000, 0.4f, 5000, 0.8f, Look::Glass};
        case Material::Dummy: return {900, 0.6f, 40000, 0.75f, Look::Dummy};
        case Material::Stone:
        case Material::Rubble:
        case Material::Shot: return {2400, 0.7f, 500000, 0.8f, Look::Stone};
    }
    return {};
}

void Game::start(Level level, bool free) {
    phys_reset();
    phys_hold(1);  // Nothing breaks while the level comes to rest under its own weight.
    *this = Game{
        .phase = {Phase::Kind::Settling, kSettleSteps},
        .free_play = free,
        .picked = picked,
        .shots_left = shots_in(level),
        .bombs_left = 1,
    };
    build_level(*this, level);
    read_poses();
    move_ring();
}

int Game::add_part(Vec3 at, Vec3 half, Material material, Quat turn) {
    const MaterialSpec m = spec(material);
    const int slot = phys_box(at.x, at.y, at.z, turn.x, turn.y, turn.z, turn.w, half.x, half.y, half.z, m.density, m.friction, m.strength);
    // A small repeatable variation, so neighbouring pieces read as separate.
    const float shade = m.shade + static_cast<float>(slot * 37 % 11) * 0.012f;
    const float mass = material == Material::Dummy ? 0 : 8.0f * half.x * half.y * half.z * m.density;
    parts.push_back({.half = half, .mass = mass, .shade = shade, .material = material, .look = m.look});
    return slot;
}

void Game::read_poses() {
    poses.resize(parts.size());
    phys_poses(poses.data(), poses.size());
}

// ---------------------------------------------------------------- aiming

Vec3 Game::aim_dir() const {
    const float c = cosine(pitch);
    return {sine(yaw) * c, sine(pitch), -cosine(yaw) * c};
}

Vec3 Game::barrel_base() const {
    const float tilt = std::min(pitch + 0.08f, 0.0f);
    const float ahead = 2.4f * cosine(tilt) + 1.4f * sine(tilt);
    const float rise = 2.4f * sine(tilt) - 1.4f * cosine(tilt);
    return {eye.x + sine(yaw) * ahead, eye.y + rise, eye.z - cosine(yaw) * ahead};
}

Vec3 Game::muzzle() const {
    const Vec3 end = barrel_base() + aim_dir() * 2.2f;
    if (end.y >= 0.8f) return end;
    return eye + (end - eye) * ((eye.y - 0.8f) / (eye.y - end.y));
}

// Where a shot is after a time in flight, if nothing gets in the way.
Vec3 Game::flight(float time) const {
    const Vec3 p = muzzle() + aim_dir() * (spec(picked).speed * time);
    return {p.x, p.y - 5.0f * time * time, p.z};
}

// Follows the shot's path to the first thing it meets.
void Game::move_ring() {
    Vec3 from = muzzle();
    for (int i = 1; i <= 60; i++) {
        const Vec3 to = flight(static_cast<float>(i) * 0.05f);
        if (phys_ray(from.x, from.y, from.z, to.x, to.y, to.z, &ring)) return;
        from = to;
    }
    ring = from;
}

void Game::turn(float dx, float dy) {
    yaw += dx;
    while (yaw > 3.1415927f) yaw -= 6.2831853f;
    while (yaw < -3.1415927f) yaw += 6.2831853f;
    pitch = std::clamp(pitch + dy, -1.42f, 1.52f);
    move_ring();
}

// Clip a vertical line against the three pairs of faces of each live box.
// The projected foot radius also covers gaps between neighbouring planks.
Game::Clearance Game::clearance(float x, float z, float rise) const {
    Clearance room;
    for (const auto& [part, pose] : std::views::zip(parts, poses)) {
        if (!part.live || !part.mass || part.material == Material::Cloth) continue;
        const Vec3 h = part.half;
        const float dx = x - pose.at.x, dz = z - pose.at.z, span = h.x + h.y + h.z + 0.5f;
        if (std::abs(dx) > span || std::abs(dz) > span) continue;
        float lo = -span, hi = span;
        const auto clip = [&](float a, float b, float c, float half) {
            const float offset = a * dx + c * dz;
            const float extent = half + 0.28f * std::sqrt(a * a + c * c);
            if (std::abs(b) < 0.0001f) return std::abs(offset) <= extent;
            const float centre = -offset / b, reach = extent / std::abs(b);
            lo = std::max(lo, centre - reach);
            hi = std::min(hi, centre + reach);
            return lo <= hi;
        };
        const auto [u, v, w, t] = pose.turn;
        if (!clip(1-2*(v*v+w*w), 2*(u*v+t*w), 2*(u*w-t*v), h.x)
            || !clip(2*(u*v-t*w), 1-2*(u*u+w*w), 2*(v*w+t*u), h.y)
            || !clip(2*(u*w+t*v), 2*(v*w-t*u), 1-2*(u*u+v*v), h.z)) continue;
        const float top = pose.at.y + hi + 2.5f, bottom = pose.at.y + lo - 0.15f;
        // Debris can land inside the player. Leave a vertical escape route.
        if (x == eye.x && z == eye.z && bottom < eye.y - 0.02f && top > eye.y + rise) continue;
        if (top <= eye.y + rise) room.floor = std::max(room.floor, top);
        else room.ceiling = std::min(room.ceiling, bottom);
    }
    return room;
}

bool Game::grounded() const {
    return !flying && !vertical_speed && (eye.y == 2.5f || clearance(eye.x, eye.z, 0.02f).floor >= eye.y - 0.02f);
}

void Game::vertical(float target) {
    const auto [floor, ceiling] = clearance(eye.x, eye.z, 0.02f);
    eye.y = std::clamp(target, floor, std::max(floor, ceiling));
    if (eye.y != target) vertical_speed = 0;
}

void Game::walk(float x, float z, bool stairs) {
    if (x == eye.x && z == eye.z) return;
    const auto [floor, ceiling] = clearance(x, z, stairs ? 0.43f : 0.02f);
    const float y = stairs && floor >= eye.y - 0.43f ? floor : std::max(floor, eye.y);
    if (y > ceiling + 0.0001f) return;
    step_offset = std::clamp(step_offset + (eye.y - y), -0.5f, std::min(0.5f, ceiling - y));
    eye = {x, y, z};
}

void Game::jump(bool toggle_flight) {
    if (toggle_flight) {
        flying = !flying;
        vertical_speed = 0;
    } else if (grounded()) {
        vertical_speed = 7;
    }
}

void Game::move(float forward, float right, float up) {
    if (flying && up) vertical(eye.y + std::clamp(up, -1.0f, 1.0f) * 0.2f);
    const float len_sq = forward * forward + right * right;
    if (len_sq == 0.0f && (!flying || up == 0)) return;
    const float scale = len_sq > 1.0f ? 1.0f / std::sqrt(len_sq) : 1.0f;
    const float step = 0.2f * scale;
    const float f = forward * step;
    const float r = right * step;
    const float sy = sine(yaw), cy = cosine(yaw);
    const bool stairs = grounded();
    walk(std::clamp((eye.x + sy * f) + cy * r, -60.0f, 60.0f), eye.z, stairs);
    walk(eye.x, std::clamp((eye.z - cy * f) + sy * r, -60.0f, 60.0f), stairs);
    move_ring();
}

// Points the cannon so a shot passes through a target, allowing for the drop.
void Game::aim_at(Vec3 target) {
    const float speed = spec(picked).speed;
    yaw = arctangent(target.x - eye.x, eye.z - target.z);
    if (std::abs(pitch) > 0.75f) pitch = 0.06f;
    for (int i = 0; i < 4; i++) {
        const Vec3 d = target - muzzle();
        const float flat = std::sqrt(d.x * d.x + d.z * d.z);
        const float time = flat / (speed * cosine(pitch));
        pitch = arctangent(d.y + 5.0f * time * time, flat);
    }
    move_ring();
}

void Game::pick(ShotKind kind) {
    picked = kind;
    move_ring();
}

bool Game::fire() {
    const bool ready = phase.kind == Phase::Kind::Playing && reload == 0 && shots_left > 0;
    if (!ready || (picked == ShotKind::Bomb && bombs_left == 0)) return false;
    const ShotSpec s = spec(picked);
    const Vec3 d = aim_dir(), start = muzzle();
    const Vec3 right = unit(cross(d, {0, 1, 0})), up = cross(right, d);
    for (int i = 0; i < s.count; i++) {
        // Many balls fill a disc in a sunflower pattern, four layers deep.
        const float turn = static_cast<float>(i) * 2.3999631f;
        const float ring = s.count == 1 ? 0 : std::sqrt((static_cast<float>(i) + 0.5f) / static_cast<float>(s.count));
        const Vec3 side = right * (cosine(turn) * ring) + up * (sine(turn) * ring);
        const Vec3 p = start + side * kClusterRadius + d * (static_cast<float>(i % 4) * kClusterStep);
        const Vec3 v = d * s.speed + side * kSpread;
        if (phys_ball(p.x, p.y, p.z, v.x, v.y, v.z, s.radius, s.density, s.bounce) < 0) {
            if (i == 0) return false;
            break;
        }
        parts.push_back({.half = {s.radius, s.radius, s.radius}, .shade = s.shade, .material = Material::Shot, .look = Look::Shot, .shot = picked});
    }
    reload = kReloadSteps;
    kick = 1;
    play(Sound::Fire, 1000000.0f, start);
    if (!free_play) {
        shots_left--;
        if (picked == ShotKind::Bomb) bombs_left--;
    }
    // A frame can be drawn before the next step, so the new shot needs a position now.
    read_poses();
    return true;
}

// ---------------------------------------------------------------- damage

// Swaps a part for a grid of smaller pieces of itself.
void Game::split(std::size_t slot, int nx, int ny, int nz, float spall) {
    const Part part = parts[slot];
    const Vec3 half{part.half.x / static_cast<float>(nx), part.half.y / static_cast<float>(ny), part.half.z / static_cast<float>(nz)};
    const Vec3 small = half * 0.96f;  // A little space, so the pieces do not start out pressed together.
    const float density = spec(part.material).density;
    for (int x = 0; x < nx; x++)
        for (int y = 0; y < ny; y++)
            for (int z = 0; z < nz; z++) {
                const Vec3 at{static_cast<float>(2 * x + 1 - nx) * half.x, static_cast<float>(2 * y + 1 - ny) * half.y, static_cast<float>(2 * z + 1 - nz) * half.z};
                if (phys_chunk(static_cast<int>(slot), at.x, at.y, at.z, small.x, small.y, small.z, density, 0.0f, spall) < 0) continue;
                parts.push_back({.half = small, .mass = 8.0f * small.x * small.y * small.z * density, .shade = part.shade, .material = Material::Rubble, .look = part.look, .gen = 2});
            }
    phys_remove(static_cast<int>(slot));
    parts[slot].live = false;
}

// Splits a part into two pieces at normalized position `t` along its local `axis`.
void Game::split_at(std::size_t slot, int axis, float t, bool transfer_joints) {
    const Part part = parts[slot];
    const MaterialSpec m = spec(part.material);
    const float density = m.density;
    const float H = axis == 0 ? part.half.x : axis == 1 ? part.half.y : part.half.z;
    const float h[2] = {0.5f * (1.0f + t) * H, 0.5f * (1.0f - t) * H};
    const float o[2] = {0.5f * (t - 1.0f) * H, 0.5f * (t + 1.0f) * H};
    const bool allow_resplit = transfer_joints && (part.gen + 1 < 2) && (parts.size() < 10000);
    int children[2] = {-1, -1};
    for (int k = 0; k < 2; k++) {
        Vec3 offset{};
        Vec3 half_k = part.half;
        if (axis == 0) {
            offset.x = o[k];
            half_k.x = h[k];
        } else if (axis == 1) {
            offset.y = o[k];
            half_k.y = h[k];
        } else {
            offset.z = o[k];
            half_k.z = h[k];
        }
        const Vec3 small = half_k * 0.96f;
        const float child_H = std::max(small.x, std::max(small.y, small.z));
        const bool keep_mat = allow_resplit && child_H >= 0.35f;
        children[k] = phys_chunk(static_cast<int>(slot), offset.x, offset.y, offset.z, small.x, small.y, small.z, density, keep_mat ? m.strength : 0.0f, 0.0f);
        if (children[k] < 0) continue;
        parts.push_back({.half = small, .mass = 8.0f * small.x * small.y * small.z * density, .shade = part.shade,
                         .material = keep_mat ? part.material : Material::Rubble, .look = part.look,
                         .gen = static_cast<std::uint8_t>(keep_mat ? part.gen + 1 : 2)});
    }
    if (transfer_joints) phys_transfer_joints(static_cast<int>(slot), children[0], children[1], axis, t * H);
    phys_remove(static_cast<int>(slot));
    parts[slot].live = false;
}

// Breaks each stone block or brick near a point.
void Game::crack(Vec3 at, float radius) {
    const std::size_t count = parts.size();
    const std::uint32_t before = cracked;
    for (std::size_t i = 0; i < count; i++) {
        const Part part = parts[i];
        if (!part.live || (part.material != Material::Stone && part.material != Material::Brick)) continue;
        const Vec3 d = poses[i].at - at;
        if (dot(d, d) > radius * radius) continue;
        if (part.material == Material::Brick) {
            split(i, part.half.x > part.half.z ? 2 : 1, 1, part.half.x > part.half.z ? 1 : 2, 0.0f);
        } else {
            for (int j = 0; j < 4; j++) {
                const float ox = j % 2 == 0 ? -0.11f : 0.11f, oy = j < 2 ? -0.11f : 0.11f;
                if (phys_chunk(static_cast<int>(i), ox, oy, 0, 0.1f, 0.1f, 0.1f, 2400, 0.0f, 0.0f) >= 0)
                    parts.push_back({.half = {0.1f, 0.1f, 0.1f}, .mass = 19.2f, .shade = part.shade, .material = Material::Rubble, .look = Look::Stone, .gen = 2});
            }
            phys_remove(static_cast<int>(i));
            parts[i].live = false;
        }
        cracked++;
    }
    if (cracked > before) play(Sound::Crack, 20000.0f * static_cast<float>(cracked - before), at);
}

void Game::take_hits() {
    std::array<Hit, 256> buffer;
    const int n = phys_hits(buffer.data(), buffer.size());
    for (const Hit& hit : std::span(buffer).first(static_cast<std::size_t>(n))) {
        const auto slot = static_cast<std::size_t>(hit.slot);
        Part& shot = parts[slot];
        if (shot.material != Material::Shot || shot.spent) continue;
        switch (shot.shot) {
            case ShotKind::Bomb:
                shot.spent = true;
                fuses.push_back({slot, kFuseSteps});
                break;
            case ShotKind::IronBall:
            case ShotKind::Boulder:
                if (hit.solid == 0 || hit.speed < kCrackSpeed) break;
                shot.spent = true;
                crack(hit.at, spec(shot.shot).crack);  // Invalidates shot.
                break;
            case ShotKind::Bouncy:
            case ShotKind::Grapeshot: break;
        }
    }
}

// Glass shatters, bricks and stone crush or split, and long timbers snap under load or bending.
void Game::take_crushed() {
    std::array<Crushed, 256> buffer;
    const int n = phys_crushed(buffer.data(), buffer.size());
    std::size_t panes = 0, last_pane = 0;
    std::size_t split_beams = 0, last_beam = 0;
    std::size_t crushed_masonry = 0, last_masonry = 0;
    for (const Crushed& c : std::span(buffer).first(static_cast<std::size_t>(n))) {
        const auto slot = static_cast<std::size_t>(c.slot);
        const Part part = parts[slot];
        if (!part.live) continue;
        const int axis = (part.half.x >= part.half.y && part.half.x >= part.half.z) ? 0
                       : (part.half.y >= part.half.z) ? 1 : 2;
        const float longest = axis == 0 ? part.half.x : axis == 1 ? part.half.y : part.half.z;
        if (part.material == Material::Glass) {
            const bool wide = part.half.x > part.half.z;
            split(slot, wide ? 2 : 1, 3, wide ? 1 : 2, 0.0f);
            panes++;
            last_pane = slot;
        } else if (part.material == Material::Brick || part.material == Material::Stone) {
            if (c.mode > 0.5f && parts.size() < 10000) {
                const int min_axis = (part.half.x <= part.half.y && part.half.x <= part.half.z) ? 0
                                   : (part.half.y <= part.half.z) ? 1 : 2;
                split(slot, min_axis == 0 ? 1 : 2, min_axis == 1 ? 1 : 2, min_axis == 2 ? 1 : 2, 1.8f);
                cracked++;
                crushed_masonry++;
                last_masonry = slot;
            } else if (longest >= 0.2f) {
                split_at(slot, axis, c.along, true);
                cracked++;
                crushed_masonry++;
                last_masonry = slot;
            }
        } else if (part.material == Material::Timber && longest >= 0.35f) {
            split_at(slot, axis, c.along, true);
            split_beams++;
            last_beam = slot;
        }
    }
    if (panes > 0) play(Sound::Glass, 3000.0f * static_cast<float>(panes), poses[last_pane].at);
    if (split_beams > 0) play(Sound::Snap, 5000.0f * static_cast<float>(split_beams), poses[last_beam].at);
    if (crushed_masonry > 0) play(Sound::Crack, 12000.0f * static_cast<float>(crushed_masonry), poses[last_masonry].at);
}

void Game::burn_fuses() {
    for (Fuse& fuse : fuses) {
        if (--fuse.left > 0) continue;
        const Vec3 at = poses[fuse.slot].at;
        crack(at, spec(ShotKind::Bomb).crack);
        phys_blast(at.x, at.y, at.z, kBlastRadius, kBlastImpulse);
        play(Sound::Blast, 5000000.0f, at);
        phys_remove(static_cast<int>(fuse.slot));
        parts[fuse.slot].live = false;
    }
    std::erase_if(fuses, [](const Fuse& f) { return f.left == 0; });
}

void Game::watch_dummies() {
    for (Dummy& dummy : dummies)
        if (poses[dummy.head].at.y < dummy.height - kDownDrop) dummy.down = true;
}

// ---------------------------------------------------------------- scoring and turns

// Mass times height, summed over everything except shots and dummies.
// A part can fall off the edge of the ground, so nothing counts below zero.
float Game::standing() const {
    float total = 0;
    for (const auto& [part, pose] : std::views::zip(parts, poses))
        if (part.live) total += part.mass * std::max(pose.at.y, 0.0f);
    return total;
}

std::uint32_t Game::stars() const { return score >= 0.85f ? 3 : score >= 0.7f ? 2 : score >= 0.5f ? 1 : 0; }

std::size_t Game::live_parts() const { return static_cast<std::size_t>(std::ranges::count_if(parts, &Part::live)); }

std::size_t Game::dummies_down() const { return static_cast<std::size_t>(std::ranges::count_if(dummies, &Dummy::down)); }

// One tick of the rules, after the physics has moved everything.
void Game::tick() {
    read_poses();
    make_sounds();
    take_hits();
    take_crushed();
    burn_fuses();
    read_poses();
    if (!flying && (vertical_speed != 0 || eye.y > 2.5f)) {
        vertical_speed -= 0.3f;
        vertical(eye.y + vertical_speed / 60.0f);
    }
    step_offset *= 0.7f;
    kick *= 0.88f;
    if (reload > 0) reload--;
    const float total = standing();
    if (start_total > 0) score = std::clamp(1.0f - total / start_total, 0.0f, 1.0f);
    switch (phase.kind) {
        case Phase::Kind::Settling:
            if (--phase.left == 0 || phys_awake() == 0) {
                phys_hold(0);
                start_total = total;
                for (Dummy& dummy : dummies) dummy.height = poses[dummy.head].at.y;
                phase = {Phase::Kind::Playing};
            }
            break;
        case Phase::Kind::Playing:
            watch_dummies();
            if (shots_left == 0) phase = {Phase::Kind::Ending, kEndingSteps};
            break;
        case Phase::Kind::Ending:
            watch_dummies();
            if (--phase.left == 0 || phys_awake() == 0) phase = {Phase::Kind::Finished};
            break;
        case Phase::Kind::Finished: break;
    }
    move_ring();
}
