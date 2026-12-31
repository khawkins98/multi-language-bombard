// The parts, who is near whom, and who sleeps.
#include "world.hpp"
#include <algorithm>
#include <limits>
#include <ranges>

namespace {

constexpr std::size_t kMaxSlots = 12000;
constexpr std::size_t kMaxJoints = 24000;
constexpr float kBlastSpeed = 18;
constexpr float kFloor = -20;  // Whatever rolls off the edge would fall for ever and never count as still.
constexpr float kStillTime = 0.5f;

// The grid covers 40 by 20 by 40 metres and then repeats. Parts that far apart only cost a look at each other.
constexpr float kCellsPerMetre = 0.8f;
constexpr int kAcross = 32, kUp = 16;
constexpr std::size_t kCells = static_cast<std::size_t>(kAcross * kUp * kAcross);

constexpr std::size_t kNone = std::numeric_limits<std::size_t>::max();

int cell(float v) { return static_cast<int>(std::floor(v * kCellsPerMetre)); }

template <typename Visit>
void each_cell(Vec3 low, Vec3 high, Visit visit) {
    const int y0 = cell(low.y), y1 = cell(high.y);
    const int z0 = cell(low.z), z1 = cell(high.z);
    const int x0 = cell(low.x), x1 = cell(high.x);
    for (int y = y0; y <= y1; y++) {
        const std::size_t yoff = static_cast<std::size_t>((y & (kUp - 1)) * (kAcross * kAcross));
        for (int z = z0; z <= z1; z++) {
            const std::size_t zoff = yoff + static_cast<std::size_t>((z & (kAcross - 1)) * kAcross);
            for (int x = x0; x <= x1; x++)
                visit(zoff + static_cast<std::size_t>(x & (kAcross - 1)));
        }
    }
}

inline bool near(const Aabb& a, const Aabb& b) {
    return a.low.x <= b.high.x && b.low.x <= a.high.x && a.low.y <= b.high.y && b.low.y <= a.high.y && a.low.z <= b.high.z && b.low.z <= a.high.z;
}

// Turns counts into where each list ends. Filling every list backwards then leaves where it starts.
std::uint32_t run_up(std::vector<std::uint32_t>& counts) {
    std::uint32_t total = 0;
    for (std::uint32_t& n : counts) total += n, n = total;
    return total;
}

}  // namespace

void World::reset() {
    *this = World{};
    bodies.push_back({.awake = false, .friction = 0.6f, .axes = axes_of({})});
    motion.emplace_back();
    aabb_.emplace_back();
    mass_.emplace_back();
    beam_loads_.emplace_back();
}

// Works out what follows from a part's pose. The space a ball takes includes where it is going.
void World::refresh(std::size_t i) {
    Body& b = bodies[i];
    Aabb& box = aabb_[i];
    b.axes = axes_of(b.turn);
    mass_[i] = {b.per_mass, turned(b.axes, b.per_inertia)};
    const Vec3 around = b.ball ? b.half : absolute(b.axes.x) * b.half.x + absolute(b.axes.y) * b.half.y + absolute(b.axes.z) * b.half.z;
    constexpr Vec3 margin{kMargin, kMargin, kMargin};
    box.low = b.at - around - margin;
    box.high = b.at + around + margin;
    if (!b.ball) return;
    const Vec3 path = motion[i].v * kStep;
    box.low += {least(path.x, 0), least(path.y, 0), least(path.z, 0)};
    box.high += {most(path.x, 0), most(path.y, 0), most(path.z, 0)};
}

int World::add(Body b, float density, Vec3 velocity) {
    if (bodies.size() > kMaxSlots) return -1;
    const Vec3 h = b.half, s{h.x * h.x, h.y * h.y, h.z * h.z};
    if (b.ball) {
        b.mass = 4.1887903f * h.x * s.x * density;
        const float k = 2.5f / (b.mass * s.x);
        b.per_inertia = {k, k, k};
    } else {
        b.mass = 8 * h.x * h.y * h.z * density;
        const float third = b.mass / 3;
        const Vec3 inertia{third * (s.y + s.z), third * (s.x + s.z), third * (s.x + s.y)};
        // A long part turns about its length so easily that whatever is fixed to its side shakes it apart.
        const float floor = 0.5f * most(inertia.x, most(inertia.y, inertia.z));
        b.per_inertia = {1 / most(inertia.x, floor), 1 / most(inertia.y, floor), 1 / most(inertia.z, floor)};
    }
    b.per_mass = 1 / b.mass;
    bodies.push_back(b);
    motion.push_back({velocity, {}});
    aabb_.emplace_back();
    mass_.emplace_back();
    beam_loads_.emplace_back();
    refresh(bodies.size() - 1);
    grid_fresh_ = links_fresh_ = false;
    return static_cast<int>(bodies.size()) - 2;
}

int World::add_chunk(std::size_t from, Vec3 offset, Vec3 half, float density, float strength, float spall) {
    const Body& whole = bodies[from];
    const Vec3 world_off = whole.axes * offset;
    const Vec3 parent_w = motion[from].w;
    Vec3 vel = motion[from].v + cross(parent_w, world_off);
    if (spall > 0.0f) {
        const float len = length(world_off);
        if (len > 1e-4f) vel += world_off * (spall / len);
    }
    const int slot = add({.at = whole.at + world_off, .turn = whole.turn, .half = half, .friction = 0.6f, .strength = strength}, density, vel);
    if (slot >= 0) motion[static_cast<std::size_t>(slot + 1)].w = parent_w;
    return slot;
}

void World::compute_arms(Joint& j) const {
    const Body& b = bodies[j.b];
    const int bn = (std::fabs(j.normal_b.x) > 0.5f) ? 0 : (std::fabs(j.normal_b.y) > 0.5f) ? 1 : 2;
    const int t1 = (bn + 1) % 3;
    const int t2 = (bn + 2) % 3;
    const float b1 = comp(b.half, t1);
    const float b2 = comp(b.half, t2);
    if (j.a == 0) {
        j.arm1 = most(b1, 0.10f);
        j.arm2 = most(b2, 0.10f);
    } else {
        const Body& a = bodies[j.a];
        const Vec3 d1 = absolute(to_local(a.axes, b.axes[t1]));
        const Vec3 d2 = absolute(to_local(a.axes, b.axes[t2]));
        j.arm1 = most(least(dot(d1, a.half), b1), 0.10f);
        j.arm2 = most(least(dot(d2, a.half), b2), 0.10f);
    }
}

void World::transfer_joints(std::size_t parent, int child0, int child1, int axis, float split_coord) {
    const Body& p = bodies[parent];
    for (Joint& j : joints_) {
        if (j.force < 10000.0f) continue;
        if (j.a != parent && j.b != parent) continue;
        const bool is_a = (j.a == parent);
        const Vec3 at_p = is_a ? j.at_a : j.at_b;
        const int target = comp(at_p, axis) < split_coord ? child0 : child1;
        if (target <= 0) continue;
        const std::size_t t = static_cast<std::size_t>(target);
        if (!is_live(t)) continue;
        const Body& child = bodies[t];
        const Vec3 world_at = p.at + p.axes * at_p;
        const Vec3 new_at = to_local(child.axes, world_at - child.at);
        if (is_a) {
            j.a = t;
            j.at_a = new_at;
        } else {
            j.b = t;
            j.at_b = new_at;
        }
        compute_arms(j);
        if (j.a > 0) wake(j.a);
        wake(j.b);
    }
    links_fresh_ = false;
}

void World::remove(std::size_t i) {
    wake(i);
    bodies[i].live = bodies[i].awake = false;
    std::erase_if(joints_, [&](const Joint& j) { return j.a == i || j.b == i; });
    grid_fresh_ = links_fresh_ = false;
}

void World::join(std::size_t a, std::size_t b, Vec3 at, float force, float torque, float turn, float bend, int figure) {
    if (joints_.size() >= kMaxJoints || !is_live(a) || !is_live(b)) __builtin_trap();
    const Body &p = bodies[a], &q = bodies[b];
    const Vec3 at_b = to_local(q.axes, at - q.at);
    const float ux = std::fabs(at_b.x) / most(q.half.x, 1e-4f);
    const float uy = std::fabs(at_b.y) / most(q.half.y, 1e-4f);
    const float uz = std::fabs(at_b.z) / most(q.half.z, 1e-4f);
    Vec3 normal_b{};
    if (uy >= ux && uy >= uz) normal_b = {0, at_b.y < 0 ? 1.0f : -1.0f, 0};
    else if (ux >= uz) normal_b = {at_b.x < 0 ? 1.0f : -1.0f, 0, 0};
    else normal_b = {0, 0, at_b.z < 0 ? 1.0f : -1.0f};
    Joint j{.a = a, .b = b, .at_a = to_local(p.axes, at - p.at), .at_b = at_b, .normal_b = normal_b, .rest = reversed(p.turn) * q.turn,
            .force = force, .torque = torque, .turn = turn, .bend = 2 * sine(bend * 0.5f), .figure = figure};
    compute_arms(j);
    joints_.push_back(j);
    links_fresh_ = false;
}

void World::blast(Vec3 at, float radius, float impulse) {
    for (std::size_t i = 1; i < bodies.size(); i++) {
        const Body& b = bodies[i];
        if (!b.live) continue;
        const Vec3 to = to_local(b.axes, at - b.at), out = absolute(to) - b.half;
        const float fade = 1 - (length({most(out.x, 0), most(out.y, 0), most(out.z, 0)}) - radius) / (0.5f * radius);
        if (fade <= 0) continue;
        const Vec3 away = length(to) > 0 ? -unit(to) : Vec3{0, 1, 0}, shown = absolute(away);
        const float area = 4 * (shown.x * b.half.y * b.half.z + shown.y * b.half.x * b.half.z + shown.z * b.half.x * b.half.y);
        const float speed = least(least(fade, 1) * impulse * area * b.per_mass, kBlastSpeed);
        wake(i);
        motion[i].v += b.axes * away * speed;
    }
}

int World::awake() const {
    return static_cast<int>(std::ranges::count_if(bodies, &Body::awake));
}

void World::step() {
    meetings.clear();
    snapped = 0;
    awake_.clear();
    for (std::size_t i = 1; i < bodies.size(); i++) if (bodies[i].awake) awake_.push_back(i);
    if (awake_.empty()) return;
    find_contacts();
    solve();
    finish();
    check_joints();
    sleep();
    for (const std::size_t i : awake_) if (bodies[i].at.y < kFloor) remove(i);
}

// ---------------------------------------------------------------- who is where

void World::build_grid() {
    if (grid_fresh_) return;
    grid_fresh_ = true;
    cells_.assign(kCells + 1, 0);
    for (std::size_t i = 1; i < bodies.size(); i++) if (bodies[i].live) each_cell(aabb_[i].low, aabb_[i].high, [&](std::size_t c) { cells_[c]++; });
    cell_parts_.resize(run_up(cells_));
    for (std::size_t i = bodies.size() - 1; i > 0; i--) if (bodies[i].live) each_cell(aabb_[i].low, aabb_[i].high, [&](std::size_t c) { cell_parts_[--cells_[c]] = static_cast<std::uint32_t>(i); });
}

void World::link_partners() {
    if (links_fresh_) return;
    links_fresh_ = true;
    links_.assign(bodies.size() + 1, 0);
    for (const Joint& j : joints_) links_[j.a]++, links_[j.b]++;
    link_parts_.resize(run_up(links_));
    for (const Joint& j : joints_) link_parts_[--links_[j.a]] = static_cast<std::uint32_t>(j.b), link_parts_[--links_[j.b]] = static_cast<std::uint32_t>(j.a);
}

void World::find_contacts() {
    build_grid();
    link_partners();
    contacts_.clear();
    points_.clear();
    rank_.assign(bodies.size(), kNone);
    for (std::size_t k = 0; k < awake_.size(); k++) rank_[awake_[k]] = k;
    first_touch_.assign(bodies.size(), -1);
    next_touch_.clear();
    for (const Touch& t : touches_) link(t);
    seen_.assign(bodies.size(), kNone);
    // The list grows while this runs, when something that sleeps is touched.
    for (std::size_t k = 0; k < awake_.size(); k++) meet_neighbours(k);
}

void World::link(const Touch& t) {
    next_touch_.push_back(first_touch_[t.b]);
    first_touch_[t.b] = static_cast<int>(next_touch_.size()) - 1;
}

// Finds what the part at this place in the awake list touches, leaving out what came earlier in the list.
void World::meet_neighbours(std::size_t rank) {
    const std::size_t i = awake_[rank];
    seen_[i] = rank;
    // Joined parts do not collide.
    const std::uint32_t lb = links_[i], le = links_[i + 1];
    for (const std::uint32_t partner : std::span(link_parts_).subspan(lb, le - lb)) seen_[partner] = rank;
    const Aabb bi = aabb_[i];
    Manifold found;
    if (seen_[0] != rank && collide_ground(bodies[i], bi, motion[i].v, found)) touch(0, i, find_touch(0, i), found);
    const std::span<const std::uint32_t> parts_span(cell_parts_);
    const int y0 = cell(bi.low.y), y1 = cell(bi.high.y);
    const int z0 = cell(bi.low.z), z1 = cell(bi.high.z);
    const int x0 = cell(bi.low.x), x1 = cell(bi.high.x);
    for (int y = y0; y <= y1; y++) {
        const std::size_t yoff = static_cast<std::size_t>((y & (kUp - 1)) * (kAcross * kAcross));
        for (int z = z0; z <= z1; z++) {
            const std::size_t zoff = yoff + static_cast<std::size_t>((z & (kAcross - 1)) * kAcross);
            for (int x = x0; x <= x1; x++) {
                const std::size_t c = zoff + static_cast<std::size_t>(x & (kAcross - 1));
                const std::uint32_t begin = cells_[c], end = cells_[c + 1];
                for (const std::uint32_t raw_j : parts_span.subspan(begin, end - begin)) {
                    const std::size_t j = raw_j;
                    if (seen_[j] == rank) continue;
                    seen_[j] = rank;
                    if (rank_[j] < rank || !near(bi, aabb_[j])) continue;
                    const std::size_t a = std::min(i, j), b = std::max(i, j);
                    const int old_idx = find_touch(a, b);
                    const int hint = old_idx >= 0 ? touches_[static_cast<std::size_t>(old_idx)].axis : -1;
                    if (!collide(bodies[a], bodies[b], (motion[b].v - motion[a].v) * kStep, hint, found)) continue;
                    wake(j);
                    touch(a, b, old_idx, found);
                }
            }
        }
    }
}

bool World::ray(Vec3 from, Vec3 to, Vec3& out) {
    build_grid();
    float nearest = 2;
    if (from.y >= 0 && to.y < 0) {
        const float t = from.y / (from.y - to.y);
        const Vec3 p = from + (to - from) * t;
        if (std::fabs(p.x) <= 150 && std::fabs(p.z) <= 150) nearest = t;
    }
    // A long line crosses so many cells that it is quicker to ask every part.
    if (length(to - from) > 10) {
        for (std::size_t i = 1; i < bodies.size(); i++) if (bodies[i].live) nearest = least(nearest, meet(bodies[i], from, to));
    } else {
        const Vec3 low{least(from.x, to.x), least(from.y, to.y), least(from.z, to.z)}, high{most(from.x, to.x), most(from.y, to.y), most(from.z, to.z)};
        each_cell(low, high, [&](std::size_t c) { for (std::uint32_t k = cells_[c]; k < cells_[c + 1]; k++) nearest = least(nearest, meet(bodies[cell_parts_[k]], from, to)); });
    }
    if (nearest > 1) return false;
    out = from + (to - from) * nearest;
    return true;
}

// ---------------------------------------------------------------- sleep

// Wakes a part and everything that went to sleep with it.
void World::wake(std::size_t i) {
    if (bodies[i].awake || !bodies[i].live) return;
    const std::size_t island = bodies[i].island;
    rank_.resize(bodies.size(), kNone);
    first_touch_.resize(bodies.size(), -1);
    for (std::size_t k = 1; k < bodies.size(); k++) {
        Body& b = bodies[k];
        if (!b.live || b.awake || b.island != island) continue;
        b.awake = true;
        b.still = 0;
        rank_[k] = awake_.size();
        awake_.push_back(k);
    }
    // What they remember about each other comes back with them.
    std::erase_if(resting_, [&](const Touch& t) {
        if (!bodies[t.b].awake) return false;
        touches_.push_back(t);
        link(t);
        return true;
    });
}

// Puts parts to sleep once everything they touch or are joined to has been still for a while.
void World::sleep() {
    if (std::ranges::none_of(awake_, [&](std::size_t i) { return bodies[i].still >= kStillTime; })) return;
    parent_.resize(bodies.size());
    for (const std::size_t i : awake_) parent_[i] = i;
    const auto root = [&](std::size_t i) {
        while (parent_[i] != i) i = parent_[i] = parent_[parent_[i]];
        return i;
    };
    const auto unite = [&](std::size_t a, std::size_t b) {
        if (a == 0) return;
        a = root(a), b = root(b);
        parent_[std::max(a, b)] = std::min(a, b);
    };
    for (const ContactRow& c : contacts_) unite(c.a, c.b);
    for (const Joint& j : joints_) if (bodies[j.b].awake) unite(j.a, j.b);
    // An island is only as still as its liveliest part. The root keeps count for the rest.
    for (const std::size_t i : awake_) {
        const std::size_t r = root(i);
        bodies[r].still = least(bodies[r].still, bodies[i].still);
    }
    for (const std::size_t i : awake_) {
        const std::size_t r = root(i);
        if (bodies[r].still < kStillTime) continue;
        bodies[i].awake = false;
        bodies[i].island = r;
        motion[i] = {};
    }
    std::erase_if(touches_, [&](const Touch& t) {
        if (bodies[t.b].awake) return false;
        resting_.push_back(t);
        return true;
    });
}
