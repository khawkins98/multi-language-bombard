#include "phys.h"
#include "box3d/box3d.h"
#include <stdint.h>
#include <stdlib.h>

#define MAX_SLOTS 6000
#define MAX_WELDS 4000
static b3WorldId world;
static b3BodyId ground, body[MAX_SLOTS];
static uint8_t live[MAX_SLOTS], shot[MAX_SLOTS];
static b3JointId weld[MAX_WELDS];
static int slots, welds, broken, snapped;
static b3Pos snapped_at;

// Box3D needs more alignment than malloc promises, so keep the raw pointer in front of each block.
static void* alloc_aligned(size_t size, int32_t align) {
    uintptr_t raw = (uintptr_t)malloc(size + (size_t)align + sizeof(void*));
    if (!raw) return 0;
    uintptr_t p = (raw + sizeof(void*) + (uintptr_t)align - 1) & ~((uintptr_t)align - 1);
    ((void**)p)[-1] = (void*)raw;
    return (void*)p;
}
static void free_aligned(void* p, size_t size) { (void)size; if (p) free(((void**)p)[-1]); }

// A caller can pass any number, whatever the language, so it is checked here.
static int is_live(int slot) { return slot >= 0 && slot < slots && live[slot]; }

static int add(b3BodyId b, int is_shot) {
    body[slots] = b; live[slots] = 1; shot[slots] = (uint8_t)is_shot;
    b3Body_SetUserData(b, (void*)(intptr_t)(slots + 1));
    return slots++;
}

void phys_reset(void) {
    static int ready;
    if (ready) b3DestroyWorld(world); else b3SetAllocator(alloc_aligned, free_aligned);
    ready = 1; slots = welds = broken = snapped = 0;
    b3WorldDef wd = b3DefaultWorldDef(); world = b3CreateWorld(&wd);
    b3BodyDef bd = b3DefaultBodyDef(); bd.position = (b3Pos){0, -1, 0}; ground = b3CreateBody(world, &bd);
    b3BoxHull h = b3MakeBoxHull(150, 1, 150); b3ShapeDef sd = b3DefaultShapeDef();
    b3CreateHullShape(ground, &sd, &h.base);
}

static int add_box(b3BodyDef* bd, float hx, float hy, float hz, float density, float friction) {
    bd->type = b3_dynamicBody;
    b3BodyId b = b3CreateBody(world, bd);
    b3BoxHull h = b3MakeBoxHull(hx, hy, hz); b3ShapeDef sd = b3DefaultShapeDef();
    sd.density = density; sd.baseMaterial.friction = friction; sd.enableHitEvents = true;
    b3CreateHullShape(b, &sd, &h.base);
    return add(b, 0);
}

int phys_box(float x, float y, float z, float hx, float hy, float hz, float tilt, float density, float friction) {
    if (slots >= MAX_SLOTS) __builtin_trap();
    b3BodyDef bd = b3DefaultBodyDef(); bd.position = (b3Pos){x, y, z};
    bd.rotation = b3MakeQuatFromAxisAngle((b3Vec3){1, 0, 0}, tilt);
    return add_box(&bd, hx, hy, hz, density, friction);
}

int phys_chunk(int from, float ox, float oy, float half, float density) {
    if (slots >= MAX_SLOTS || !is_live(from)) return -1;
    b3BodyDef bd = b3DefaultBodyDef();
    bd.position = b3Body_GetWorldPoint(body[from], (b3Vec3){ox, oy, 0}); bd.rotation = b3Body_GetRotation(body[from]);
    bd.linearVelocity = b3Body_GetLinearVelocity(body[from]);
    return add_box(&bd, half, half, half, density, 0.6f);
}

int phys_ball(float x, float y, float z, float vx, float vy, float vz, float radius, float density, float bounce) {
    if (slots >= MAX_SLOTS) return -1;
    b3BodyDef bd = b3DefaultBodyDef(); bd.type = b3_dynamicBody; bd.isBullet = true;
    bd.position = (b3Pos){x, y, z}; bd.linearVelocity = (b3Vec3){vx, vy, vz};
    b3BodyId b = b3CreateBody(world, &bd);
    b3Sphere s = {{0, 0, 0}, radius}; b3ShapeDef sd = b3DefaultShapeDef();
    sd.density = density; sd.enableHitEvents = true;
    sd.baseMaterial.rollingResistance = 0.05f; sd.baseMaterial.restitution = bounce;
    b3CreateSphereShape(b, &sd, &s);
    return add(b, 1);
}

void phys_weld(int a, int b, float x, float y, float z, float force, float torque) {
    if (welds >= MAX_WELDS || !is_live(b) || (a != -1 && !is_live(a))) __builtin_trap();
    b3WeldJointDef d = b3DefaultWeldJointDef(); b3Pos p = {x, y, z};
    d.base.bodyIdA = a < 0 ? ground : body[a]; d.base.bodyIdB = b < 0 ? ground : body[b];
    d.base.localFrameA.p = b3Body_GetLocalPoint(d.base.bodyIdA, p);
    d.base.localFrameB.p = b3Body_GetLocalPoint(d.base.bodyIdB, p);
    d.base.localFrameA.q = b3Conjugate(b3Body_GetRotation(d.base.bodyIdA));
    d.base.localFrameB.q = b3Conjugate(b3Body_GetRotation(d.base.bodyIdB));
    d.base.forceThreshold = force; d.base.torqueThreshold = torque;
    weld[welds++] = b3CreateWeldJoint(world, &d);
}

void phys_blast(float x, float y, float z, float radius, float impulse) {
    b3ExplosionDef e = b3DefaultExplosionDef();
    e.position = (b3Pos){x, y, z}; e.radius = radius; e.falloff = radius * 0.5f; e.impulsePerArea = impulse;
    b3World_Explode(world, &e);
}

void phys_remove(int slot) { if (is_live(slot)) { b3DestroyBody(body[slot]); live[slot] = 0; } }

static void snap(b3JointId j) {
    snapped_at = b3Body_GetWorldPoint(b3Joint_GetBodyB(j), b3Joint_GetLocalFrameB(j).p);
    b3DestroyJoint(j, true); broken++; snapped++;
}

void phys_step(void) {
    b3World_Step(world, 1.0f / 60.0f, 4); snapped = 0;
    b3JointEvents e = b3World_GetJointEvents(world);
    for (int i = 0; i < e.count; i++) if (b3Joint_IsValid(e.jointEvents[i].jointId)) snap(e.jointEvents[i].jointId);
    // Box3D sends no event for a joint it solves in its overflow set, which happens when one post holds many boards
    // (b3SolveJoints_Overflow, commit 804557e). Such a joint would never break, so check the rest here.
    int kept = 0;
    for (int i = 0; i < welds; i++) {
        b3JointId j = weld[i];
        if (!b3Joint_IsValid(j)) continue;
        if (b3Length(b3Joint_GetConstraintForce(j)) >= b3Joint_GetForceThreshold(j)
            || b3Length(b3Joint_GetConstraintTorque(j)) >= b3Joint_GetTorqueThreshold(j)) snap(j);
        else weld[kept++] = j;
    }
    welds = kept;
    // Whatever rolls off the edge would fall for ever and never count as still.
    for (int i = 0; i < slots; i++) if (live[i] && b3Body_GetPosition(body[i]).y < -20) phys_remove(i);
}

static int slot_of(b3ShapeId s) {
    return b3Shape_IsValid(s) ? (int)(intptr_t)b3Body_GetUserData(b3Shape_GetBody(s)) - 1 : -1;
}

int phys_hits(float* out, size_t count) {
    b3ContactEvents c = b3World_GetContactEvents(world); int n = 0;
    for (int i = 0; i < c.hitCount && (size_t)n < count; i++) {
        b3ContactHitEvent* h = c.hitEvents + i; int a = slot_of(h->shapeIdA), b = slot_of(h->shapeIdB);
        int a_shot = a >= 0 && shot[a], b_shot = b >= 0 && shot[b];
        if (a_shot == b_shot) continue;
        float* o = out + n++ * 6;
        o[0] = h->point.x; o[1] = h->point.y; o[2] = h->point.z; o[3] = h->approachSpeed;
        o[4] = (float)(a_shot ? a : b); o[5] = (a_shot ? b : a) >= 0;
    }
    return n;
}

int phys_knocks(float* out, size_t count) {
    b3ContactEvents c = b3World_GetContactEvents(world); size_t n = 0;
    for (int i = 0; i < c.hitCount; i++) {
        b3ContactHitEvent* h = c.hitEvents + i; int a = slot_of(h->shapeIdA), b = slot_of(h->shapeIdB);
        if (a < 0) { a = b; b = -1; }
        if (a < 0 || !live[a]) continue;
        float m = b3Body_GetMass(body[a]);
        if (b >= 0 && live[b]) { float o = b3Body_GetMass(body[b]); m = m * o / (m + o); }
        float energy = 0.5f * m * h->approachSpeed * h->approachSpeed;
        // Slide the softer ones down one place. The softest drops out when the list is full.
        size_t k = n;
        while (k > 0 && out[(k - 1) * 6 + 3] < energy) k--;
        if (k >= count) continue;
        if (n < count) n++;
        for (size_t j = n * 6 - 1; j >= (k + 1) * 6; j--) out[j] = out[j - 6];
        float* o = out + k * 6;
        o[0] = h->point.x; o[1] = h->point.y; o[2] = h->point.z; o[3] = energy; o[4] = (float)a; o[5] = (float)b;
    }
    return (int)n;
}

int phys_snapped(float* out, size_t len) {
    if (len >= 3) { out[0] = snapped_at.x; out[1] = snapped_at.y; out[2] = snapped_at.z; }
    return snapped;
}

void phys_poses(float* out, size_t count) {
    for (int i = 0; i < slots && (size_t)i < count; i++) {
        if (!live[i]) continue;
        b3Pos p = b3Body_GetPosition(body[i]); b3Quat q = b3Body_GetRotation(body[i]); float* o = out + i * 7;
        o[0] = p.x; o[1] = p.y; o[2] = p.z; o[3] = q.v.x; o[4] = q.v.y; o[5] = q.v.z; o[6] = q.s;
    }
}

int phys_ray(float ax, float ay, float az, float bx, float by, float bz, float* out, size_t len) {
    if (len < 3) return 0;
    b3RayResult r = b3World_CastRayClosest(world, (b3Pos){ax, ay, az}, (b3Vec3){bx - ax, by - ay, bz - az}, b3DefaultQueryFilter());
    if (!r.hit) return 0;
    out[0] = r.point.x; out[1] = r.point.y; out[2] = r.point.z;
    return 1;
}

int phys_awake(void) { return b3World_GetAwakeBodyCount(world); }
int phys_broken(void) { return broken; }

// Box3D's trigonometry calls this. It is here, not left to each language's C library, so all three get the same bits.
float remainderf(float x, float y) {
    const float r = x - y * __builtin_rintf(x / y);
    return r == 0 ? __builtin_copysignf(r, x) : r;
}

float phys_sin(float radians) { return b3ComputeCosSin(radians).sine; }
float phys_cos(float radians) { return b3ComputeCosSin(radians).cosine; }
float phys_atan2(float y, float x) { return b3Atan2(y, x); }
