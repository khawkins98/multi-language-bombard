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

int long_axis_of(const Body& b) {
    return (b.half.x >= b.half.y && b.half.x >= b.half.z) ? 0 : (b.half.y >= b.half.z) ? 1 : 2;
}

bool is_beam(const Body& b) {
    if (!b.live || b.ball || b.strength <= 0.0f) return false;
    const int la = long_axis_of(b);
    const float H = comp(b.half, la);
    const float h1 = comp(b.half, (la + 1) % 3);
    const float h2 = comp(b.half, (la + 2) % 3);
    return H >= 0.35f && H >= 2.2f * most(h1, h2);
}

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

int World::find_touch(std::size_t a, std::size_t b) const {
    for (int t = first_touch_[b]; t >= 0;) {
        const std::size_t ti = static_cast<std::size_t>(t);
        if (touches_[ti].a == a) return t;
        t = next_touch_[ti];
    }
    return -1;
}

void World::touch(std::size_t a, std::size_t b, int old_idx, const Manifold& m) {
    const Touch* old = old_idx >= 0 ? &touches_[static_cast<std::size_t>(old_idx)] : nullptr;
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
    static const Softness kStrong = softness(75, 4), kWeak = softness(35, 4), kLimp = softness(1, 2);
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
        const float base_hz = j.force < 10000.0f ? 35.0f : 75.0f;
        const float stiff_scale = 1.0f - 0.25f * j.damage;
        const Softness hold = j.damage > 0.0f ? softness(base_hz * stiff_scale, 4.0f) : (j.force < 10000.0f ? kWeak : kStrong);
        const Softness spring = j.limp ? kLimp : (j.turn > 0.0f ? softness(j.turn, 2.0f) : hold);
        JointRow r{.a = j.a, .b = j.b, .joint = i, .from_a = from_a, .from_b = from_b, .gap = (b.at + from_b) - (a.at + from_a), .tilt = tilt,
                   .push_mass = inverse(Sym3{per_mass, per_mass, per_mass} + at_arm(ma.per_inertia, from_a) + at_arm(mb.per_inertia, from_b)),
                   .twist_mass = inverse(per_turn), .hold = hold, .spring = spring,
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
        for (JointRow& r : rows_) {
            r.push_total += r.push;
            r.twist_total += r.twist;
        }
    }
    bounce();
}

// Starts from last time's answers, which are nearly right for anything at rest.
void World::warm_start() {
    for (const JointRow& r : rows_) {
        Motion a = motion[r.a], b = motion[r.b];
        const Mass ma = mass_[r.a], mb = mass_[r.b];
        const Vec3 twist = r.limp ? r.twist - r.axis * r.stop : r.twist;
        a.v -= r.push * ma.per_mass;
        a.w -= ma.per_inertia * (cross(r.from_a, r.push) + twist);
        b.v += r.push * mb.per_mass;
        b.w += mb.per_inertia * (cross(r.from_b, r.push) + twist);
        motion[r.a] = a;
        motion[r.b] = b;
    }
    const std::span<const PointRow> all_points(points_);
    for (const ContactRow& c : contacts_) {
        Motion a = motion[c.a], b = motion[c.b];
        for (const PointRow& p : all_points.subspan(c.first, static_cast<std::size_t>(c.count))) push(p.row, c.normal, p.row.impulse, c, a, b);
        for (int i = 0; i < 2; i++) push(c.slide[i], c.side[i], c.slide[i].impulse, c, a, b);
        a.w -= c.twist_a * c.twist;
        b.w += c.twist_b * c.twist;
        motion[c.a] = a;
        motion[c.b] = b;
    }
}

void World::solve_joints(bool biased) {
    constexpr Softness kRigid;
    for (JointRow& r : rows_) {
        Motion a = motion[r.a], b = motion[r.b];
        const Mass ma = mass_[r.a], mb = mass_[r.b];
        const Shift sa = shift_[r.a], sb = shift_[r.b];
        const Vec3 turned_by = sb.turn - sa.turn;
        Vec3 r_twist = r.twist, r_push = r.push;
        {
            const Softness& s = r.springy || biased ? r.spring : kRigid;
            const Vec3 off = r.tilt + turned_by;
            const Vec3 p = r.twist_mass * (b.w - a.w + off * s.bias) * -s.mass - r_twist * s.impulse;
            r_twist += p;
            a.w -= ma.per_inertia * p;
            b.w += mb.per_inertia * p;
        }
        if (r.limp) {
            float r_stop = r.stop;
            const float room = r.room - dot(r.axis, turned_by), closing = dot(r.axis, b.w - a.w);
            const float bias = room > 0 ? room * kPerSub : biased ? r.hold.mass * room * r.hold.bias : 0.0f;
            const float mass = (room > 0 || !biased) ? 1.0f : r.hold.mass;
            const float give = (room > 0 || !biased) ? 0.0f : r.hold.impulse;
            const float p = most(r_stop + r.stop_mass * (mass * closing - bias) - give * r_stop, 0.0f) - r_stop;
            r_stop += p;
            r.stop = r_stop;
            a.w += ma.per_inertia * (r.axis * p);
            b.w -= mb.per_inertia * (r.axis * p);
        }
        const Softness& s = biased ? r.hold : kRigid;
        const Vec3 gap = r.gap + (sb.move + cross(sb.turn, r.from_b)) - (sa.move + cross(sa.turn, r.from_a));
        const Vec3 rate = (b.v + cross(b.w, r.from_b)) - (a.v + cross(a.w, r.from_a));
        const Vec3 p = r.push_mass * (rate + gap * s.bias) * -s.mass - r_push * s.impulse;
        r_push += p;
        a.v -= p * ma.per_mass;
        a.w -= ma.per_inertia * cross(r.from_a, p);
        b.v += p * mb.per_mass;
        b.w += mb.per_inertia * cross(r.from_b, p);
        r.twist = r_twist;
        r.push = r_push;
        motion[r.a] = a;
        motion[r.b] = b;
    }
}

void World::solve_contacts(bool biased) {
    static const Softness kContact = softness(60, 5);
    const std::span<PointRow> all_points(points_);
    for (ContactRow& c : contacts_) {
        Motion a = motion[c.a], b = motion[c.b];
        const Shift sa = shift_[c.a], sb = shift_[c.b];
        const Vec3 normal = c.normal;
        const float ndmove = dot(normal, sb.move - sa.move);
        float pressed = 0;
        for (PointRow& p : all_points.subspan(c.first, static_cast<std::size_t>(c.count))) {
            const float gap = p.gap + ndmove + dot(sb.turn, p.row.arm_b) - dot(sa.turn, p.row.arm_a);
            float bias = 0, mass = 1, give = 0;
            if (gap > 0) bias = gap * kPerSub;
            else if (biased) bias = most(kContact.mass * least(gap + 0.001f, 0.0f) * kContact.bias, -kPushOut), mass = kContact.mass, give = kContact.impulse;
            const float before = p.row.impulse;
            const float wanted = before - p.row.mass * (mass * speed(p.row, normal, a, b) + bias) - give * before;
            p.row.impulse = most(wanted, 0);
            push(p.row, normal, p.row.impulse - before, c, a, b);
            pressed += p.row.impulse;
        }
        const float grip = c.friction * pressed;
        {
            const float before = c.twist, limit = grip * c.lever;
            c.twist = least(most(before - c.twist_mass * dot(normal, b.w - a.w), -limit), limit);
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
        motion[c.a] = a;
        motion[c.b] = b;
    }
}

void World::bounce() {
    const std::span<PointRow> all_points(points_);
    for (const ContactRow& c : contacts_) {
        if (c.bounce == 0) continue;
        for (PointRow& p : all_points.subspan(c.first, static_cast<std::size_t>(c.count))) {
            if (p.speed > -kBounceSpeed || p.total == 0) continue;
            Motion a = motion[c.a], b = motion[c.b];
            const float before = p.row.impulse;
            p.row.impulse = most(before - p.row.mass * (speed(p.row, c.normal, a, b) + c.bounce * p.speed), 0);
            push(p.row, c.normal, p.row.impulse - before, c, a, b);
            p.total += p.row.impulse - before;
            motion[c.a] = a;
            motion[c.b] = b;
        }
    }
}

// ---------------------------------------------------------------- what came of it

void World::add_beam_load(std::size_t idx, Vec3 f_world, Vec3 tau_world, Vec3 at_local) {
    const Body& p = bodies[idx];
    if (!is_beam(p)) return;
    const int la = long_axis_of(p);
    const int t1 = (la + 1) % 3;
    const int t2 = (la + 2) % 3;
    const Vec3 fl = to_local(p.axes, f_world);
    const Vec3 tl = to_local(p.axes, tau_world);
    const float H = most(comp(p.half, la), 1e-4f);
    const float x = comp(at_local, la);
    const float u = std::clamp(x / H, -1.0f, 1.0f);
    const float f1 = comp(fl, t1);
    const float f2 = comp(fl, t2);
    const float m1 = x * f1 + comp(tl, t2);
    const float m2 = x * f2 - comp(tl, t1);
    const int bin = (u >= 0.6f) ? 7 : (u >= 0.4f) ? 6 : (u >= 0.2f) ? 5 : (u >= 0.0f) ? 4
                  : (u >= -0.2f) ? 3 : (u >= -0.4f) ? 2 : (u >= -0.6f) ? 1 : 0;
    BeamLoad& bl = beam_loads_[idx];
    bl.f1[bin] += f1;
    bl.f2[bin] += f2;
    bl.m1[bin] += m1;
    bl.m2[bin] += m2;
}

void World::finish() {
    for (const std::size_t i : awake_) {
        Body& b = bodies[i];
        b.load = b.strain = b.peak_force = b.peak_along = 0;
        b.bend_stress = b.bend_along = b.joint_damage = 0;
        for (int k = 0; k < 6; k++) b.face_load[k] = b.face_strain[k] = 0;
        if (is_beam(b)) beam_loads_[i] = {};
    }
    touches_.clear();
    const std::span<const PointRow> all_points(points_);
    for (const ContactRow& c : contacts_) {
        Body &a = bodies[c.a], &b = bodies[c.b];
        Touch t{.a = c.a, .b = c.b, .count = c.count, .axis = c.axis, .slide = {c.slide[0].impulse, c.slide[1].impulse}, .twist = c.twist};
        const float share = 1.0f / static_cast<float>(c.count);
        Vec3 mid_b{};
        float pressed = 0, fastest = 0;
        int hardest = 0;
        const auto pts = all_points.subspan(c.first, static_cast<std::size_t>(c.count));
        for (int i = 0; i < c.count; i++) {
            const PointRow& p = pts[static_cast<std::size_t>(i)];
            t.place[i] = c.place[i];
            t.push[i] = p.row.impulse;
            pressed += p.total;
            mid_b += c.place[i] * share;
            if (p.total > 0 && p.speed < fastest) fastest = p.speed, hardest = i;
        }
        touches_.push_back(t);
        if (fastest < -kBounceSpeed) meetings.push_back({b.at + b.axes * c.place[hardest], -fastest, c.a, c.b});
        // What presses on one side is held up by the other, so count half.
        const float force = pressed * (1.0f / kStep);
        const Vec3 mid_w = b.at + b.axes * mid_b;
        const Vec3 f_world = c.normal * force;
        a.load += pressed * (0.5f / kStep);
        b.load += pressed * (0.5f / kStep);
        const auto deposit_contact = [force](Body& p, Vec3 out_world, Vec3 lp) {
            const Vec3 out = to_local(p.axes, out_world);
            if (out.x < 0) p.face_load[0] += force * (-out.x); else p.face_load[3] += force * out.x;
            if (out.y < 0) p.face_load[1] += force * (-out.y); else p.face_load[4] += force * out.y;
            if (out.z < 0) p.face_load[2] += force * (-out.z); else p.face_load[5] += force * out.z;
            const int long_axis = long_axis_of(p);
            if (force > p.peak_force) {
                p.peak_force = force;
                p.peak_along = std::clamp(comp(lp, long_axis) / most(comp(p.half, long_axis), 1e-4f), -0.6f, 0.6f);
            }
        };
        if (c.a > 0) {
            const Vec3 lp_a = to_local(a.axes, mid_w - a.at);
            deposit_contact(a, c.normal, lp_a);
            add_beam_load(c.a, -f_world, {}, lp_a);
        }
        deposit_contact(b, -c.normal, mid_b);
        add_beam_load(c.b, f_world, {}, mid_b);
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
    limp_.clear();
    bool lost = false;
    for (const JointRow& r : rows_) {
        Joint& j = joints_[r.joint];
        j.push = r.push;
        j.twist = r.twist;
        j.stop = r.stop;
        const Vec3 f_avg = r.push_total * (1.0f / kStep);
        const Vec3 tau_avg = r.twist_total * (1.0f / kStep);
        if (j.a > 0) add_beam_load(j.a, -f_avg, -tau_avg, j.at_a);
        add_beam_load(j.b, f_avg, tau_avg, j.at_b);
        const Body& b = bodies[j.b];
        const Vec3 f = r.push * kPerSub;
        const Vec3 tau = r.twist * kPerSub;
        const Vec3 n = b.axes * j.normal_b;
        const float f_n = dot(f, n);
        const float compression = most(f_n, 0.0f);
        const float tension = most(-f_n, 0.0f);
        const float shear = length(f - n * f_n);
        const float torque_mag = length(tau);
        const float force_limit = j.limp ? j.force * kLimpForce : j.force;
        const float health = j.limp ? 1.0f : most(1.0f - j.damage, 0.05f);
        const float f_cap = force_limit * health;
        const int bn = (std::fabs(j.normal_b.x) > 0.5f) ? 0 : (std::fabs(j.normal_b.y) > 0.5f) ? 1 : 2;
        const Vec3 tau_b = to_local(b.axes, tau);
        const float p1 = comp(tau_b, (bn + 1) % 3) / j.arm2;
        const float p2 = comp(tau_b, (bn + 2) % 3) / j.arm1;
        const float pry_force = std::sqrt(p1 * p1 + p2 * p2);
        const float pry_tension = j.limp ? 0.0f : most(pry_force - compression, 0.0f);
        const float tension_r = (tension + pry_tension) / f_cap;
        const float shear_cap = f_cap * 0.70f + 0.65f * compression;
        const float shear_r = shear / shear_cap;
        const float comp_r = compression / (f_cap * 2.5f);
        const float bend_r = j.limp ? 0.0f : torque_mag / (j.torque * health + compression * least(j.arm1, j.arm2));
        float part = most(most(tension_r, shear_r), most(comp_r, bend_r));
        if (held_) {
            part = least(part, 1.0f);
        } else {
            bool broke = part >= 1.0f;
            if (!broke && j.figure < 0 && part > 0.70f) {
                j.damage = least(j.damage + (part - 0.70f) * 0.8f, 1.0f);
                if (j.damage >= 1.0f) broke = true;
            }
            if (broke) {
                if (j.figure >= 0 && !j.limp) {
                    limp_.push_back(j.figure);
                } else {
                    snapped_at = b.at + b.axes * j.at_b;
                    snapped++;
                    broken++;
                    j.force = 0;  // Gone; see below.
                    lost = true;
                    continue;
                }
            }
        }
        const float dmg = j.damage;
        const auto deposit_strain = [part, dmg](Body& p, Vec3 at) {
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
            p.joint_damage = most(p.joint_damage, dmg);
        };
        if (j.a > 0) deposit_strain(bodies[j.a], j.at_a);
        deposit_strain(bodies[j.b], j.at_b);
    }
    constexpr float kStations[7] = {-0.6f, -0.4f, -0.2f, 0.0f, 0.2f, 0.4f, 0.6f};
    for (const std::size_t i : awake_) {
        Body& b = bodies[i];
        if (!b.live || b.ball || b.strength <= 0.0f) continue;
        if (is_beam(b)) {
            const int la = long_axis_of(b);
            const int t1 = (la + 1) % 3;
            const int t2 = (la + 2) % 3;
            const float H = comp(b.half, la);
            const BeamLoad& bl = beam_loads_[i];
            float f1_tot = 0, f2_tot = 0, t1_tot = 0, t2_tot = 0;
            for (int k = 0; k < 8; k++) {
                f1_tot += bl.f1[k];
                f2_tot += bl.f2[k];
                t1_tot += bl.m1[k];
                t2_tot += bl.m2[k];
            }
            const float h1 = most(comp(b.half, t1), 0.08f);
            const float h2 = most(comp(b.half, t2), 0.08f);
            const float inv_m1 = 1.0f / (0.65f * b.strength * h1);
            const float inv_m2 = 1.0f / (0.65f * b.strength * h2);
            const float v_cap = 0.75f * b.strength;
            const float inv_v2 = 1.0f / (v_cap * v_cap);
            float f1_pre = 0, f2_pre = 0, m1_pre = 0, m2_pre = 0;
            float best_r2 = 0, best_s = 0;
            for (int k = 0; k < 7; k++) {
                f1_pre += bl.f1[k];
                f2_pre += bl.f2[k];
                m1_pre += bl.m1[k];
                m2_pre += bl.m2[k];
                const float s = kStations[k];
                const float op = 1.0f + s;
                const float op2 = op * op;
                const float half_op = 0.5f * op;
                const float q_f = 0.25f * H * op2;
                const float q_t = 0.25f * op2 * (2.0f - s);
                const float v1 = f1_pre - half_op * f1_tot;
                const float v2 = f2_pre - half_op * f2_tot;
                const float M1 = (m1_pre - s * H * f1_pre) + q_f * f1_tot - q_t * t1_tot;
                const float M2 = (m2_pre - s * H * f2_pre) + q_f * f2_tot - q_t * t2_tot;
                const float bm1 = M1 * inv_m1;
                const float bm2 = M2 * inv_m2;
                const float r2 = most(bm1 * bm1 + bm2 * bm2, (v1 * v1 + v2 * v2) * inv_v2);
                if (r2 > best_r2) {
                    best_r2 = r2;
                    best_s = s;
                }
            }
            b.bend_stress = std::sqrt(best_r2);
            b.bend_along = best_s;
        }
        if (!held_) {
            const float health = most(1.0f - b.fatigue, 0.05f);
            const float eff_crush = (b.load / b.strength) / health;
            const float eff_flex = b.bend_stress / health;
            const float peak = most(eff_crush, eff_flex);
            if (peak > 0.70f && peak < 1.0f) {
                b.fatigue = least(b.fatigue + (peak - 0.70f) * 0.6f, 1.0f);
            }
        }
    }
    if (lost) {
        std::erase_if(joints_, [](const Joint& j) { return j.force == 0; });
        links_fresh_ = false;
    }
    if (!limp_.empty()) for (Joint& j : joints_) if (j.figure >= 0 && std::ranges::contains(limp_, j.figure)) j.limp = true;
}
