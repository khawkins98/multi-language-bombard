// The shared physics layer, and the records it fills in.
#pragma once
#include "math.hpp"
#include "phys.h"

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
