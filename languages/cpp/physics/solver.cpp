// Moves the awake parts by one step. Every joint and contact is a spring that is stiff but heavily damped, solved one
// after another, six times a step.
#include "world.hpp"
#include <algorithm>

namespace {

constexpr float kGravity = 10;
constexpr float kMostSpin = 47;       // Radians a second: a quarter of a turn in two steps.
constexpr float kPushOut = 4.5f;      // Metres a second at which overlapping parts may be pushed apart.
constexpr float kBounceSpeed = 1;     // Slower meetings do not bounce, and are not worth reporting.
constexpr float kSamePlace = 0.0025f;  // The square of 5 cm.
constexpr float kRolling = 0.05f;
constexpr float kDrag = 0.05f;        // The share of its speed a part loses in a second, roughly.
constexpr float kSpinDrag = 1.0f;
constexpr float kStillSpeed = 0.06f;  // Metres a second. Slower parts count as still.
constexpr float kLimpForce = 8;       // How much harder a limp limb holds on.

Softness softness(float hertz, float damping) {
    const float omega = 6.2831853f * hertz, a1 = 2 * damping + kSub * omega, a2 = kSub * omega * a1, a3 = 1 / (1 + a2);
    return {omega / a1, a2 * a3, a3};
}

Row row(Vec3 along, Vec3 from_a, Vec3 from_b, const Mass& a, const Mass& b, float impulse) {
    const Vec3 arm_a = cross(from_a, along), arm_b = cross(from_b, along), turn_a = a.per_inertia * arm_a, turn_b = b.per_inertia * arm_b;
    return {arm_a, arm_b, turn_a, turn_b, 1 / (a.per_mass + b.per_mass + dot(arm_a, turn_a) + dot(arm_b, turn_b)), impulse};
}

// How fast b moves away from a along a row.
float speed(const Row& r, Vec3 along, const Motion& a, const Motion& b) { return dot(along, b.v - a.v) + dot(b.w, r.arm_b) - dot(a.w, r.arm_a); }

void push(const Row& r, Vec3 along, float impulse, const ContactRow& c, Motion& a, Motion& b) {
    a.v -= along * (impulse * c.per_a);
    a.w -= r.turn_a * impulse;
    b.v += along * (impulse * c.per_b);
    b.w += r.turn_b * impulse;
}

}  // namespace

// ---------------------------------------------------------------- getting ready

const Touch* World::find_touch(std::size_t a, std::size_t b) const {
    for (int t = first_touch_[b]; t >= 0; t = next_touch_[static_cast<std::size_t>(t)]) if (touches_[static_cast<std::size_t>(t)].a == a) return &touches_[static_cast<std::size_t>(t)];
    return nullptr;
}

void World::touch(std::size_t a, std::size_t b, const Touch* old, const Manifold& m) {
    const Body &p = bodies[a], &q = bodies[b];
    const Mass &ma = mass_[a], &mb = mass_[b];
    ContactRow c{.a = a, .b = b, .first = points_.size(), .count = m.count, .normal = m.normal, .side = {}, .per_a = ma.per_mass, .per_b = mb.per_mass,
                 .friction = std::sqrt(p.friction * q.friction), .bounce = most(p.bounce, q.bounce)};
    const float share = 1 / static_cast<float>(m.count);
    Vec3 middle_a, middle_b;
    for (int i = 0; i < m.count; i++) {
        const Point& point = m.points[i];
        c.place[i] = to_local(q.axes, point.from_b);
        float impulse = 0, best = kSamePlace;
        for (int k = 0; old && k < old->count; k++) {
            const Vec3 off = old->place[k] - c.place[i];
            if (dot(off, off) < best) best = dot(off, off), impulse = old->push[k];
        }
        PointRow r{.row = row(m.normal, point.from_a, point.from_b, ma, mb, impulse), .gap = point.gap, .speed = 0, .total = 0};
        r.speed = speed(r.row, m.normal, motion[a], motion[b]);
        points_.push_back(r);
        middle_a += point.from_a * share;
        middle_b += point.from_b * share;
    }
    // Friction acts once, in the middle, along two directions and about the normal.
    c.side[0] = unit(cross(m.normal, m.normal.y * m.normal.y > 0.5f ? Vec3{1, 0, 0} : Vec3{0, 1, 0}));
    c.side[1] = cross(c.side[0], m.normal);
    for (int i = 0; i < 2; i++) c.slide[i] = row(c.side[i], middle_a, middle_b, ma, mb, old ? old->slide[i] : 0);
    c.lever = 0;
    for (int i = 0; i < m.count; i++) c.lever += length(m.points[i].from_a - middle_a) * share;
    c.twist_a = ma.per_inertia * m.normal;
    c.twist_b = mb.per_inertia * m.normal;
    c.twist_mass = 1 / (dot(m.normal, c.twist_a) + dot(m.normal, c.twist_b));
    c.twist = old ? old->twist : 0;
    c.axis = m.axis;
    contacts_.push_back(c);
}

void World::prepare_joints() {
    static const Softness kStrong = softness(75, 4), kWeak = softness(35, 4), kLimp = softness(1, 1);
    rows_.clear();
    for (std::size_t i = 0; i < joints_.size(); i++) {
        const Joint& j = joints_[i];
        if (!bodies[j.b].awake) continue;
        const Body &a = bodies[j.a], &b = bodies[j.b];
        const Mass &ma = mass_[j.a], &mb = mass_[j.b];
        const Vec3 from_a = a.axes * j.at_a, from_b = b.axes * j.at_b;
        const Quat off = b.turn * reversed(a.turn * j.rest);
        const float side = off.w < 0 ? -2.0f : 2.0f, per_mass = ma.per_mass + mb.per_mass;
        const Vec3 tilt{off.x * side, off.y * side, off.z * side};
        const Sym3 per_turn = ma.per_inertia + mb.per_inertia;
        JointRow r{.a = j.a, .b = j.b, .joint = i, .from_a = from_a, .from_b = from_b, .gap = (b.at + from_b) - (a.at + from_a), .tilt = tilt,
                   .push_mass = inverse(Sym3{per_mass, per_mass, per_mass} + at_arm(ma.per_inertia, from_a) + at_arm(mb.per_inertia, from_b)),
                   .twist_mass = inverse(per_turn), .hold = j.force < 10000 ? kWeak : kStrong, .spring = j.limp ? kLimp : j.turn > 0 ? softness(j.turn, 1) : (j.force < 10000 ? kWeak : kStrong),
                   .springy = j.limp || j.turn > 0, .limp = j.limp, .push = j.push, .twist = j.twist};
        if (j.limp) {
            const float size = length(tilt);
            r.axis = size > 0 ? tilt * (1 / size) : Vec3{1, 0, 0};
            r.room = j.bend - size;
            r.stop_mass = 1 / dot(r.axis, per_turn * r.axis);
            r.stop = j.stop;
        }
        rows_.push_back(r);
    }
}

// ---------------------------------------------------------------- one step

void World::solve() {
    prepare_joints();
    shift_.assign(bodies.size(), {});
    for (int i = 0; i < kSubsteps; i++) {
        for (const std::size_t k : awake_) {
            Motion& m = motion[k];
            m.v = m.v * (1.0f / (1.0f + kDrag * kSub));
            m.w = m.w * (1.0f / (1.0f + kSpinDrag * kSub));
            m.v.y -= kGravity * kSub;
            const float spin = dot(m.w, m.w);
            if (spin > kMostSpin * kMostSpin) m.w = m.w * (kMostSpin / std::sqrt(spin));
        }
        warm_start();
        solve_joints(true);
        solve_contacts(true);
        for (const std::size_t k : awake_) {
            shift_[k].move += motion[k].v * kSub;
            shift_[k].turn += motion[k].w * kSub;
        }
        // Once more without the springs, which takes out the speed that closing the gaps put in.
        solve_joints(false);
        solve_contacts(false);
        for (PointRow& p : points_) p.total += p.row.impulse;
    }
    bounce();
}

// Starts from last time's answers, which are nearly right for anything at rest.
void World::warm_start() {
    for (const JointRow& r : rows_) {
        Motion &a = motion[r.a], &b = motion[r.b];
        const Mass &ma = mass_[r.a], &mb = mass_[r.b];
        const Vec3 twist = r.limp ? r.twist - r.axis * r.stop : r.twist;
        a.v -= r.push * ma.per_mass;
        a.w -= ma.per_inertia * (cross(r.from_a, r.push) + twist);
        b.v += r.push * mb.per_mass;
        b.w += mb.per_inertia * (cross(r.from_b, r.push) + twist);
    }
    for (const ContactRow& c : contacts_) {
        Motion &a = motion[c.a], &b = motion[c.b];
        for (std::size_t i = c.first; i < c.first + static_cast<std::size_t>(c.count); i++) push(points_[i].row, c.normal, points_[i].row.impulse, c, a, b);
        for (int i = 0; i < 2; i++) push(c.slide[i], c.side[i], c.slide[i].impulse, c, a, b);
        a.w -= c.twist_a * c.twist;
        b.w += c.twist_b * c.twist;
    }
}

void World::solve_joints(bool biased) {
    constexpr Softness kRigid;
    for (JointRow& r : rows_) {
        Motion &a = motion[r.a], &b = motion[r.b];
        const Mass &ma = mass_[r.a], &mb = mass_[r.b];
        const Shift &sa = shift_[r.a], &sb = shift_[r.b];
        const Vec3 turned_by = sb.turn - sa.turn;
        {
            const Softness& s = r.springy || biased ? r.spring : kRigid;
            const Vec3 off = r.tilt + turned_by;
            const Vec3 p = r.twist_mass * (b.w - a.w + off * s.bias) * -s.mass - r.twist * s.impulse;
            r.twist += p;
            a.w -= ma.per_inertia * p;
            b.w += mb.per_inertia * p;
        }
        if (r.limp) {
            const float room = r.room - dot(r.axis, turned_by), closing = dot(r.axis, b.w - a.w);
            const float bias = room > 0 ? room * kPerSub : biased ? room * r.hold.bias : 0;
            const float p = most(r.stop + r.stop_mass * (closing - bias), 0) - r.stop;
            r.stop += p;
            a.w += ma.per_inertia * (r.axis * p);
            b.w -= mb.per_inertia * (r.axis * p);
        }
        const Softness& s = biased ? r.hold : kRigid;
        const Vec3 gap = r.gap + (sb.move + cross(sb.turn, r.from_b)) - (sa.move + cross(sa.turn, r.from_a));
        const Vec3 rate = (b.v + cross(b.w, r.from_b)) - (a.v + cross(a.w, r.from_a));
        const Vec3 p = r.push_mass * (rate + gap * s.bias) * -s.mass - r.push * s.impulse;
        r.push += p;
        a.v -= p * ma.per_mass;
        a.w -= ma.per_inertia * cross(r.from_a, p);
        b.v += p * mb.per_mass;
        b.w += mb.per_inertia * cross(r.from_b, p);
    }
}

void World::solve_contacts(bool biased) {
    static const Softness kContact = softness(60, 5);
    for (ContactRow& c : contacts_) {
        Motion &a = motion[c.a], &b = motion[c.b];
        const Shift &sa = shift_[c.a], &sb = shift_[c.b];
        float pressed = 0;
        for (std::size_t i = c.first; i < c.first + static_cast<std::size_t>(c.count); i++) {
            PointRow& p = points_[i];
            const float gap = p.gap + dot(c.normal, sb.move - sa.move) + dot(sb.turn, p.row.arm_b) - dot(sa.turn, p.row.arm_a);
            float bias = 0, mass = 1, give = 0;
            if (gap > 0) bias = gap * kPerSub;
            else if (biased) bias = most(kContact.mass * gap * kContact.bias, -kPushOut), mass = kContact.mass, give = kContact.impulse;
            const float before = p.row.impulse;
            const float wanted = before - p.row.mass * (mass * speed(p.row, c.normal, a, b) + bias) - give * before;
            p.row.impulse = most(wanted, 0);
            push(p.row, c.normal, p.row.impulse - before, c, a, b);
            pressed += p.row.impulse;
        }
        const float grip = c.friction * pressed;
        {
            const float before = c.twist, limit = grip * c.lever;
            c.twist = least(most(before - c.twist_mass * dot(c.normal, b.w - a.w), -limit), limit);
            a.w -= c.twist_a * (c.twist - before);
            b.w += c.twist_b * (c.twist - before);
        }
        const float before[2] = {c.slide[0].impulse, c.slide[1].impulse};
        float wanted[2];
        for (int i = 0; i < 2; i++) wanted[i] = before[i] - c.slide[i].mass * speed(c.slide[i], c.side[i], a, b);
        const float size_sq = wanted[0] * wanted[0] + wanted[1] * wanted[1], scale = size_sq > grip * grip ? grip / std::sqrt(size_sq) : 1;
        for (int i = 0; i < 2; i++) {
            c.slide[i].impulse = wanted[i] * scale;
            push(c.slide[i], c.side[i], c.slide[i].impulse - before[i], c, a, b);
        }
    }
}

void World::bounce() {
    for (const ContactRow& c : contacts_) {
        if (c.bounce == 0) continue;
        for (std::size_t i = c.first; i < c.first + static_cast<std::size_t>(c.count); i++) {
            PointRow& p = points_[i];
            if (p.speed > -kBounceSpeed || p.total == 0) continue;
            Motion &a = motion[c.a], &b = motion[c.b];
            const float before = p.row.impulse;
            p.row.impulse = most(before - p.row.mass * (speed(p.row, c.normal, a, b) + c.bounce * p.speed), 0);
            push(p.row, c.normal, p.row.impulse - before, c, a, b);
            p.total += p.row.impulse - before;
        }
    }
}

// ---------------------------------------------------------------- what came of it

void World::finish() {
    for (const std::size_t i : awake_) {
        Body& b = bodies[i];
        b.load = b.strain = b.peak_force = b.peak_along = 0;
        for (int k = 0; k < 6; k++) b.face_load[k] = b.face_strain[k] = 0;
    }
    touches_.clear();
    for (const ContactRow& c : contacts_) {
        Body &a = bodies[c.a], &b = bodies[c.b];
        Touch t{.a = c.a, .b = c.b, .count = c.count, .axis = c.axis, .slide = {c.slide[0].impulse, c.slide[1].impulse}, .twist = c.twist};
        const float share = 1.0f / static_cast<float>(c.count);
        Vec3 mid_b{};
        float pressed = 0, fastest = 0;
        std::size_t hardest = c.first;
        for (int i = 0; i < c.count; i++) {
            const std::size_t k = c.first + static_cast<std::size_t>(i);
            const PointRow& p = points_[k];
            t.place[i] = c.place[i];
            t.push[i] = p.row.impulse;
            pressed += p.total;
            mid_b += c.place[i] * share;
            if (p.total > 0 && p.speed < fastest) fastest = p.speed, hardest = k;
        }
        touches_.push_back(t);
        if (fastest < -kBounceSpeed) meetings.push_back({b.at + b.axes * c.place[hardest - c.first], -fastest, c.a, c.b});
        // What presses on one side is held up by the other, so count half.
        const float force = pressed * (1.0f / kStep);
        const Vec3 mid_w = b.at + b.axes * mid_b;
        a.load += pressed * (0.5f / kStep);
        b.load += pressed * (0.5f / kStep);
        const auto deposit_contact = [force](Body& p, Vec3 out_world, Vec3 lp) {
            const Vec3 out = to_local(p.axes, out_world);
            if (out.x < 0) p.face_load[0] += force * (-out.x); else p.face_load[3] += force * out.x;
            if (out.y < 0) p.face_load[1] += force * (-out.y); else p.face_load[4] += force * out.y;
            if (out.z < 0) p.face_load[2] += force * (-out.z); else p.face_load[5] += force * out.z;
            const int long_axis = (p.half.x >= p.half.y && p.half.x >= p.half.z) ? 0
                                : (p.half.y >= p.half.z) ? 1 : 2;
            if (force > p.peak_force) {
                p.peak_force = force;
                const float coord = long_axis == 0 ? lp.x : long_axis == 1 ? lp.y : lp.z;
                const float half = long_axis == 0 ? p.half.x : long_axis == 1 ? p.half.y : p.half.z;
                p.peak_along = std::clamp(coord / most(half, 1e-4f), -0.6f, 0.6f);
            }
        };
        if (c.a > 0) deposit_contact(a, c.normal, to_local(a.axes, mid_w - a.at));
        deposit_contact(b, -c.normal, mid_b);
        for (const std::size_t i : {c.a, c.b}) {
            if (!bodies[i].ball) continue;
            Vec3& w = motion[i].w;
            const float spin = length(w), slower = kRolling * bodies[i].half.x * pressed * bodies[i].per_inertia.x;
            w = spin > slower ? w * ((spin - slower) / spin) : Vec3{};
        }
    }
    for (const std::size_t i : awake_) {
        Body& b = bodies[i];
        const Vec3 half = shift_[i].turn * 0.5f;
        const Quat more = Quat{half.x, half.y, half.z, 0} * b.turn;
        b.at += shift_[i].move;
        b.turn = unit(Quat{b.turn.x + more.x, b.turn.y + more.y, b.turn.z + more.z, b.turn.w + more.w});
        const Vec3 w = absolute(to_local(b.axes, shift_[i].turn));
        const Vec3 arc{w.y * b.half.z + w.z * b.half.y, w.z * b.half.x + w.x * b.half.z, w.x * b.half.y + w.y * b.half.x};
        const float moved = length(shift_[i].move) + length(arc);
        const Vec3 vw = absolute(to_local(b.axes, motion[i].w));
        const Vec3 varc{vw.y * b.half.z + vw.z * b.half.y, vw.z * b.half.x + vw.x * b.half.z, vw.x * b.half.y + vw.y * b.half.x};
        const float speed = length(motion[i].v) + length(varc);
        b.still = most(speed, 0.5f * moved * (1.0f / kStep)) > kStillSpeed ? 0 : b.still + kStep;
        refresh(i);
    }
    grid_fresh_ = false;
}

void World::check_joints() {
    std::vector<int> limp;
    bool lost = false;
    for (const JointRow& r : rows_) {
        Joint& j = joints_[r.joint];
        j.push = r.push;
        j.twist = r.twist;
        j.stop = r.stop;
        const Body& b = bodies[j.b];
        const Vec3 f = r.push * kPerSub;
        const Vec3 n = b.axes * j.normal_b;
        const float f_n = dot(f, n);
        const float compression = most(f_n, 0.0f);
        const float tension = most(-f_n, 0.0f);
        const float shear = length(f - n * f_n);
        const float force_limit = j.limp ? j.force * kLimpForce : j.force;
        const float pull = most(most(tension / force_limit, shear / (force_limit * 0.85f)), compression / (force_limit * 1.25f));
        const float bend = j.limp ? 0.0f : length(r.twist) * kPerSub / j.torque;
        float part = most(pull, bend);
        if (held_) {
            part = least(part, 1);
        } else if (part >= 1) {
            if (j.figure >= 0 && !j.limp) {
                limp.push_back(j.figure);
            } else {
                snapped_at = b.at + b.axes * j.at_b;
                snapped++;
                broken++;
                j.force = 0;  // Gone; see below.
                lost = true;
                continue;
            }
        }
        const auto deposit_strain = [part](Body& p, Vec3 at) {
            const float ux = std::clamp(at.x / most(p.half.x, 1e-4f), -1.0f, 1.0f);
            const float uy = std::clamp(at.y / most(p.half.y, 1e-4f), -1.0f, 1.0f);
            const float uz = std::clamp(at.z / most(p.half.z, 1e-4f), -1.0f, 1.0f);
            p.face_strain[0] = most(p.face_strain[0], part * most(-ux, 0.0f));
            p.face_strain[1] = most(p.face_strain[1], part * most(-uy, 0.0f));
            p.face_strain[2] = most(p.face_strain[2], part * most(-uz, 0.0f));
            p.face_strain[3] = most(p.face_strain[3], part * most(ux, 0.0f));
            p.face_strain[4] = most(p.face_strain[4], part * most(uy, 0.0f));
            p.face_strain[5] = most(p.face_strain[5], part * most(uz, 0.0f));
            p.strain = most(p.strain, part);
        };
        if (j.a > 0) deposit_strain(bodies[j.a], j.at_a);
        deposit_strain(bodies[j.b], j.at_b);
    }
    if (lost) {
        std::erase_if(joints_, [](const Joint& j) { return j.force == 0; });
        links_fresh_ = false;
    }
    if (!limp.empty()) for (Joint& j : joints_) if (j.figure >= 0 && std::ranges::contains(limp, j.figure)) j.limp = true;
}
