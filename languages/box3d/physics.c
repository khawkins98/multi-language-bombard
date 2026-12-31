// The physics module built on Box3D. The contract is in ../CONTRACT.md.
#include "box3d/box3d.h"
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#define EXPORT(name) __attribute__((export_name(#name)))
#define MAX_SLOTS 12000
#define MAX_JOINTS 24000
#define MAX_REPORTS 256
#define MAX_TOUCHING 64
#define BLAST_SPEED 18.0f

// The page copies these floats to whoever asked.
void phys_out(const float* data, size_t count);

typedef struct {
    b3JointId id;
    int a, b; // Slots, or -1 for the ground.
    b3Vec3 at_a, at_b;
    float force, torque, bend;
    int figure; // Joints of one figure go limp together. -1 for a weld.
    int limp;
} Joint;

static b3WorldId world;
static b3BodyId ground, body[MAX_SLOTS];
static uint8_t live[MAX_SLOTS], shot[MAX_SLOTS];
static b3Vec3 size[MAX_SLOTS];
static float strength[MAX_SLOTS], load[MAX_SLOTS], strain[MAX_SLOTS];
static Joint joint[MAX_JOINTS];
static uint8_t limp_figure[MAX_SLOTS];
static int slots, joints, broken, snapped, held;
static b3Pos snapped_at;
static float out[MAX_SLOTS * 7], pose[MAX_SLOTS * 7];

static int is_live(int slot) { return slot >= 0 && slot < slots && live[slot]; }

EXPORT(phys_new) uint64_t phys_new(void) { return 1; }

EXPORT(phys_reset) void phys_reset(uint64_t h) {
    (void)h;
    static int ready;
    if (ready) b3DestroyWorld(world);
    ready = 1; slots = joints = broken = snapped = held = 0;
    b3WorldDef wd = b3DefaultWorldDef(); world = b3CreateWorld(&wd);
    b3BodyDef bd = b3DefaultBodyDef(); bd.position = (b3Pos){0, -1, 0}; ground = b3CreateBody(world, &bd);
    b3BoxHull hull = b3MakeBoxHull(150, 1, 150); b3ShapeDef sd = b3DefaultShapeDef();
    b3CreateHullShape(ground, &sd, &hull.base);
}

static int add(b3BodyId b, int is_shot, b3Vec3 half, float limit) {
    body[slots] = b; size[slots] = half; live[slots] = 1; shot[slots] = (uint8_t)is_shot;
    strength[slots] = limit; load[slots] = strain[slots] = 0;
    b3Body_SetUserData(b, (void*)(intptr_t)(slots + 1));
    return slots++;
}

static int add_box(b3BodyDef* bd, float hx, float hy, float hz, float density, float friction, float limit) {
    bd->type = b3_dynamicBody;
    b3BodyId b = b3CreateBody(world, bd);
    b3BoxHull hull = b3MakeBoxHull(hx, hy, hz); b3ShapeDef sd = b3DefaultShapeDef();
    sd.density = density; sd.baseMaterial.friction = friction; sd.enableHitEvents = true;
    b3CreateHullShape(b, &sd, &hull.base);
    // A long part turns about its length so easily that whatever is fixed to its side shakes it apart.
    b3MassData m = b3Body_GetMassData(b); float* turn[3] = {&m.inertia.cx.x, &m.inertia.cy.y, &m.inertia.cz.z};
    float least = 0.5f * fmaxf(*turn[0], fmaxf(*turn[1], *turn[2]));
    for (int i = 0; i < 3; i++) *turn[i] = fmaxf(*turn[i], least);
    b3Body_SetMassData(b, m);
    return add(b, 0, (b3Vec3){hx, hy, hz}, limit);
}

EXPORT(phys_box)
int phys_box(uint64_t h, float x, float y, float z, float qx, float qy, float qz, float qw, float hx, float hy, float hz, float density, float friction, float limit) {
    (void)h;
    if (slots >= MAX_SLOTS) __builtin_trap();
    b3BodyDef bd = b3DefaultBodyDef(); bd.position = (b3Pos){x, y, z}; bd.rotation = (b3Quat){{qx, qy, qz}, qw};
    return add_box(&bd, hx, hy, hz, density, friction, limit);
}

EXPORT(phys_chunk) int phys_chunk(uint64_t h, int from, float ox, float oy, float oz, float hx, float hy, float hz, float density) {
    (void)h;
    if (slots >= MAX_SLOTS || !is_live(from)) return -1;
    b3BodyDef bd = b3DefaultBodyDef();
    bd.position = b3Body_GetWorldPoint(body[from], (b3Vec3){ox, oy, oz}); bd.rotation = b3Body_GetRotation(body[from]);
    bd.linearVelocity = b3Body_GetLinearVelocity(body[from]);
    return add_box(&bd, hx, hy, hz, density, 0.6f, 0);
}

EXPORT(phys_ball) int phys_ball(uint64_t h, float x, float y, float z, float vx, float vy, float vz, float radius, float density, float bounce) {
    (void)h;
    if (slots >= MAX_SLOTS) return -1;
    b3BodyDef bd = b3DefaultBodyDef(); bd.type = b3_dynamicBody; bd.isBullet = true;
    bd.position = (b3Pos){x, y, z}; bd.linearVelocity = (b3Vec3){vx, vy, vz};
    b3BodyId b = b3CreateBody(world, &bd);
    b3Sphere s = {{0, 0, 0}, radius}; b3ShapeDef sd = b3DefaultShapeDef();
    sd.density = density; sd.enableHitEvents = true;
    sd.baseMaterial.rollingResistance = 0.05f; sd.baseMaterial.restitution = bounce;
    b3CreateSphereShape(b, &sd, &s);
    return add(b, 1, (b3Vec3){radius, radius, radius}, 0);
}

EXPORT(phys_remove) void phys_remove(uint64_t h, int slot) {
    (void)h;
    if (is_live(slot)) { b3DestroyBody(body[slot]); live[slot] = 0; }
}

static b3BodyId body_of(int slot) { return slot < 0 ? ground : body[slot]; }

static void add_joint(int a, int b, b3Pos p, float force, float torque, float turn, float bend, int figure) {
    if (joints >= MAX_JOINTS || !is_live(b) || (a != -1 && !is_live(a))) __builtin_trap();
    b3WeldJointDef d = b3DefaultWeldJointDef();
    d.base.bodyIdA = body_of(a); d.base.bodyIdB = body_of(b);
    d.base.localFrameA.p = b3Body_GetLocalPoint(d.base.bodyIdA, p);
    d.base.localFrameB.p = b3Body_GetLocalPoint(d.base.bodyIdB, p);
    d.base.localFrameA.q = b3Conjugate(b3Body_GetRotation(d.base.bodyIdA));
    d.base.localFrameB.q = b3Conjugate(b3Body_GetRotation(d.base.bodyIdB));
    // Box3D's own 60 Hz is as stiff as four substeps allow, and a big building slowly shakes itself apart. Weak joints
    // hold long boards and thin figures by a small end, so they are softer still.
    d.base.constraintHertz = force < 10000 ? 20 : 50; d.base.constraintDampingRatio = 5;
    d.angularHertz = turn; d.angularDampingRatio = 1;
    joint[joints++] = (Joint){b3CreateWeldJoint(world, &d), a, b, d.base.localFrameA.p, d.base.localFrameB.p, force, torque, bend, figure, 0};
}

EXPORT(phys_weld) void phys_weld(uint64_t h, int a, int b, float x, float y, float z, float force, float torque, float turn) {
    (void)h; add_joint(a, b, (b3Pos){x, y, z}, force, torque, turn, 0, -1);
}

EXPORT(phys_limb) void phys_limb(uint64_t h, int a, int b, float x, float y, float z, float force, float torque, float bend, int figure) {
    (void)h;
    if (figure < 0 || figure >= MAX_SLOTS) __builtin_trap();
    add_joint(a, b, (b3Pos){x, y, z}, force, torque, 0, bend, figure);
}

// Box3D's own explosion has no top speed: a bomb under a loose board throws it half a kilometre up.
EXPORT(phys_blast) void phys_blast(uint64_t h, float x, float y, float z, float radius, float impulse) {
    (void)h;
    for (int i = 0; i < slots; i++) {
        if (!live[i]) continue;
        b3Vec3 to = b3Body_GetLocalPoint(body[i], (b3Pos){x, y, z}), s = size[i];
        b3Vec3 gap = {fmaxf(fabsf(to.x) - s.x, 0), fmaxf(fabsf(to.y) - s.y, 0), fmaxf(fabsf(to.z) - s.z, 0)};
        float fade = 1 - (b3Length(gap) - radius) / (0.5f * radius);
        if (fade <= 0) continue;
        b3Vec3 away = b3Length(to) > 0 ? b3Neg(b3Normalize(to)) : (b3Vec3){0, 1, 0};
        float area = 4 * (fabsf(away.x) * s.y * s.z + fabsf(away.y) * s.x * s.z + fabsf(away.z) * s.x * s.y);
        float speed = fminf(fminf(fade, 1) * impulse * area / b3Body_GetMass(body[i]), BLAST_SPEED);
        b3Body_SetAwake(body[i], true);
        b3Body_SetLinearVelocity(body[i], b3MulAdd(b3Body_GetLinearVelocity(body[i]), speed, b3Body_GetWorldVector(body[i], away)));
    }
}

// Swaps a figure's stiff joint for one that swings. Box3D's cone points along each frame's z axis, so aim both at the limb.
static void go_limp(Joint* j) {
    b3SphericalJointDef d = b3DefaultSphericalJointDef();
    d.base.bodyIdA = body_of(j->a); d.base.bodyIdB = body_of(j->b);
    d.base.localFrameA.p = j->at_a; d.base.localFrameB.p = j->at_b;
    b3Quat aim = b3MakeQuatFromAxisAngle((b3Vec3){1, 0, 0}, 0.5f * B3_PI);
    d.base.localFrameA.q = d.base.localFrameB.q = aim;
    d.enableConeLimit = true; d.coneAngle = j->bend;
    d.enableTwistLimit = true; d.lowerTwistAngle = -0.5f * j->bend; d.upperTwistAngle = 0.5f * j->bend;
    d.enableSpring = true; d.hertz = 1; d.dampingRatio = 1;
    b3DestroyJoint(j->id, true);
    j->id = b3CreateSphericalJoint(world, &d); j->limp = 1;
}

// Checks every joint, because Box3D sends no event for one it solves in its overflow set, which happens when one part
// holds many others (b3SolveJoints_Overflow, commit 804557e). Such a joint would never break.
static void check_joints(void) {
    int kept = 0, limp = 0;
    for (int i = 0; i < joints; i++) {
        Joint* j = &joint[i];
        if (!b3Joint_IsValid(j->id)) continue;
        if (b3Body_IsAwake(body_of(j->b))) {
            float force = b3Length(b3Joint_GetConstraintForce(j->id)) / j->force, torque = b3Length(b3Joint_GetConstraintTorque(j->id)) / j->torque;
            if (j->limp) { force *= 0.125f; torque = 0; }
            float part = force > torque ? force : torque;
            if (held) part = part < 1 ? part : 1;
            else if (part >= 1 && j->figure >= 0 && !j->limp) { limp_figure[j->figure] = 1; limp = 1; }
            else if (part >= 1) {
                snapped_at = b3Body_GetWorldPoint(body_of(j->b), j->at_b);
                b3DestroyJoint(j->id, true); broken++; snapped++;
                continue;
            }
            if (j->a >= 0 && part > strain[j->a]) strain[j->a] = part;
            if (part > strain[j->b]) strain[j->b] = part;
        }
        joint[kept++] = *j;
    }
    joints = kept;
    if (!limp) return;
    for (int i = 0; i < joints; i++) if (joint[i].figure >= 0 && !joint[i].limp && limp_figure[joint[i].figure]) go_limp(&joint[i]);
    memset(limp_figure, 0, sizeof limp_figure);
}

// While held, no joint gives way and nothing counts as crushed.
EXPORT(phys_hold) void phys_hold(uint64_t h, int on) { (void)h; held = on; }

EXPORT(phys_step) void phys_step(uint64_t h) {
    b3World_Step(world, 1.0f / 60.0f, 4); snapped = 0;
    for (int i = 0; i < slots; i++) {
        if (!live[i]) continue;
        // Whatever rolls off the edge would fall for ever and never count as still.
        if (b3Body_GetPosition(body[i]).y < -20) { phys_remove(h, i); continue; }
        if (!b3Body_IsAwake(body[i])) continue;
        b3ContactData touching[MAX_TOUCHING]; float push = 0;
        int n = b3Body_GetContactData(body[i], touching, MAX_TOUCHING);
        for (int c = 0; c < n; c++) for (int m = 0; m < touching[c].manifoldCount; m++) {
            const b3Manifold* f = touching[c].manifolds + m;
            for (int p = 0; p < f->pointCount; p++) push += f->points[p].totalNormalImpulse;
        }
        // What presses on one side is held up by the other, so count half.
        load[i] = push * 30.0f; strain[i] = 0;
    }
    check_joints();
}

static int slot_of(b3ShapeId s) { return b3Shape_IsValid(s) ? (int)(intptr_t)b3Body_GetUserData(b3Shape_GetBody(s)) - 1 : -1; }

EXPORT(phys_hits) int phys_hits(uint64_t h) {
    (void)h;
    b3ContactEvents c = b3World_GetContactEvents(world); int n = 0;
    for (int i = 0; i < c.hitCount && n < MAX_REPORTS; i++) {
        b3ContactHitEvent* e = c.hitEvents + i; int a = slot_of(e->shapeIdA), b = slot_of(e->shapeIdB);
        int a_shot = a >= 0 && shot[a], b_shot = b >= 0 && shot[b];
        if (a_shot == b_shot) continue;
        float* o = out + n++ * 6;
        o[0] = e->point.x; o[1] = e->point.y; o[2] = e->point.z; o[3] = e->approachSpeed;
        o[4] = (float)(a_shot ? a : b); o[5] = (a_shot ? b : a) >= 0;
    }
    phys_out(out, (size_t)n * 6);
    return n;
}

EXPORT(phys_knocks) int phys_knocks(uint64_t h, int count) {
    (void)h;
    b3ContactEvents c = b3World_GetContactEvents(world); int n = 0;
    if (count > MAX_REPORTS) count = MAX_REPORTS;
    for (int i = 0; i < c.hitCount; i++) {
        b3ContactHitEvent* e = c.hitEvents + i; int a = slot_of(e->shapeIdA), b = slot_of(e->shapeIdB);
        if (a < 0) { a = b; b = -1; }
        if (a < 0 || !live[a]) continue;
        float m = b3Body_GetMass(body[a]);
        if (b >= 0 && live[b]) { float o = b3Body_GetMass(body[b]); m = m * o / (m + o); }
        float energy = 0.5f * m * e->approachSpeed * e->approachSpeed;
        // Slide the softer ones down one place. The softest drops out when the list is full.
        int k = n;
        while (k > 0 && out[(k - 1) * 6 + 3] < energy) k--;
        if (k >= count) continue;
        if (n < count) n++;
        for (int j = n * 6 - 1; j >= (k + 1) * 6; j--) out[j] = out[j - 6];
        float* o = out + k * 6;
        o[0] = e->point.x; o[1] = e->point.y; o[2] = e->point.z; o[3] = energy; o[4] = (float)a; o[5] = (float)b;
    }
    phys_out(out, (size_t)n * 6);
    return n;
}

EXPORT(phys_snapped) int phys_snapped(uint64_t h) {
    (void)h;
    out[0] = snapped_at.x; out[1] = snapped_at.y; out[2] = snapped_at.z;
    phys_out(out, 3);
    return snapped;
}

EXPORT(phys_crushed) int phys_crushed(uint64_t h) {
    (void)h;
    int n = 0;
    for (int i = 0; !held && i < slots && n < MAX_REPORTS; i++)
        if (live[i] && strength[i] > 0 && load[i] > strength[i] && b3Body_IsAwake(body[i])) out[n++] = (float)i;
    phys_out(out, (size_t)n);
    return n;
}

EXPORT(phys_poses) int phys_poses(uint64_t h) {
    (void)h;
    for (int i = 0; i < slots; i++) {
        if (!live[i]) continue; // Keeps its last place.
        b3Pos p = b3Body_GetPosition(body[i]); b3Quat q = b3Body_GetRotation(body[i]); float* o = pose + i * 7;
        o[0] = p.x; o[1] = p.y; o[2] = p.z; o[3] = q.v.x; o[4] = q.v.y; o[5] = q.v.z; o[6] = q.s;
    }
    phys_out(pose, (size_t)slots * 7);
    return slots;
}

EXPORT(phys_stress) int phys_stress(uint64_t h) {
    (void)h;
    static float part[MAX_SLOTS];
    for (int i = 0; i < slots; i++) {
        float pressed = strength[i] > 0 ? load[i] / strength[i] : 0;
        part[i] = !live[i] ? 0 : pressed > strain[i] ? pressed : strain[i];
    }
    phys_out(part, (size_t)slots);
    return slots;
}

EXPORT(phys_ray) int phys_ray(uint64_t h, float ax, float ay, float az, float bx, float by, float bz) {
    (void)h;
    b3RayResult r = b3World_CastRayClosest(world, (b3Pos){ax, ay, az}, (b3Vec3){bx - ax, by - ay, bz - az}, b3DefaultQueryFilter());
    if (!r.hit) return 0;
    float point[3] = {r.point.x, r.point.y, r.point.z};
    phys_out(point, 3);
    return 1;
}

EXPORT(phys_awake) int phys_awake(uint64_t h) { (void)h; return b3World_GetAwakeBodyCount(world); }
EXPORT(phys_broken) int phys_broken(uint64_t h) { (void)h; return broken; }
