//! Safe wrappers over the shared physics layer; see physics/phys.h.
//!
//! Every `unsafe` block that touches physics is in this file.

use crate::math::{Quat, Vec3, v3};

unsafe extern "C" {
    fn phys_reset();
    fn phys_box(x: f32, y: f32, z: f32, hx: f32, hy: f32, hz: f32, tilt: f32, density: f32, friction: f32) -> i32;
    fn phys_chunk(from: i32, ox: f32, oy: f32, half: f32, density: f32) -> i32;
    fn phys_ball(x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, radius: f32, density: f32, bounce: f32) -> i32;
    fn phys_remove(slot: i32);
    fn phys_weld(a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32);
    fn phys_blast(x: f32, y: f32, z: f32, radius: f32, impulse: f32);
    fn phys_step();
    fn phys_hits(out: *mut Hit, count: usize) -> i32;
    fn phys_knocks(out: *mut Knock, count: usize) -> i32;
    fn phys_snapped(out: *mut f32, len: usize) -> i32;
    fn phys_poses(out: *mut Pose, count: usize);
    fn phys_ray(ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32, out: *mut f32, len: usize) -> i32;
    fn phys_awake() -> i32;
    fn phys_broken() -> i32;
    fn phys_sin(radians: f32) -> f32;
    fn phys_cos(radians: f32) -> f32;
    fn phys_atan2(y: f32, x: f32) -> f32;
}

/// A part's place in the physics world, which is also its index in the game.
pub type Slot = usize;

/// Where a part is. The C layer fills in whole records, so the layout must stay as seven floats.
#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct Pose {
    pub at: Vec3,
    pub turn: Quat,
}

/// What the physics layer writes for each hit by a shot.
#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct Hit {
    pub at: Vec3,
    pub speed: f32,
    slot: f32,
    solid: f32,
}

impl Hit {
    pub fn slot(&self) -> Slot {
        self.slot as Slot
    }

    /// Whether the shot hit a part rather than the ground.
    pub fn solid(&self) -> bool {
        self.solid != 0.0
    }
}

/// Two things meeting. The second slot is -1 when it is the ground.
#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct Knock {
    pub at: Vec3,
    pub energy: f32,
    a: f32,
    b: f32,
}

impl Knock {
    pub fn slots(&self) -> (Slot, Option<Slot>) {
        (self.a as Slot, (self.b >= 0.0).then_some(self.b as Slot))
    }
}

// The C layer turns a full world into -1.
fn new_slot(slot: i32) -> Option<Slot> {
    usize::try_from(slot).ok()
}

pub fn reset() {
    unsafe { phys_reset() }
}

pub fn block(at: Vec3, half: Vec3, tilt: f32, density: f32, friction: f32) -> Option<Slot> {
    new_slot(unsafe { phys_box(at.x, at.y, at.z, half.x, half.y, half.z, tilt, density, friction) })
}

pub fn chunk(from: Slot, ox: f32, oy: f32, half: f32, density: f32) -> Option<Slot> {
    new_slot(unsafe { phys_chunk(from as i32, ox, oy, half, density) })
}

pub fn ball(at: Vec3, velocity: Vec3, radius: f32, density: f32, bounce: f32) -> Option<Slot> {
    new_slot(unsafe { phys_ball(at.x, at.y, at.z, velocity.x, velocity.y, velocity.z, radius, density, bounce) })
}

pub fn remove(slot: Slot) {
    unsafe { phys_remove(slot as i32) }
}

/// Joins two parts, or a part to the ground when `a` is `None`.
pub fn weld(a: Option<Slot>, b: Slot, at: Vec3, force: f32) {
    let a = a.map_or(-1, |slot| slot as i32);
    unsafe { phys_weld(a, b as i32, at.x, at.y, at.z, force, force * 0.2) }
}

pub fn blast(at: Vec3, radius: f32, impulse: f32) {
    unsafe { phys_blast(at.x, at.y, at.z, radius, impulse) }
}

pub fn step() {
    unsafe { phys_step() }
}

pub fn hits(out: &mut [Hit]) -> &[Hit] {
    let n = unsafe { phys_hits(out.as_mut_ptr(), out.len()) };
    &out[..n as usize]
}

/// The hardest knocks in the last step, hardest first.
pub fn knocks(out: &mut [Knock]) -> &[Knock] {
    let n = unsafe { phys_knocks(out.as_mut_ptr(), out.len()) };
    &out[..n as usize]
}

/// How many joints broke in the last step, and where the last of them was.
pub fn snapped() -> Option<(i32, Vec3)> {
    let mut p = [0.0; 3];
    let count = unsafe { phys_snapped(p.as_mut_ptr(), p.len()) };
    (count > 0).then(|| (count, v3(p[0], p[1], p[2])))
}

pub fn poses(out: &mut [Pose]) {
    unsafe { phys_poses(out.as_mut_ptr(), out.len()) }
}

/// The first point hit on the way from `a` to `b`.
pub fn ray(a: Vec3, b: Vec3) -> Option<Vec3> {
    let mut p = [0.0; 3];
    let hit = unsafe { phys_ray(a.x, a.y, a.z, b.x, b.y, b.z, p.as_mut_ptr(), p.len()) };
    (hit != 0).then(|| v3(p[0], p[1], p[2]))
}

pub fn awake() -> i32 {
    unsafe { phys_awake() }
}

pub fn broken() -> i32 {
    unsafe { phys_broken() }
}

pub fn sin(radians: f32) -> f32 {
    unsafe { phys_sin(radians) }
}

pub fn cos(radians: f32) -> f32 {
    unsafe { phys_cos(radians) }
}

pub fn atan2(y: f32, x: f32) -> f32 {
    unsafe { phys_atan2(y, x) }
}
