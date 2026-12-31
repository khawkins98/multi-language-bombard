//! Safe wrappers over the physics module; see ../../CONTRACT.md.
//!
//! Every `unsafe` block that touches physics is in this file.

use math::{Quat, Vec3};

unsafe extern "C" {
    fn phys_hits(out: *mut Hit, count: usize) -> i32;
    fn phys_knocks(out: *mut Knock, count: usize) -> i32;
    fn phys_snapped(out: *mut Vec3) -> i32;
    fn phys_crushed(out: *mut Crushed, count: usize) -> i32;
    fn phys_poses(out: *mut Pose, count: usize);
    fn phys_stress(out: *mut [f32; 8], count: usize);
    fn phys_ray(ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32, out: *mut Vec3) -> i32;

    // These take plain numbers and check them, so nothing passed to them can go wrong.
    safe fn phys_hold(on: i32);
    #[rustfmt::skip]
    safe fn phys_box(
        x: f32,
        y: f32,
        z: f32,
        qx: f32,
        qy: f32,
        qz: f32,
        qw: f32,
        hx: f32,
        hy: f32,
        hz: f32,
        density: f32,
        friction: f32,
        strength: f32,
    ) -> i32;
    #[rustfmt::skip]
    safe fn phys_chunk(from: i32, ox: f32, oy: f32, oz: f32, hx: f32, hy: f32, hz: f32, density: f32, strength: f32, spall: f32) -> i32;
    safe fn phys_transfer_joints(parent: i32, child0: i32, child1: i32, axis: i32, split_coord: f32);
    safe fn phys_ball(x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, radius: f32, density: f32, bounce: f32) -> i32;
    safe fn phys_remove(slot: i32);
    safe fn phys_weld(a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, turn: f32);
    safe fn phys_limb(a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, bend: f32, figure: i32);
    safe fn phys_blast(x: f32, y: f32, z: f32, radius: f32, impulse: f32);
    #[link_name = "phys_reset"]
    pub safe fn reset();
    #[link_name = "phys_awake"]
    pub safe fn awake() -> i32;
    #[link_name = "phys_broken"]
    pub safe fn broken() -> i32;
}

/// A part's place in the physics world, which is also its index in the game.
pub type Slot = usize;

/// Where a part is. The physics fills in whole records, so the layout must stay as seven floats.
#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct Pose {
    pub at: Vec3,
    pub turn: Quat,
}

/// A hit by a shot.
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

/// A crushed part, where along its longest local axis to split it, and failure mode (0 flexural/shear, 1 compressive).
#[derive(Clone, Copy, Default)]
#[repr(C)]
pub struct Crushed {
    slot: f32,
    pub split_along: f32,
    pub mode: f32,
}

impl Crushed {
    pub fn slot(&self) -> Slot {
        self.slot as Slot
    }
}

/// How much a joint takes before it breaks, and how freely it turns: 0 for a stiff joint, or the frequency of a spring.
#[derive(Clone, Copy)]
pub struct Hold {
    pub force: f32,
    pub torque: f32,
    pub turn: f32,
}

// The physics answers -1 when the world is full.
fn new_slot(slot: i32) -> Option<Slot> {
    usize::try_from(slot).ok()
}

/// While held, nothing breaks.
pub fn hold(on: bool) {
    phys_hold(on.into());
}

/// Stops the game if the world is full, because then the level itself is too big.
pub fn block(at: Vec3, q: Quat, half: Vec3, density: f32, friction: f32, strength: f32) -> Slot {
    phys_box(at.x, at.y, at.z, q.x, q.y, q.z, q.w, half.x, half.y, half.z, density, friction, strength) as Slot
}

pub fn chunk(from: Slot, at: Vec3, half: Vec3, density: f32, strength: f32, spall: f32) -> Option<Slot> {
    new_slot(phys_chunk(from as i32, at.x, at.y, at.z, half.x, half.y, half.z, density, strength, spall))
}

pub fn transfer_joints(parent: Slot, child0: Option<Slot>, child1: Option<Slot>, axis: usize, split_coord: f32) {
    let c0 = child0.map_or(-1, |slot| slot as i32);
    let c1 = child1.map_or(-1, |slot| slot as i32);
    phys_transfer_joints(parent as i32, c0, c1, axis as i32, split_coord);
}

pub fn ball(at: Vec3, velocity: Vec3, radius: f32, density: f32, bounce: f32) -> Option<Slot> {
    new_slot(phys_ball(at.x, at.y, at.z, velocity.x, velocity.y, velocity.z, radius, density, bounce))
}

pub fn remove(slot: Slot) {
    phys_remove(slot as i32);
}

/// Joins two parts, or a part to the ground when `a` is `None`.
pub fn weld(a: Option<Slot>, b: Slot, at: Vec3, hold: Hold) {
    let a = a.map_or(-1, |slot| slot as i32);
    phys_weld(a, b as i32, at.x, at.y, at.z, hold.force, hold.torque, hold.turn);
}

/// Joins two limbs of a figure. All its joints go limp together, and then bend this far.
pub fn limb(a: Slot, b: Slot, at: Vec3, hold: Hold, bend: f32, figure: usize) {
    phys_limb(a as i32, b as i32, at.x, at.y, at.z, hold.force, hold.torque, bend, figure as i32);
}

pub fn blast(at: Vec3, radius: f32, impulse: f32) {
    phys_blast(at.x, at.y, at.z, radius, impulse);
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
    let mut at = Vec3::default();
    let count = unsafe { phys_snapped(&mut at) };
    (count > 0).then_some((count, at))
}

/// The parts carrying more than their strength, with their split positions.
pub fn crushed(out: &mut [Crushed]) -> &[Crushed] {
    let n = unsafe { phys_crushed(out.as_mut_ptr(), out.len()) };
    &out[..n as usize]
}

pub fn poses(out: &mut [Pose]) {
    unsafe { phys_poses(out.as_mut_ptr(), out.len()) }
}

/// How close each of a part's six faces is to breaking, its mid-span bending stress, and accumulated damage: 1 is the limit.
pub fn stress(out: &mut [[f32; 8]]) {
    unsafe { phys_stress(out.as_mut_ptr(), out.len()) }
}

/// The first point hit on the way from `a` to `b`.
pub fn ray(a: Vec3, b: Vec3) -> Option<Vec3> {
    let mut at = Vec3::default();
    let hit = unsafe { phys_ray(a.x, a.y, a.z, b.x, b.y, b.z, &mut at) };
    (hit != 0).then_some(at)
}
