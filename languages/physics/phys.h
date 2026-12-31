// The physics every implementation shares: a thin C layer over Box3D.
// Slots are handed out in order from 0, so slot i is always part i in the game.
#pragma once
#include <stddef.h>
#ifdef __cplusplus
extern "C" {
#endif

void phys_reset(void);
// Returns the new slot. Stops the game if the world is full, because then the level itself is too big.
int phys_box(float x, float y, float z, float hx, float hy, float hz, float tilt, float density, float friction);
// These two return the new slot, or -1 when the world is full.
int phys_chunk(int from, float ox, float oy, float half, float density);
int phys_ball(float x, float y, float z, float vx, float vy, float vz, float radius, float density, float bounce);
void phys_remove(int slot);
// Slot -1 is the ground. The joint breaks when its load passes either limit.
void phys_weld(int a, int b, float x, float y, float z, float force, float torque);
void phys_blast(float x, float y, float z, float radius, float impulse);
// One 1/60 second step. Breaks overloaded joints, and drops anything 20 m below the ground.
void phys_step(void);

// Up to count hits by a shot, six floats each: x, y, z, speed, slot of the shot, 1 for a part or 0 for the ground.
int phys_hits(float* out, size_t count);
// Up to count of the hardest knocks in the last step, hardest first, six floats each: x, y, z, energy in joules,
// then the two slots, with -1 for the ground in the second.
int phys_knocks(float* out, size_t count);
// How many joints broke in the last step. Writes where the last of them was.
int phys_snapped(float* out, size_t len);
// Up to count slots, seven floats each: x, y, z, then the rotation x, y, z, w. Removed slots are left alone.
void phys_poses(float* out, size_t count);
// Writes the first point hit between a and b. Returns 0 when the way is clear.
int phys_ray(float ax, float ay, float az, float bx, float by, float bz, float* out, size_t len);
int phys_awake(void);
int phys_broken(void);

// Shared trigonometry, so that every language gets exactly the same numbers.
float phys_sin(float radians);
float phys_cos(float radians);
float phys_atan2(float y, float x);

#ifdef __cplusplus
}
#endif
