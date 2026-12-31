//! The parts, who is near whom, and who sleeps.

use crate::matrix::{Axes, Sym3, abs_v, axes_of, least, length, most, mul_quat, reversed, turned};
use crate::shapes::{collide, collide_ground, meet};
use math::{Quat, Vec3, sin, v3};

pub const STEP: f32 = 1.0 / 60.0;
pub const SUBSTEPS: usize = 6;
pub const SUB: f32 = STEP / SUBSTEPS as f32;
pub const PER_SUB: f32 = 1.0 / SUB;
pub const MARGIN: f32 = 0.008;

const MAX_SLOTS: usize = 12000;
const MAX_JOINTS: usize = 24000;
const BLAST_SPEED: f32 = 18.0;
const FLOOR: f32 = -20.0;
const STILL_TIME: f32 = 0.5;

const CELLS_PER_METRE: f32 = 0.8;
const ACROSS: i32 = 32;
const UP: i32 = 16;
const CELLS: usize = (ACROSS * UP * ACROSS) as usize;

#[derive(Clone, Copy, Default)]
pub struct Body {
    pub at: Vec3,
    pub turn: Quat,
    pub half: Vec3,
    pub ball: bool,
    pub live: bool,
    pub awake: bool,
    pub mass: f32,
    pub friction: f32,
    pub bounce: f32,
    pub strength: f32,
    pub per_mass: f32,
    pub per_inertia: Vec3,
    pub still: f32,
    pub island: usize,
    pub load: f32,
    pub strain: f32,
    pub face_load: [f32; 6],
    pub face_strain: [f32; 6],
    pub peak_force: f32,
    pub peak_along: f32,
    pub bend_stress: f32,
    pub bend_along: f32,
    pub fatigue: f32,
    pub joint_damage: f32,
    pub axes: Axes,
}

#[derive(Clone, Copy, Default)]
pub struct Aabb {
    pub low: Vec3,
    pub high: Vec3,
}

#[derive(Clone, Copy, Default)]
pub struct BeamLoad {
    pub f1: [f32; 8],
    pub f2: [f32; 8],
    pub m1: [f32; 8],
    pub m2: [f32; 8],
}

pub fn axis_get(v: Vec3, axis: usize) -> f32 {
    match axis {
        0 => v.x,
        1 => v.y,
        _ => v.z,
    }
}

pub fn long_axis(half: Vec3) -> usize {
    if half.x >= half.y && half.x >= half.z {
        0
    } else if half.y >= half.z {
        1
    } else {
        2
    }
}

pub fn is_beam(b: &Body) -> bool {
    if !b.live || b.ball || b.strength <= 0.0 {
        return false;
    }
    let la = long_axis(b.half);
    let h = axis_get(b.half, la);
    if h < 0.35 {
        return false;
    }
    let h1 = axis_get(b.half, (la + 1) % 3);
    let h2 = axis_get(b.half, (la + 2) % 3);
    h >= 2.2 * most(h1, h2)
}

fn joint_arms(a_idx: usize, a: &Body, b: &Body, normal_b: Vec3) -> (f32, f32) {
    let bn = if normal_b.x.abs() > 0.5 {
        0
    } else if normal_b.y.abs() > 0.5 {
        1
    } else {
        2
    };
    let t1 = (bn + 1) % 3;
    let t2 = (bn + 2) % 3;
    let b1 = axis_get(b.half, t1);
    let b2 = axis_get(b.half, t2);
    if a_idx == 0 {
        (most(b1, 0.10), most(b2, 0.10))
    } else {
        let d1 = abs_v(a.axes.to_local(b.axes.cols[t1]));
        let d2 = abs_v(a.axes.to_local(b.axes.cols[t2]));
        (most(least(d1.dot(a.half), b1), 0.10), most(least(d2.dot(a.half), b2), 0.10))
    }
}

#[derive(Clone, Copy, Default)]
pub struct Motion {
    pub v: Vec3,
    pub w: Vec3,
}

#[derive(Clone, Copy, Default)]
pub struct Shift {
    pub r#move: Vec3,
    pub turn: Vec3,
}

#[derive(Clone, Copy, Default)]
pub struct Mass {
    pub per_mass: f32,
    pub per_inertia: Sym3,
}

#[derive(Clone, Copy, Default)]
pub struct Point {
    pub from_a: Vec3,
    pub from_b: Vec3,
    pub gap: f32,
}

#[derive(Clone, Copy)]
pub struct Manifold {
    pub normal: Vec3,
    pub count: usize,
    pub axis: i32,
    pub points: [Point; 4],
}

impl Default for Manifold {
    fn default() -> Self {
        Self { normal: Vec3::default(), count: 0, axis: -1, points: [Point::default(); 4] }
    }
}

#[derive(Clone, Copy)]
pub struct Touch {
    pub a: usize,
    pub b: usize,
    pub count: usize,
    pub axis: i32,
    pub place: [Vec3; 4],
    pub push: [f32; 4],
    pub slide: [f32; 2],
    pub twist: f32,
}

#[derive(Clone, Copy)]
pub struct Joint {
    pub a: usize,
    pub b: usize,
    pub at_a: Vec3,
    pub at_b: Vec3,
    pub normal_b: Vec3,
    pub arm1: f32,
    pub arm2: f32,
    pub rest: Quat,
    pub force: f32,
    pub torque: f32,
    pub turn: f32,
    pub damage: f32,
    pub bend: f32,
    pub figure: i32,
    pub limp: bool,
    pub push: Vec3,
    pub twist: Vec3,
    pub stop: f32,
}

#[derive(Clone, Copy)]
pub struct Meeting {
    pub place: Vec3,
    pub speed: f32,
    pub a: usize,
    pub b: usize,
}

#[derive(Clone, Copy)]
pub struct Softness {
    pub bias: f32,
    pub mass: f32,
    pub impulse: f32,
}

impl Default for Softness {
    fn default() -> Self {
        Self { bias: 0.0, mass: 1.0, impulse: 0.0 }
    }
}

#[derive(Clone, Copy, Default)]
pub struct Row {
    pub arm_a: Vec3,
    pub arm_b: Vec3,
    pub turn_a: Vec3,
    pub turn_b: Vec3,
    pub mass: f32,
    pub impulse: f32,
}

#[derive(Clone, Copy, Default)]
pub struct PointRow {
    pub row: Row,
    pub gap: f32,
    pub speed: f32,
    pub total: f32,
}

#[derive(Clone, Copy, Default)]
pub struct ContactRow {
    pub a: usize,
    pub b: usize,
    pub first: usize,
    pub count: usize,
    pub normal: Vec3,
    pub side: [Vec3; 2],
    pub per_a: f32,
    pub per_b: f32,
    pub friction: f32,
    pub bounce: f32,
    pub slide: [Row; 2],
    pub twist_a: Vec3,
    pub twist_b: Vec3,
    pub twist_mass: f32,
    pub twist: f32,
    pub lever: f32,
    pub axis: i32,
    pub place: [Vec3; 4],
}

#[derive(Clone, Copy, Default)]
pub struct JointRow {
    pub a: usize,
    pub b: usize,
    pub joint: usize,
    pub from_a: Vec3,
    pub from_b: Vec3,
    pub gap: Vec3,
    pub tilt: Vec3,
    pub push_mass: Sym3,
    pub twist_mass: Sym3,
    pub hold: Softness,
    pub spring: Softness,
    pub springy: bool,
    pub limp: bool,
    pub push: Vec3,
    pub twist: Vec3,
    pub push_total: Vec3,
    pub twist_total: Vec3,
    pub axis: Vec3,
    pub room: f32,
    pub stop_mass: f32,
    pub stop: f32,
}

fn cell(v: f32) -> i32 {
    (v * CELLS_PER_METRE).floor() as i32
}

fn each_cell(low: Vec3, high: Vec3, mut visit: impl FnMut(usize)) {
    for y in cell(low.y)..=cell(high.y) {
        for z in cell(low.z)..=cell(high.z) {
            for x in cell(low.x)..=cell(high.x) {
                let c = (x & (ACROSS - 1)) + (z & (ACROSS - 1)) * ACROSS + (y & (UP - 1)) * (ACROSS * ACROSS);
                visit(c as usize);
            }
        }
    }
}

#[inline(always)]
fn near(a: Aabb, b: Aabb) -> bool {
    a.low.x <= b.high.x && b.low.x <= a.high.x && a.low.y <= b.high.y && b.low.y <= a.high.y && a.low.z <= b.high.z && b.low.z <= a.high.z
}

fn run_up(counts: &mut [u32]) -> usize {
    let mut total = 0_u32;
    for n in counts.iter_mut() {
        total += *n;
        *n = total;
    }
    total as usize
}

#[derive(Default)]
pub struct World {
    pub bodies: Vec<Body>,
    pub aabb: Vec<Aabb>,
    pub motion: Vec<Motion>,
    pub meetings: Vec<Meeting>,
    pub broken: i32,
    pub snapped: i32,
    pub snapped_at: Vec3,
    pub held: bool,
    pub joints: Vec<Joint>,
    pub touches: Vec<Touch>,
    pub resting: Vec<Touch>,
    pub first_touch: Vec<i32>,
    pub next_touch: Vec<i32>,
    pub cells: Vec<u32>,
    pub cell_parts: Vec<u32>,
    pub grid_fresh: bool,
    pub links: Vec<u32>,
    pub link_parts: Vec<u32>,
    pub links_fresh: bool,
    pub awake_list: Vec<usize>,
    pub rank: Vec<usize>,
    pub seen: Vec<usize>,
    pub parent: Vec<usize>,
    pub mass: Vec<Mass>,
    pub shift: Vec<Shift>,
    pub beam_loads: Vec<BeamLoad>,
    pub contacts: Vec<ContactRow>,
    pub points: Vec<PointRow>,
    pub rows: Vec<JointRow>,
    pub limp: Vec<i32>,
}

impl World {
    pub fn reset(&mut self) {
        *self = Self::default();
        self.bodies.push(Body { live: true, awake: false, friction: 0.6, axes: axes_of(Quat::default()), ..Body::default() });
        self.aabb.push(Aabb::default());
        self.motion.push(Motion::default());
        self.mass.push(Mass::default());
        self.beam_loads.push(BeamLoad::default());
    }

    pub fn is_live(&self, i: usize) -> bool {
        i < self.bodies.len() && self.bodies[i].live
    }

    pub fn refresh(&mut self, i: usize) {
        let b = &mut self.bodies[i];
        b.axes = axes_of(b.turn);
        self.mass[i] = Mass { per_mass: b.per_mass, per_inertia: turned(b.axes, b.per_inertia) };
        let around = if b.ball {
            b.half
        } else {
            abs_v(b.axes.cols[0]) * b.half.x + abs_v(b.axes.cols[1]) * b.half.y + abs_v(b.axes.cols[2]) * b.half.z
        };
        let margin = v3(MARGIN, MARGIN, MARGIN);
        let mut low = b.at - around - margin;
        let mut high = b.at + around + margin;
        if b.ball {
            let path = self.motion[i].v * STEP;
            low = low + v3(least(path.x, 0.0), least(path.y, 0.0), least(path.z, 0.0));
            high = high + v3(most(path.x, 0.0), most(path.y, 0.0), most(path.z, 0.0));
        }
        self.aabb[i] = Aabb { low, high };
    }

    pub fn add(&mut self, mut b: Body, density: f32, velocity: Vec3) -> i32 {
        if self.bodies.len() > MAX_SLOTS {
            return -1;
        }
        let h = b.half;
        let s = v3(h.x * h.x, h.y * h.y, h.z * h.z);
        if b.ball {
            b.mass = 4.1887903 * h.x * s.x * density;
            let k = 2.5 / (b.mass * s.x);
            b.per_inertia = v3(k, k, k);
        } else {
            b.mass = 8.0 * h.x * h.y * h.z * density;
            let third = b.mass / 3.0;
            let inertia = v3(third * (s.y + s.z), third * (s.x + s.z), third * (s.x + s.y));
            let floor = 0.5 * most(inertia.x, most(inertia.y, inertia.z));
            b.per_inertia = v3(1.0 / most(inertia.x, floor), 1.0 / most(inertia.y, floor), 1.0 / most(inertia.z, floor));
        }
        b.per_mass = 1.0 / b.mass;
        b.live = true;
        b.awake = true;
        self.bodies.push(b);
        self.aabb.push(Aabb::default());
        self.motion.push(Motion { v: velocity, w: Vec3::default() });
        self.mass.push(Mass::default());
        self.beam_loads.push(BeamLoad::default());
        let idx = self.bodies.len() - 1;
        self.refresh(idx);
        self.grid_fresh = false;
        self.links_fresh = false;
        idx as i32 - 1
    }

    pub fn add_chunk(&mut self, from: usize, offset: Vec3, half: Vec3, density: f32, strength: f32, spall: f32) -> i32 {
        let whole = self.bodies[from];
        let world_off = whole.axes.mul_vec(offset);
        let mut v = self.motion[from].v + self.motion[from].w.cross(world_off);
        if spall > 0.0 {
            let len = length(world_off);
            if len > 1e-4 {
                v = v + world_off * (spall / len);
            }
        }
        let w = self.motion[from].w;
        let s = self.add(Body { at: whole.at + world_off, turn: whole.turn, half, friction: 0.6, strength, ..Body::default() }, density, v);
        if s >= 0 {
            self.motion[s as usize + 1].w = w;
        }
        s
    }

    pub fn transfer_joints(&mut self, parent: usize, child0: usize, child1: usize, axis: usize, split_coord: f32) {
        let p_at = self.bodies[parent].at;
        let p_axes = self.bodies[parent].axes;
        let mut changed = false;
        let mut to_wake = Vec::new();
        for idx in 0..self.joints.len() {
            let j = self.joints[idx];
            if (j.a != parent && j.b != parent) || j.force < 10000.0 {
                continue;
            }
            let on_a = j.a == parent;
            let at_p = if on_a { j.at_a } else { j.at_b };
            let target = if axis_get(at_p, axis) < split_coord { child0 } else { child1 };
            if target == 0 || !self.is_live(target) {
                continue;
            }
            let world_at = p_at + p_axes.mul_vec(at_p);
            let new_at = self.bodies[target].axes.to_local(world_at - self.bodies[target].at);
            let (new_a, new_b) = if on_a { (target, j.b) } else { (j.a, target) };
            let (arm1, arm2) = joint_arms(new_a, &self.bodies[new_a], &self.bodies[new_b], j.normal_b);
            let jm = &mut self.joints[idx];
            if on_a {
                jm.a = target;
                jm.at_a = new_at;
            } else {
                jm.b = target;
                jm.at_b = new_at;
            }
            jm.arm1 = arm1;
            jm.arm2 = arm2;
            if new_a > 0 {
                to_wake.push(new_a);
            }
            to_wake.push(new_b);
            changed = true;
        }
        for w in to_wake {
            self.wake(w);
        }
        if changed {
            self.links_fresh = false;
        }
    }

    pub fn remove(&mut self, i: usize) {
        self.wake(i);
        self.bodies[i].live = false;
        self.bodies[i].awake = false;
        self.joints.retain(|j| j.a != i && j.b != i);
        self.grid_fresh = false;
        self.links_fresh = false;
    }

    #[allow(clippy::too_many_arguments)]
    pub fn join(&mut self, a: usize, b: usize, at: Vec3, force: f32, torque: f32, turn: f32, bend: f32, figure: i32) {
        if self.joints.len() >= MAX_JOINTS || !self.is_live(a) || !self.is_live(b) {
            panic!();
        }
        let (p, q) = (self.bodies[a], self.bodies[b]);
        let at_b = q.axes.to_local(at - q.at);
        let ux = at_b.x.abs() / most(q.half.x, 1e-4);
        let uy = at_b.y.abs() / most(q.half.y, 1e-4);
        let uz = at_b.z.abs() / most(q.half.z, 1e-4);
        let normal_b = if uy >= ux && uy >= uz {
            v3(0.0, if at_b.y < 0.0 { 1.0 } else { -1.0 }, 0.0)
        } else if ux >= uz {
            v3(if at_b.x < 0.0 { 1.0 } else { -1.0 }, 0.0, 0.0)
        } else {
            v3(0.0, 0.0, if at_b.z < 0.0 { 1.0 } else { -1.0 })
        };
        let (arm1, arm2) = joint_arms(a, &p, &q, normal_b);
        self.joints.push(Joint {
            a,
            b,
            at_a: p.axes.to_local(at - p.at),
            at_b,
            normal_b,
            arm1,
            arm2,
            rest: mul_quat(reversed(p.turn), q.turn),
            force,
            torque,
            turn,
            damage: 0.0,
            bend: 2.0 * sin(bend * 0.5),
            figure,
            limp: false,
            push: Vec3::default(),
            twist: Vec3::default(),
            stop: 0.0,
        });
        self.links_fresh = false;
    }

    pub fn blast(&mut self, at: Vec3, radius: f32, impulse: f32) {
        for i in 1..self.bodies.len() {
            let b = self.bodies[i];
            if !b.live {
                continue;
            }
            let to = b.axes.to_local(at - b.at);
            let out = abs_v(to) - b.half;
            let fade = 1.0 - (length(v3(most(out.x, 0.0), most(out.y, 0.0), most(out.z, 0.0))) - radius) / (0.5 * radius);
            if fade <= 0.0 {
                continue;
            }
            let away = if length(to) > 0.0 { -to.unit() } else { v3(0.0, 1.0, 0.0) };
            let shown = abs_v(away);
            let area = 4.0 * (shown.x * b.half.y * b.half.z + shown.y * b.half.x * b.half.z + shown.z * b.half.x * b.half.y);
            let speed = least(least(fade, 1.0) * impulse * area * b.per_mass, BLAST_SPEED);
            self.wake(i);
            self.motion[i].v = self.motion[i].v + b.axes.mul_vec(away) * speed;
        }
    }

    pub fn awake_count(&self) -> i32 {
        self.bodies.iter().filter(|b| b.awake).count() as i32
    }

    pub fn step(&mut self) {
        self.meetings.clear();
        self.snapped = 0;
        self.awake_list.clear();
        for i in 1..self.bodies.len() {
            if self.bodies[i].awake {
                self.awake_list.push(i);
            }
        }
        if self.awake_list.is_empty() {
            return;
        }
        self.find_contacts();
        self.solve();
        self.finish();
        self.check_joints();
        self.sleep();
        for idx in 0..self.awake_list.len() {
            let i = self.awake_list[idx];
            if self.bodies[i].at.y < FLOOR {
                self.remove(i);
            }
        }
    }

    pub fn build_grid(&mut self) {
        if self.grid_fresh {
            return;
        }
        self.grid_fresh = true;
        self.cells.fill(0);
        self.cells.resize(CELLS + 1, 0);
        for i in 1..self.bodies.len() {
            if self.bodies[i].live {
                each_cell(self.aabb[i].low, self.aabb[i].high, |c| self.cells[c] += 1);
            }
        }
        self.cell_parts.resize(run_up(&mut self.cells), 0);
        for i in (1..self.bodies.len()).rev() {
            if self.bodies[i].live {
                each_cell(self.aabb[i].low, self.aabb[i].high, |c| {
                    self.cells[c] -= 1;
                    self.cell_parts[self.cells[c] as usize] = i as u32;
                });
            }
        }
    }

    fn link_partners(&mut self) {
        if self.links_fresh {
            return;
        }
        self.links_fresh = true;
        self.links.fill(0);
        self.links.resize(self.bodies.len() + 1, 0);
        for j in &self.joints {
            self.links[j.a] += 1;
            self.links[j.b] += 1;
        }
        self.link_parts.resize(run_up(&mut self.links), 0);
        for j in &self.joints {
            self.links[j.a] -= 1;
            self.link_parts[self.links[j.a] as usize] = j.b as u32;
            self.links[j.b] -= 1;
            self.link_parts[self.links[j.b] as usize] = j.a as u32;
        }
    }

    fn find_contacts(&mut self) {
        self.build_grid();
        self.link_partners();
        self.contacts.clear();
        self.points.clear();
        self.rank.fill(usize::MAX);
        self.rank.resize(self.bodies.len(), usize::MAX);
        for (k, &i) in self.awake_list.iter().enumerate() {
            self.rank[i] = k;
        }
        self.first_touch.fill(-1);
        self.first_touch.resize(self.bodies.len(), -1);
        self.next_touch.clear();
        for idx in 0..self.touches.len() {
            let b = self.touches[idx].b;
            self.next_touch.push(self.first_touch[b]);
            self.first_touch[b] = self.next_touch.len() as i32 - 1;
        }
        self.seen.fill(usize::MAX);
        self.seen.resize(self.bodies.len(), usize::MAX);
        let mut k = 0;
        while k < self.awake_list.len() {
            self.meet_neighbours(k);
            k += 1;
        }
    }

    #[inline(always)]
    fn find_touch(&self, a: usize, b: usize) -> Option<usize> {
        let mut t = self.first_touch[b];
        while t >= 0 {
            let idx = t as usize;
            if self.touches[idx].a == a {
                return Some(idx);
            }
            t = self.next_touch[idx];
        }
        None
    }

    fn meet_neighbours(&mut self, rank: usize) {
        let i = self.awake_list[rank];
        self.seen[i] = rank;
        for k in self.links[i]..self.links[i + 1] {
            self.seen[self.link_parts[k as usize] as usize] = rank;
        }
        let mut found = Manifold::default();
        let bi_aabb = self.aabb[i];
        if self.seen[0] != rank && collide_ground(&self.bodies[i], bi_aabb.low.y, self.motion[i].v, &mut found) {
            let old = self.find_touch(0, i);
            self.touch(0, i, old, &found);
        }
        let (yc0, yc1) = (cell(bi_aabb.low.y), cell(bi_aabb.high.y));
        let (zc0, zc1) = (cell(bi_aabb.low.z), cell(bi_aabb.high.z));
        let (xc0, xc1) = (cell(bi_aabb.low.x), cell(bi_aabb.high.x));
        for y in yc0..=yc1 {
            let y_off = (y & (UP - 1)) * (ACROSS * ACROSS);
            for z in zc0..=zc1 {
                let yz_off = y_off + (z & (ACROSS - 1)) * ACROSS;
                for x in xc0..=xc1 {
                    let c = (yz_off + (x & (ACROSS - 1))) as usize;
                    let (start, end) = (self.cells[c] as usize, self.cells[c + 1] as usize);
                    for k in start..end {
                        let j = self.cell_parts[k] as usize;
                        if self.seen[j] == rank {
                            continue;
                        }
                        self.seen[j] = rank;
                        if self.rank[j] < rank || !near(bi_aabb, self.aabb[j]) {
                            continue;
                        }
                        let (a, b) = (i.min(j), i.max(j));
                        let old = self.find_touch(a, b);
                        let hint = old.map_or(-1, |idx| self.touches[idx].axis);
                        let approach = (self.motion[b].v - self.motion[a].v) * STEP;
                        if !collide(&self.bodies[a], &self.bodies[b], approach, hint, &mut found) {
                            continue;
                        }
                        self.wake(j);
                        self.touch(a, b, old, &found);
                    }
                }
            }
        }
    }

    pub fn ray(&mut self, from: Vec3, to: Vec3) -> Option<Vec3> {
        self.build_grid();
        let mut nearest = 2.0_f32;
        if from.y >= 0.0 && to.y < 0.0 {
            let t = from.y / (from.y - to.y);
            let p = from + (to - from) * t;
            if p.x.abs() <= 150.0 && p.z.abs() <= 150.0 {
                nearest = t;
            }
        }
        if length(to - from) > 10.0 {
            for b in &self.bodies[1..] {
                if b.live {
                    nearest = least(nearest, meet(b, from, to));
                }
            }
        } else {
            let low = v3(least(from.x, to.x), least(from.y, to.y), least(from.z, to.z));
            let high = v3(most(from.x, to.x), most(from.y, to.y), most(from.z, to.z));
            each_cell(low, high, |c| {
                for k in self.cells[c]..self.cells[c + 1] {
                    nearest = least(nearest, meet(&self.bodies[self.cell_parts[k as usize] as usize], from, to));
                }
            });
        }
        if nearest > 1.0 { None } else { Some(from + (to - from) * nearest) }
    }

    pub fn wake(&mut self, i: usize) {
        if self.bodies[i].awake || !self.bodies[i].live {
            return;
        }
        let island = self.bodies[i].island;
        self.rank.resize(self.bodies.len(), usize::MAX);
        self.first_touch.resize(self.bodies.len(), -1);
        for k in 1..self.bodies.len() {
            let b = &mut self.bodies[k];
            if !b.live || b.awake || b.island != island {
                continue;
            }
            b.awake = true;
            b.still = 0.0;
            self.rank[k] = self.awake_list.len();
            self.awake_list.push(k);
        }
        let mut write = 0;
        for read in 0..self.resting.len() {
            let t = self.resting[read];
            if !self.bodies[t.b].awake {
                if read != write {
                    self.resting[write] = t;
                }
                write += 1;
            } else {
                self.touches.push(t);
                self.next_touch.push(self.first_touch[t.b]);
                self.first_touch[t.b] = self.next_touch.len() as i32 - 1;
            }
        }
        self.resting.truncate(write);
    }

    fn root(parent: &mut [usize], mut i: usize) -> usize {
        while parent[i] != i {
            let p = parent[i];
            parent[i] = parent[p];
            i = parent[i];
        }
        i
    }

    fn unite(parent: &mut [usize], a: usize, b: usize) {
        if a == 0 {
            return;
        }
        let (ra, rb) = (Self::root(parent, a), Self::root(parent, b));
        parent[ra.max(rb)] = ra.min(rb);
    }

    fn sleep(&mut self) {
        if !self.awake_list.iter().any(|&i| self.bodies[i].still >= STILL_TIME) {
            return;
        }
        self.parent.resize(self.bodies.len(), 0);
        for &i in &self.awake_list {
            self.parent[i] = i;
        }
        for c in &self.contacts {
            Self::unite(&mut self.parent, c.a, c.b);
        }
        for j in &self.joints {
            if self.bodies[j.b].awake {
                Self::unite(&mut self.parent, j.a, j.b);
            }
        }
        for &i in &self.awake_list {
            let r = Self::root(&mut self.parent, i);
            self.bodies[r].still = least(self.bodies[r].still, self.bodies[i].still);
        }
        for &i in &self.awake_list {
            let r = Self::root(&mut self.parent, i);
            if self.bodies[r].still < STILL_TIME {
                continue;
            }
            self.bodies[i].awake = false;
            self.bodies[i].island = r;
            self.motion[i] = Motion::default();
        }
        let mut write = 0;
        for read in 0..self.touches.len() {
            let t = self.touches[read];
            if self.bodies[t.b].awake {
                if read != write {
                    self.touches[write] = t;
                }
                write += 1;
            } else {
                self.resting.push(t);
            }
        }
        self.touches.truncate(write);
    }
}
