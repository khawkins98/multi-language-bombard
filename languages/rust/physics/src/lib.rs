//! The functions the game calls. The contract is in ../../CONTRACT.md.

mod matrix;
mod shapes;
mod solver;
mod world;

use math::{Quat, Vec3, v3};
use matrix::most;
use std::cell::RefCell;
use std::cmp::Ordering;
use world::{Body, Meeting, World};

const MAX_REPORTS: usize = 256;

unsafe extern "C" {
    fn phys_out(data: *const f32, floats: usize);
}

#[derive(Default)]
struct Physics {
    world: World,
    out: Vec<f32>,
}

impl Physics {
    fn send(&mut self, count: i32) -> i32 {
        unsafe { phys_out(self.out.as_ptr(), self.out.len()) };
        self.out.clear();
        count
    }

    fn put(&mut self, v: Vec3) {
        self.out.extend_from_slice(&[v.x, v.y, v.z]);
    }
}

thread_local! {
    static WORLDS: RefCell<Vec<Physics>> = const { RefCell::new(Vec::new()) };
}

fn with<R>(handle: u64, f: impl FnOnce(&mut Physics) -> R) -> R {
    WORLDS.with_borrow_mut(|worlds| f(&mut worlds[handle as usize]))
}

fn body(slot: i32) -> usize {
    (slot + 1) as usize
}

fn slot(body: usize) -> f32 {
    body as f32 - 1.0
}

#[unsafe(no_mangle)]
extern "C" fn phys_new() -> u64 {
    WORLDS.with_borrow_mut(|worlds| {
        let mut p = Physics::default();
        p.world.reset();
        worlds.push(p);
        worlds.len() as u64 - 1
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_reset(h: u64) {
    with(h, |p| p.world.reset());
}

#[unsafe(no_mangle)]
extern "C" fn phys_hold(h: u64, on: i32) {
    with(h, |p| p.world.held = on != 0);
}

#[unsafe(no_mangle)]
extern "C" fn phys_box(
    h: u64,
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
) -> i32 {
    with(h, |p| {
        let s = p.world.add(
            Body {
                at: v3(x, y, z),
                turn: Quat { x: qx, y: qy, z: qz, w: qw },
                half: v3(hx, hy, hz),
                friction,
                strength,
                ..Body::default()
            },
            density,
            Vec3::default(),
        );
        if s < 0 {
            panic!();
        }
        s
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_chunk(
    h: u64,
    from: i32,
    ox: f32,
    oy: f32,
    oz: f32,
    hx: f32,
    hy: f32,
    hz: f32,
    density: f32,
    strength: f32,
    spall: f32,
) -> i32 {
    with(h, |p| {
        if from >= 0 && p.world.is_live(body(from)) {
            p.world.add_chunk(body(from), v3(ox, oy, oz), v3(hx, hy, hz), density, strength, spall)
        } else {
            -1
        }
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_transfer_joints(h: u64, parent: i32, child0: i32, child1: i32, axis: i32, split_coord: f32) {
    with(h, |p| {
        if parent < 0 || !p.world.is_live(body(parent)) {
            return;
        }
        let c0 = if child0 >= 0 { body(child0) } else { 0 };
        let c1 = if child1 >= 0 { body(child1) } else { 0 };
        let ax = axis.clamp(0, 2) as usize;
        p.world.transfer_joints(body(parent), c0, c1, ax, split_coord);
    });
}

#[unsafe(no_mangle)]
extern "C" fn phys_ball(h: u64, x: f32, y: f32, z: f32, vx: f32, vy: f32, vz: f32, radius: f32, density: f32, bounce: f32) -> i32 {
    with(h, |p| {
        p.world.add(
            Body { at: v3(x, y, z), half: v3(radius, radius, radius), ball: true, friction: 0.6, bounce, ..Body::default() },
            density,
            v3(vx, vy, vz),
        )
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_remove(h: u64, s: i32) {
    with(h, |p| {
        if s >= 0 && p.world.is_live(body(s)) {
            p.world.remove(body(s));
        }
    });
}

#[unsafe(no_mangle)]
extern "C" fn phys_weld(h: u64, a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, turn: f32) {
    with(h, |p| p.world.join(body(a), body(b), v3(x, y, z), force, torque, turn, 0.0, -1));
}

#[unsafe(no_mangle)]
extern "C" fn phys_limb(h: u64, a: i32, b: i32, x: f32, y: f32, z: f32, force: f32, torque: f32, bend: f32, figure: i32) {
    with(h, |p| p.world.join(body(a), body(b), v3(x, y, z), force, torque, 0.0, bend, figure));
}

#[unsafe(no_mangle)]
extern "C" fn phys_blast(h: u64, x: f32, y: f32, z: f32, radius: f32, impulse: f32) {
    with(h, |p| p.world.blast(v3(x, y, z), radius, impulse));
}

#[unsafe(no_mangle)]
extern "C" fn phys_step(h: u64) {
    with(h, |p| p.world.step());
}

#[unsafe(no_mangle)]
extern "C" fn phys_awake(h: u64) -> i32 {
    with(h, |p| p.world.awake_count())
}

#[unsafe(no_mangle)]
extern "C" fn phys_broken(h: u64) -> i32 {
    with(h, |p| p.world.broken)
}

#[unsafe(no_mangle)]
extern "C" fn phys_hits(h: u64) -> i32 {
    with(h, |p| {
        let mut n = 0;
        for i in 0..p.world.meetings.len() {
            let m = p.world.meetings[i];
            let (a_shot, b_shot) = (p.world.bodies[m.a].ball, p.world.bodies[m.b].ball);
            if a_shot == b_shot || n == MAX_REPORTS {
                continue;
            }
            p.put(m.place);
            p.out.extend_from_slice(&[m.speed, slot(if a_shot { m.a } else { m.b }), if m.a == 0 { 0.0 } else { 1.0 }]);
            n += 1;
        }
        p.send(n as i32)
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_knocks(h: u64, count: i32) -> i32 {
    with(h, |p| {
        struct Knock {
            energy: f32,
            m: Meeting,
        }
        let mut knocks = Vec::new();
        for &m in &p.world.meetings {
            let (a, b) = (&p.world.bodies[m.a], &p.world.bodies[m.b]);
            if !b.live {
                continue;
            }
            let mass = if m.a == 0 || !a.live { b.mass } else { b.mass * a.mass / (b.mass + a.mass) };
            knocks.push(Knock { energy: 0.5 * mass * m.speed * m.speed, m });
        }
        knocks.sort_by(|x, y| y.energy.partial_cmp(&x.energy).unwrap_or(Ordering::Equal));
        knocks.truncate((count.max(0) as usize).min(MAX_REPORTS));
        for k in &knocks {
            p.put(k.m.place);
            p.out.extend_from_slice(&[k.energy, slot(k.m.b), slot(k.m.a)]);
        }
        p.send(knocks.len() as i32)
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_snapped(h: u64) -> i32 {
    with(h, |p| {
        let at = p.world.snapped_at;
        let snapped = p.world.snapped;
        p.put(at);
        p.send(snapped)
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_crushed(h: u64) -> i32 {
    with(h, |p| {
        let mut n = 0;
        for i in 1..p.world.bodies.len() {
            if p.world.held || n >= MAX_REPORTS {
                break;
            }
            let b = &p.world.bodies[i];
            if b.live && b.awake && b.strength > 0.0 {
                let health = most(1.0 - b.fatigue, 0.05);
                let eff_crush = (b.load / b.strength) / health;
                let eff_flex = b.bend_stress / health;
                if eff_crush >= 1.0 || eff_flex >= 1.0 || b.fatigue >= 1.0 {
                    let compress = eff_crush >= eff_flex;
                    p.out.push(slot(i));
                    p.out.push(if compress { b.peak_along } else { b.bend_along });
                    p.out.push(if compress { 1.0 } else { 0.0 });
                    n += 1;
                }
            }
        }
        p.send(n as i32)
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_poses(h: u64) -> i32 {
    with(h, |p| {
        let count = p.world.bodies.len() - 1;
        p.out.reserve(count * 7);
        for b in &p.world.bodies[1..] {
            p.out.extend_from_slice(&[b.at.x, b.at.y, b.at.z, b.turn.x, b.turn.y, b.turn.z, b.turn.w]);
        }
        p.send(count as i32)
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_stress(h: u64) -> i32 {
    with(h, |p| {
        let count = p.world.bodies.len() - 1;
        p.out.reserve(count * 8);
        for b in &p.world.bodies[1..] {
            if !b.live {
                p.out.extend_from_slice(&[0.0; 8]);
            } else {
                let health = most(1.0 - b.fatigue, 0.05);
                let s = |k: usize| {
                    let c = if b.strength > 0.0 { (b.face_load[k] / b.strength) / health } else { 0.0 };
                    most(c, b.face_strain[k])
                };
                p.out.extend_from_slice(&[
                    s(0),
                    s(1),
                    s(2),
                    s(3),
                    s(4),
                    s(5),
                    if b.strength > 0.0 { b.bend_stress / health } else { 0.0 },
                    most(b.joint_damage, b.fatigue),
                ]);
            }
        }
        p.send(count as i32)
    })
}

#[unsafe(no_mangle)]
extern "C" fn phys_ray(h: u64, ax: f32, ay: f32, az: f32, bx: f32, by: f32, bz: f32) -> i32 {
    with(h, |p| match p.world.ray(v3(ax, ay, az), v3(bx, by, bz)) {
        Some(point) => {
            p.put(point);
            p.send(1)
        }
        None => 0,
    })
}
