// Records copied across the page and physics interfaces. See CONTRACT.md.
const math = @import("../math.zig");
const Vec3 = math.Vec3;
const Quat = math.Quat;

pub const Pose = extern struct { at: Vec3, turn: Quat };
pub const Hit = extern struct { at: Vec3, speed: f32, slot: f32, solid: f32 };
pub const Knock = extern struct { at: Vec3, energy: f32, a: f32, b: f32 };
pub const Crushed = extern struct { slot: f32, along: f32, mode: f32 };
pub const Stress = extern struct {
    neg: Vec3 = Vec3.init(-1, -1, -1),
    pos: Vec3 = Vec3.init(-1, -1, -1),
    mid: f32 = 0,
    damage: f32 = 0,
};

pub const Look = enum { ground, timber, brick, stone, glass, metal, dummy, shot, cart, cloth };
pub const Sound = enum(u32) { fire, timber, stone, ground, bounce, snap, crack, blast, glass };
pub const Thing = extern struct {
    at: Vec3,
    turn: Quat,
    half: Vec3,
    shade: f32,
    shape: f32,
    look: f32,
    stress: Stress = .{},
};
pub const Camera = extern struct { eye: Vec3, direction: Vec3 };

comptime {
    if (@sizeOf(Pose) != 7 * 4 or @sizeOf(Thing) != 21 * 4) @compileError("Unexpected record size");
}
pub extern "env" fn phys_reset() void;
pub extern "env" fn phys_hold(on: i32) void;
pub extern "env" fn phys_box(x: f32, y: f32, z: f32, qx: f32, qy: f32, qz: f32, qw: f32, hx: f32, hy: f32, hz: f32, density: f32, friction: f32, strength: f32) i32;
pub extern "env" fn phys_chunk(from: i32, ox: f32, oy: f32, oz: f32, hx: f32, hy: f32, hz: f32, density: f32, strength: f32, spall: f32) i32;
pub extern "env" fn phys_transfer_joints(parent: i32, child0: i32, child1: i32, axis: i32, split_coord: f32) void;
pub extern "env" fn phys_ball(x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, radius: f32, density: f32, bounce: f32) i32;
pub extern "env" fn phys_remove(slot: i32) void;
pub extern "env" fn phys_weld(a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, turn: f32) void;
pub extern "env" fn phys_limb(a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, bend: f32, figure: i32) void;
pub extern "env" fn phys_blast(x: f32, y: f32, z: f32, radius: f32, impulse: f32) void;
pub extern "env" fn phys_hits(out: [*]Hit, count: usize) usize;
pub extern "env" fn phys_knocks(out: [*]Knock, count: usize) usize;
pub extern "env" fn phys_snapped(out: *Vec3) usize;
pub extern "env" fn phys_crushed(out: [*]Crushed, count: usize) usize;
pub extern "env" fn phys_poses(out: [*]Pose, count: usize) void;
pub extern "env" fn phys_stress(out: [*]Stress, count: usize) void;
pub extern "env" fn phys_ray(ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32, out: *Vec3) usize;
pub extern "env" fn phys_awake() usize;
pub extern "env" fn phys_broken() usize;
pub extern "env" fn gfx_weapon(shot: u32, loaded: u32, out: [*]Thing, capacity: usize) usize;
pub extern "env" fn gfx_frame(things: [*]const Thing, count: usize, camera: *const Camera) void;
pub extern "env" fn snd_play(sound: Sound, energy: f32, x: f32, y: f32, z: f32) void;
