// What the physics module offers, and the records it fills in. See ../../CONTRACT.md.
#pragma once
#include "../math.hpp"
#include <cstddef>

struct Pose {
    Vec3 at;
    Quat turn;
};
static_assert(sizeof(Pose) == 7 * sizeof(float));

// A hit by a shot.
struct Hit {
    Vec3 at;
    float speed;
    float slot;
    float solid;  // 1 for a part, 0 for the ground.
};
static_assert(sizeof(Hit) == 6 * sizeof(float));

// Two things meeting. b is -1 when the other one is the ground.
struct Knock {
    Vec3 at;
    float energy, a, b;
};
static_assert(sizeof(Knock) == 6 * sizeof(float));

// A crushed part, where along its longest local axis to split it, and mode (0 flexural/shear, 1 compressive).
struct Crushed {
    float slot, along, mode;
};
static_assert(sizeof(Crushed) == 3 * sizeof(float));

// Local surface stress on -X,-Y,-Z and +X,+Y,+Z faces, mid-span flexural stress, and damage.
struct Stress {
    Vec3 neg, pos;
    float mid, damage;
};
static_assert(sizeof(Stress) == 8 * sizeof(float));

extern "C" {
void phys_reset();
void phys_hold(int on);
int phys_box(float x, float y, float z, float qx, float qy, float qz, float qw, float hx, float hy, float hz, float density, float friction, float strength);
int phys_chunk(int from, float ox, float oy, float oz, float hx, float hy, float hz, float density, float strength, float spall);
void phys_transfer_joints(int parent, int child0, int child1, int axis, float split_coord);
int phys_ball(float x, float y, float z, float vx, float vy, float vz, float radius, float density, float bounce);
void phys_remove(int slot);
void phys_weld(int a, int b, float x, float y, float z, float force, float torque, float turn);
void phys_limb(int a, int b, float x, float y, float z, float force, float torque, float bend, int figure);
void phys_blast(float x, float y, float z, float radius, float impulse);
int phys_hits(Hit* out, std::size_t count);
int phys_knocks(Knock* out, std::size_t count);
int phys_snapped(Vec3* out);
int phys_crushed(Crushed* out, std::size_t count);
void phys_poses(Pose* out, std::size_t count);
void phys_stress(Stress* out, std::size_t count);
int phys_ray(float ax, float ay, float az, float bx, float by, float bz, Vec3* out);
int phys_awake();
int phys_broken();
}
