// Our own physics: boxes, balls and breakable joints on flat ground. The method is in ../../CONTRACT.md.
#pragma once
#include "matrix.hpp"
#include <cstddef>
#include <cstdint>
#include <span>
#include <vector>

constexpr float kStep = 1.0f / 60.0f;
constexpr int kSubsteps = 6;
constexpr float kSub = kStep / kSubsteps;
constexpr float kPerSub = 1.0f / kSub;
// Things this close already count as touching, so that contacts do not flicker.
constexpr float kMargin = 0.008f;

struct Body {
    Vec3 at{};
    Quat turn{};
    Vec3 half{};  // The radius three times over for a ball.
    bool ball = false, live = true, awake = true;
    float mass = 0, friction = 0, bounce = 0, strength = 0;
    float per_mass = 0;
    Vec3 per_inertia{};  // About the part's own axes.
    float still = 0;  // For how long, in seconds.
    std::size_t island = 0;  // Parts that sleep together share one.
    float load = 0, strain = 0;
    float face_load[6]{};
    float face_strain[6]{};
    float peak_force = 0, peak_along = 0;
    float bend_stress = 0, bend_along = 0;
    float fatigue = 0, joint_damage = 0;
    // Worked out from the pose whenever it changes.
    Axes axes{};
};

struct Aabb {
    Vec3 low{}, high{};
};

struct BeamLoad {
    float f1[8]{};
    float f2[8]{};
    float m1[8]{};
    float m2[8]{};
};

inline float comp(Vec3 v, int i) { return i == 0 ? v.x : i == 1 ? v.y : v.z; }

struct Motion {
    Vec3 v, w;
};
// How far a part has moved and turned since the step began.
struct Shift {
    Vec3 move, turn;
};
struct Mass {
    float per_mass = 0;
    Sym3 per_inertia;
};

// One place where two parts meet, from the middle of each. `gap` is below 0 where they overlap.
struct Point {
    Vec3 from_a, from_b;
    float gap;
};
struct Manifold {
    Vec3 normal;  // From a to b.
    int count = 0, axis = -1;
    Point points[4];
};

// What is remembered about a pair from one step to the next.
struct Touch {
    std::size_t a, b;  // a is the lower number.
    int count = 0, axis = -1;
    Vec3 place[4]{};
    float push[4]{};
    float slide[2]{};
    float twist = 0;
};

struct Joint {
    std::size_t a, b;
    Vec3 at_a, at_b;
    Vec3 normal_b{};
    Quat rest;  // b's turn as seen from a, when built.
    float force, torque, turn;
    float arm1 = 0.1f, arm2 = 0.1f;
    float damage = 0;
    float bend;  // How far a limp limb can bend, as twice the sine of half the angle.
    int figure;  // Joints of one figure go limp together. -1 for a weld.
    bool limp = false;
    Vec3 push{}, twist{};
    float stop = 0;
};

struct Meeting {
    Vec3 place;
    float speed;
    std::size_t a, b;
};

// A constraint that gives a little, as a damped spring would.
struct Softness {
    float bias = 0, mass = 1, impulse = 0;
};

// Prepared once a step. `turn_a` is what a push along the row does to a's turning, and `arm_a` its lever.
struct Row {
    Vec3 arm_a, arm_b, turn_a, turn_b;
    float mass, impulse;
};
struct PointRow {
    Row row;
    float gap, speed, total;
};
struct ContactRow {
    std::size_t a, b, first;
    int count;
    Vec3 normal, side[2];
    float per_a, per_b, friction, bounce;
    Row slide[2]{};
    Vec3 twist_a{}, twist_b{};
    float twist_mass = 0, twist = 0, lever = 0;
    int axis = -1;
    Vec3 place[4]{};  // Each point in b's own frame.
};
struct JointRow {
    std::size_t a, b, joint;
    Vec3 from_a, from_b, gap, tilt;
    Sym3 push_mass, twist_mass;
    Softness hold, spring;
    bool springy, limp;
    Vec3 push, twist;
    Vec3 push_total{}, twist_total{};
    // The end of a limp limb's travel.
    Vec3 axis{};
    float room = 0, stop_mass = 0, stop = 0;
};

bool collide(const Body& a, const Body& b, Vec3 approach, int hint, Manifold& out);
bool collide_ground(const Body& b, const Aabb& box, Vec3 velocity, Manifold& out);
// Where along a line, from 0 to 1, it first meets a part. 2 when it does not.
float meet(const Body& b, Vec3 from, Vec3 to);

class World {
public:
    void reset();
    void hold(bool on) { held_ = on; }
    int add(Body b, float density, Vec3 velocity = {});
    int add_chunk(std::size_t from, Vec3 offset, Vec3 half, float density, float strength, float spall);
    void transfer_joints(std::size_t parent, int child0, int child1, int axis, float split_coord);
    void remove(std::size_t i);
    void join(std::size_t a, std::size_t b, Vec3 at, float force, float torque, float turn, float bend, int figure);
    void blast(Vec3 at, float radius, float impulse);
    void step();
    bool ray(Vec3 from, Vec3 to, Vec3& out);
    int awake() const;

    // The ground is number 0, so part n of the contract is number n + 1 here.
    std::vector<Body> bodies;
    std::vector<Motion> motion;
    std::vector<Meeting> meetings;
    int broken = 0, snapped = 0;
    Vec3 snapped_at;
    bool held() const { return held_; }
    bool is_live(std::size_t i) const { return i < bodies.size() && bodies[i].live; }

private:
    void refresh(std::size_t i);
    void compute_arms(Joint& j) const;
    void add_beam_load(std::size_t idx, Vec3 f_world, Vec3 tau_world, Vec3 at_local);
    void build_grid();
    void link_partners();
    void find_contacts();
    void meet_neighbours(std::size_t rank);
    void link(const Touch& t);
    void wake(std::size_t i);
    void sleep();

    int find_touch(std::size_t a, std::size_t b) const;
    void touch(std::size_t a, std::size_t b, int old_idx, const Manifold& m);
    void solve();
    void prepare_joints();
    void warm_start();
    void solve_joints(bool biased);
    void solve_contacts(bool biased);
    void bounce();
    void finish();
    void check_joints();

    bool held_ = false;
    std::vector<Joint> joints_;
    std::vector<BeamLoad> beam_loads_;
    // What the awake remember from the last step, linked by their b, and what the sleeping do.
    std::vector<Touch> touches_, resting_;
    std::vector<int> first_touch_, next_touch_;

    // Which parts are in each cell of a grid: those from `cells_[c]` to `cells_[c + 1]` in `cell_parts_`.
    std::vector<std::uint32_t> cells_, cell_parts_;
    bool grid_fresh_ = false;
    // Which parts each is joined to, laid out the same way.
    std::vector<std::uint32_t> links_, link_parts_;
    bool links_fresh_ = false;

    std::vector<std::size_t> awake_, rank_;  // The awake parts, and where each is in that list.
    std::vector<std::size_t> seen_, parent_;
    std::vector<Aabb> aabb_;
    std::vector<Mass> mass_;
    std::vector<Shift> shift_;
    std::vector<ContactRow> contacts_;
    std::vector<PointRow> points_;
    std::vector<JointRow> rows_;
    std::vector<int> limp_;
};
