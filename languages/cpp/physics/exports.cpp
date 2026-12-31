// The functions the game calls. The contract is in ../../CONTRACT.md.
#include "world.hpp"
#include <algorithm>
#include <memory>
#include <ranges>

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))
extern "C" __attribute__((import_module("env"), import_name("phys_out"))) void phys_out(const float* data, std::size_t floats);

namespace {

constexpr std::size_t kMaxReports = 256;

struct Physics {
    World world;
    std::vector<float> out;

    void ensure(std::size_t floats) {
        if (out.size() < floats) out.resize(floats);
    }
    int send(std::size_t floats, int count) {
        phys_out(out.data(), floats);
        return count;
    }
    void put(std::span<float, 3> dst, Vec3 v) {
        dst[0] = v.x;
        dst[1] = v.y;
        dst[2] = v.z;
    }
};

Physics& at(std::uint64_t handle) { return *reinterpret_cast<Physics*>(static_cast<std::uintptr_t>(handle)); }

// Part -1 of the contract is the ground, which is number 0 here.
std::size_t body(int slot) { return static_cast<std::size_t>(slot + 1); }
float slot(std::size_t body) { return static_cast<float>(body) - 1; }

}  // namespace

EXPORT(phys_new) std::uint64_t phys_new() {
    auto p = std::make_unique<Physics>();
    p->world.reset();
    return reinterpret_cast<std::uintptr_t>(p.release());
}
EXPORT(phys_reset) void phys_reset(std::uint64_t h) { at(h).world.reset(); }
EXPORT(phys_hold) void phys_hold(std::uint64_t h, int on) { at(h).world.hold(on != 0); }

EXPORT(phys_box)
int phys_box(std::uint64_t h, float x, float y, float z, float qx, float qy, float qz, float qw, float hx, float hy, float hz, float density, float friction, float strength) {
    const int slot = at(h).world.add({.at = {x, y, z}, .turn = {qx, qy, qz, qw}, .half = {hx, hy, hz}, .friction = friction, .strength = strength}, density);
    if (slot < 0) __builtin_trap();
    return slot;
}
EXPORT(phys_chunk)
int phys_chunk(std::uint64_t h, int from, float ox, float oy, float oz, float hx, float hy, float hz, float density, float strength, float spall) {
    World& w = at(h).world;
    return from >= 0 && w.is_live(body(from)) ? w.add_chunk(body(from), {ox, oy, oz}, {hx, hy, hz}, density, strength, spall) : -1;
}
EXPORT(phys_transfer_joints)
void phys_transfer_joints(std::uint64_t h, int parent, int child0, int child1, int axis, float split_coord) {
    World& w = at(h).world;
    if (parent >= 0 && w.is_live(body(parent))) {
        const int c0 = child0 >= 0 ? static_cast<int>(body(child0)) : -1;
        const int c1 = child1 >= 0 ? static_cast<int>(body(child1)) : -1;
        w.transfer_joints(body(parent), c0, c1, axis, split_coord);
    }
}
EXPORT(phys_ball) int phys_ball(std::uint64_t h, float x, float y, float z, float vx, float vy, float vz, float radius, float density, float bounce) {
    return at(h).world.add({.at = {x, y, z}, .half = {radius, radius, radius}, .ball = true, .friction = 0.6f, .bounce = bounce}, density, {vx, vy, vz});
}
EXPORT(phys_remove) void phys_remove(std::uint64_t h, int slot) {
    World& w = at(h).world;
    if (slot >= 0 && w.is_live(body(slot))) w.remove(body(slot));
}
EXPORT(phys_weld) void phys_weld(std::uint64_t h, int a, int b, float x, float y, float z, float force, float torque, float turn) {
    at(h).world.join(body(a), body(b), {x, y, z}, force, torque, turn, 0, -1);
}
EXPORT(phys_limb) void phys_limb(std::uint64_t h, int a, int b, float x, float y, float z, float force, float torque, float bend, int figure) {
    at(h).world.join(body(a), body(b), {x, y, z}, force, torque, 0, bend, figure);
}
EXPORT(phys_blast) void phys_blast(std::uint64_t h, float x, float y, float z, float radius, float impulse) { at(h).world.blast({x, y, z}, radius, impulse); }
EXPORT(phys_step) void phys_step(std::uint64_t h) { at(h).world.step(); }
EXPORT(phys_awake) int phys_awake(std::uint64_t h) { return at(h).world.awake(); }
EXPORT(phys_broken) int phys_broken(std::uint64_t h) { return at(h).world.broken; }

EXPORT(phys_hits) int phys_hits(std::uint64_t h) {
    Physics& p = at(h);
    p.ensure(kMaxReports * 6);
    const std::span<float> out_span(p.out);
    std::size_t n = 0, off = 0;
    for (const Meeting& m : p.world.meetings) {
        const bool a_shot = p.world.bodies[m.a].ball, b_shot = p.world.bodies[m.b].ball;
        if (a_shot == b_shot || n == kMaxReports) continue;
        const std::span<float, 6> dst(out_span.subspan(off, 6));
        dst[0] = m.place.x;
        dst[1] = m.place.y;
        dst[2] = m.place.z;
        dst[3] = m.speed;
        dst[4] = slot(a_shot ? m.a : m.b);
        dst[5] = m.a == 0 ? 0.0f : 1.0f;
        off += 6;
        n++;
    }
    return p.send(off, static_cast<int>(n));
}

EXPORT(phys_knocks) int phys_knocks(std::uint64_t h, int count) {
    Physics& p = at(h);
    struct Knock {
        float energy;
        const Meeting* m;
    };
    std::vector<Knock> knocks;
    knocks.reserve(p.world.meetings.size());
    for (const Meeting& m : p.world.meetings) {
        const Body &a = p.world.bodies[m.a], &b = p.world.bodies[m.b];
        if (!b.live) continue;
        const float mass = m.a == 0 || !a.live ? b.mass : b.mass * a.mass / (b.mass + a.mass);
        knocks.push_back({0.5f * mass * m.speed * m.speed, &m});
    }
    // In order of energy. Equal ones keep the order they came in.
    std::ranges::stable_sort(knocks, std::ranges::greater{}, &Knock::energy);
    knocks.resize(std::min({knocks.size(), static_cast<std::size_t>(count), kMaxReports}));
    p.ensure(knocks.size() * 6);
    const std::span<float> out_span(p.out);
    std::size_t off = 0;
    for (const Knock& k : knocks) {
        const std::span<float, 6> dst(out_span.subspan(off, 6));
        dst[0] = k.m->place.x;
        dst[1] = k.m->place.y;
        dst[2] = k.m->place.z;
        dst[3] = k.energy;
        dst[4] = slot(k.m->b);
        dst[5] = slot(k.m->a);
        off += 6;
    }
    return p.send(off, static_cast<int>(knocks.size()));
}

EXPORT(phys_snapped) int phys_snapped(std::uint64_t h) {
    Physics& p = at(h);
    p.ensure(3);
    p.put(std::span<float, 3>(p.out.data(), 3), p.world.snapped_at);
    return p.send(3, p.world.snapped);
}

EXPORT(phys_crushed) int phys_crushed(std::uint64_t h) {
    Physics& p = at(h);
    p.ensure(kMaxReports * 3);
    const std::span<float> out_span(p.out);
    std::size_t n = 0, off = 0;
    for (std::size_t i = 1; !p.world.held() && i < p.world.bodies.size() && n < kMaxReports; i++) {
        const Body& b = p.world.bodies[i];
        if (!b.live || !b.awake || b.strength <= 0.0f) continue;
        const float health = most(1.0f - b.fatigue, 0.05f);
        const float eff_crush = (b.load / b.strength) / health;
        const float eff_flex = b.bend_stress / health;
        if (eff_crush >= 1.0f || eff_flex >= 1.0f || b.fatigue >= 1.0f) {
            const bool compress = eff_crush >= eff_flex;
            const std::span<float, 3> dst(out_span.subspan(off, 3));
            dst[0] = slot(i);
            dst[1] = compress ? b.peak_along : b.bend_along;
            dst[2] = compress ? 1.0f : 0.0f;
            off += 3;
            n++;
        }
    }
    return p.send(off, static_cast<int>(n));
}

EXPORT(phys_poses) int phys_poses(std::uint64_t h) {
    Physics& p = at(h);
    const std::size_t count = p.world.bodies.size() - 1;
    p.ensure(count * 7);
    const std::span<float> out_span(p.out);
    std::size_t off = 0;
    for (const Body& b : p.world.bodies | std::views::drop(1)) {
        const std::span<float, 7> dst(out_span.subspan(off, 7));
        dst[0] = b.at.x;
        dst[1] = b.at.y;
        dst[2] = b.at.z;
        dst[3] = b.turn.x;
        dst[4] = b.turn.y;
        dst[5] = b.turn.z;
        dst[6] = b.turn.w;
        off += 7;
    }
    return p.send(off, static_cast<int>(count));
}

EXPORT(phys_stress) int phys_stress(std::uint64_t h) {
    Physics& p = at(h);
    const std::size_t count = p.world.bodies.size() - 1;
    p.ensure(count * 8);
    const std::span<float> out_span(p.out);
    std::size_t off = 0;
    for (const Body& b : p.world.bodies | std::views::drop(1)) {
        const std::span<float, 8> dst(out_span.subspan(off, 8));
        if (!b.live) {
            for (std::size_t k = 0; k < 8; k++) dst[k] = 0.0f;
        } else {
            const float health = most(1.0f - b.fatigue, 0.05f);
            const bool strong = b.strength > 0.0f;
            for (std::size_t k = 0; k < 6; k++) dst[k] = most(strong ? (b.face_load[k] / b.strength) / health : 0.0f, b.face_strain[k]);
            dst[6] = strong ? b.bend_stress / health : 0.0f;
            dst[7] = most(b.joint_damage, b.fatigue);
        }
        off += 8;
    }
    return p.send(off, static_cast<int>(count));
}

EXPORT(phys_ray) int phys_ray(std::uint64_t h, float ax, float ay, float az, float bx, float by, float bz) {
    Physics& p = at(h);
    Vec3 point;
    if (!p.world.ray({ax, ay, az}, {bx, by, bz}, point)) return 0;
    p.ensure(3);
    p.put(std::span<float, 3>(p.out.data(), 3), point);
    return p.send(3, 1);
}
