//! Moves the awake parts by one step. Every joint and contact is a spring that is stiff but heavily damped, solved one
//! after another, six times a step.

use crate::matrix::{Sym3, abs_v, at_arm, inverse, least, length, most, mul_quat, reversed, unit_quat};
use crate::world::{
    BeamLoad, Body, ContactRow, JointRow, Manifold, Mass, Meeting, Motion, PER_SUB, PointRow, Row, STEP, SUB, SUBSTEPS, Shift, Softness,
    Touch, World, axis_get, is_beam, long_axis,
};
use math::{Quat, Vec3, v3};

const GRAVITY: f32 = 10.0;
const MOST_SPIN: f32 = 47.0;
const PUSH_OUT: f32 = 4.5;
const BOUNCE_SPEED: f32 = 1.0;
const SAME_PLACE: f32 = 0.0025;
const ROLLING: f32 = 0.05;
/// The share of its speed a part loses in a second, roughly.
const DRAG: f32 = 0.05;
const SPIN_DRAG: f32 = 1.0;
/// Metres a second. Slower parts count as still.
const STILL_SPEED: f32 = 0.06;
const LIMP_FORCE: f32 = 8.0;

fn softness(hertz: f32, damping: f32) -> Softness {
    let omega = std::f32::consts::TAU * hertz;
    let a1 = 2.0 * damping + SUB * omega;
    let a2 = SUB * omega * a1;
    let a3 = 1.0 / (1.0 + a2);
    Softness { bias: omega / a1, mass: a2 * a3, impulse: a3 }
}

fn make_row(along: Vec3, from_a: Vec3, from_b: Vec3, a: &Mass, b: &Mass, impulse: f32) -> Row {
    let (arm_a, arm_b) = (from_a.cross(along), from_b.cross(along));
    let (turn_a, turn_b) = (a.per_inertia * arm_a, b.per_inertia * arm_b);
    let mass = 1.0 / (a.per_mass + b.per_mass + arm_a.dot(turn_a) + arm_b.dot(turn_b));
    Row { arm_a, arm_b, turn_a, turn_b, mass, impulse }
}

#[inline(always)]
fn speed(r: &Row, along: Vec3, a: &Motion, b: &Motion) -> f32 {
    along.dot(b.v - a.v) + b.w.dot(r.arm_b) - a.w.dot(r.arm_a)
}

#[inline(always)]
fn push(r: &Row, along: Vec3, impulse: f32, c: &ContactRow, a: &mut Motion, b: &mut Motion) {
    a.v = a.v - along * (impulse * c.per_a);
    a.w = a.w - r.turn_a * impulse;
    b.v = b.v + along * (impulse * c.per_b);
    b.w = b.w + r.turn_b * impulse;
}

#[inline(always)]
fn deposit_face_load(p: &mut Body, out_world: Vec3, lp: Vec3, force: f32) {
    let out = p.axes.to_local(out_world);
    if out.x < 0.0 {
        p.face_load[0] += force * (-out.x);
    } else {
        p.face_load[3] += force * out.x;
    }
    if out.y < 0.0 {
        p.face_load[1] += force * (-out.y);
    } else {
        p.face_load[4] += force * out.y;
    }
    if out.z < 0.0 {
        p.face_load[2] += force * (-out.z);
    } else {
        p.face_load[5] += force * out.z;
    }
    let (half_val, lp_val) = if p.half.x >= p.half.y && p.half.x >= p.half.z {
        (p.half.x, lp.x)
    } else if p.half.y >= p.half.z {
        (p.half.y, lp.y)
    } else {
        (p.half.z, lp.z)
    };
    if force > p.peak_force {
        p.peak_force = force;
        p.peak_along = (lp_val / most(half_val, 1e-4)).clamp(-0.6, 0.6);
    }
}

#[inline(always)]
fn deposit_face_strain(p: &mut Body, at: Vec3, part: f32, dmg: f32) {
    let ux = (at.x / most(p.half.x, 1e-4)).clamp(-1.0, 1.0);
    let uy = (at.y / most(p.half.y, 1e-4)).clamp(-1.0, 1.0);
    let uz = (at.z / most(p.half.z, 1e-4)).clamp(-1.0, 1.0);
    p.face_strain[0] = most(p.face_strain[0], part * most(-ux, 0.0));
    p.face_strain[1] = most(p.face_strain[1], part * most(-uy, 0.0));
    p.face_strain[2] = most(p.face_strain[2], part * most(-uz, 0.0));
    p.face_strain[3] = most(p.face_strain[3], part * most(ux, 0.0));
    p.face_strain[4] = most(p.face_strain[4], part * most(uy, 0.0));
    p.face_strain[5] = most(p.face_strain[5], part * most(uz, 0.0));
    p.strain = most(p.strain, part);
    p.joint_damage = most(p.joint_damage, dmg);
}

#[inline(always)]
fn add_beam_load(b: &Body, bl: &mut BeamLoad, f_world: Vec3, tau_world: Vec3, at_local: Vec3) {
    if !is_beam(b) {
        return;
    }
    add_beam_load_inner(b, bl, f_world, tau_world, at_local);
}

fn add_beam_load_inner(b: &Body, bl: &mut BeamLoad, f_world: Vec3, tau_world: Vec3, at_local: Vec3) {
    let fl = b.axes.to_local(f_world);
    let tl = b.axes.to_local(tau_world);
    let la = long_axis(b.half);
    let t1 = (la + 1) % 3;
    let t2 = (la + 2) % 3;
    let h = most(axis_get(b.half, la), 1e-4);
    let x = axis_get(at_local, la);
    let u = (x / h).clamp(-1.0, 1.0);
    let f1 = axis_get(fl, t1);
    let f2 = axis_get(fl, t2);
    let m1 = x * f1 + axis_get(tl, t2);
    let m2 = x * f2 - axis_get(tl, t1);
    let bin = if u >= 0.6 {
        7
    } else if u >= 0.4 {
        6
    } else if u >= 0.2 {
        5
    } else if u >= 0.0 {
        4
    } else if u >= -0.2 {
        3
    } else if u >= -0.4 {
        2
    } else if u >= -0.6 {
        1
    } else {
        0
    };
    bl.f1[bin] += f1;
    bl.f2[bin] += f2;
    bl.m1[bin] += m1;
    bl.m2[bin] += m2;
}

impl World {
    pub fn touch(&mut self, a: usize, b: usize, old: Option<usize>, m: &Manifold) {
        let old = old.map(|idx| &self.touches[idx]);
        let (p, q) = (&self.bodies[a], &self.bodies[b]);
        let (ma, mb) = (&self.mass[a], &self.mass[b]);
        let mut c = ContactRow {
            a,
            b,
            first: self.points.len(),
            count: m.count,
            normal: m.normal,
            per_a: ma.per_mass,
            per_b: mb.per_mass,
            friction: (p.friction * q.friction).sqrt(),
            bounce: most(p.bounce, q.bounce),
            axis: m.axis,
            ..ContactRow::default()
        };
        let share = 1.0 / m.count as f32;
        let (mut middle_a, mut middle_b) = (Vec3::default(), Vec3::default());
        for i in 0..m.count {
            let point = m.points[i];
            c.place[i] = q.axes.to_local(point.from_b);
            let mut impulse = 0.0;
            let mut best = SAME_PLACE;
            if let Some(old) = old {
                for k in 0..old.count {
                    let off = old.place[k] - c.place[i];
                    if off.dot(off) < best {
                        best = off.dot(off);
                        impulse = old.push[k];
                    }
                }
            }
            let r = make_row(m.normal, point.from_a, point.from_b, ma, mb, impulse);
            let sp = speed(&r, m.normal, &self.motion[a], &self.motion[b]);
            self.points.push(PointRow { row: r, gap: point.gap, speed: sp, total: 0.0 });
            middle_a = middle_a + point.from_a * share;
            middle_b = middle_b + point.from_b * share;
        }
        c.side[0] = m.normal.cross(if m.normal.y * m.normal.y > 0.5 { v3(1.0, 0.0, 0.0) } else { v3(0.0, 1.0, 0.0) }).unit();
        c.side[1] = c.side[0].cross(m.normal);
        for i in 0..2 {
            c.slide[i] = make_row(c.side[i], middle_a, middle_b, ma, mb, old.map_or(0.0, |o| o.slide[i]));
        }
        c.lever = 0.0;
        for i in 0..m.count {
            c.lever += length(m.points[i].from_a - middle_a) * share;
        }
        c.twist_a = ma.per_inertia * m.normal;
        c.twist_b = mb.per_inertia * m.normal;
        c.twist_mass = 1.0 / (m.normal.dot(c.twist_a) + m.normal.dot(c.twist_b));
        c.twist = old.map_or(0.0, |o| o.twist);
        self.contacts.push(c);
    }

    fn prepare_joints(&mut self) {
        let (strong, weak, limp) = (softness(75.0, 4.0), softness(35.0, 4.0), softness(1.0, 2.0));
        self.rows.clear();
        for (i, j) in self.joints.iter().enumerate() {
            if !self.bodies[j.b].awake {
                continue;
            }
            let (a, b) = (&self.bodies[j.a], &self.bodies[j.b]);
            let (ma, mb) = (&self.mass[j.a], &self.mass[j.b]);
            let (from_a, from_b) = (a.axes.mul_vec(j.at_a), b.axes.mul_vec(j.at_b));
            let off = mul_quat(b.turn, reversed(mul_quat(a.turn, j.rest)));
            let side = if off.w < 0.0 { -2.0 } else { 2.0 };
            let per_mass = ma.per_mass + mb.per_mass;
            let tilt = v3(off.x * side, off.y * side, off.z * side);
            let per_turn = ma.per_inertia + mb.per_inertia;
            let hold = if j.damage > 0.0 {
                let base_hz = if j.force < 10000.0 { 35.0 } else { 75.0 };
                softness(base_hz * (1.0 - 0.25 * j.damage), 4.0)
            } else if j.force < 10000.0 {
                weak
            } else {
                strong
            };
            let mut r = JointRow {
                a: j.a,
                b: j.b,
                joint: i,
                from_a,
                from_b,
                gap: (b.at + from_b) - (a.at + from_a),
                tilt,
                push_mass: inverse(
                    Sym3 { xx: per_mass, yy: per_mass, zz: per_mass, xy: 0.0, xz: 0.0, yz: 0.0 }
                        + at_arm(ma.per_inertia, from_a)
                        + at_arm(mb.per_inertia, from_b),
                ),
                twist_mass: inverse(per_turn),
                hold,
                spring: if j.limp {
                    limp
                } else if j.turn > 0.0 {
                    softness(j.turn, 2.0)
                } else {
                    hold
                },
                springy: j.limp || j.turn > 0.0,
                limp: j.limp,
                push: j.push,
                twist: j.twist,
                push_total: Vec3::default(),
                twist_total: Vec3::default(),
                ..JointRow::default()
            };
            if j.limp {
                let size = length(tilt);
                r.axis = if size > 0.0 { tilt * (1.0 / size) } else { v3(1.0, 0.0, 0.0) };
                r.room = j.bend - size;
                r.stop_mass = 1.0 / r.axis.dot(per_turn * r.axis);
                r.stop = j.stop;
            }
            self.rows.push(r);
        }
    }

    pub fn solve(&mut self) {
        self.prepare_joints();
        self.shift.fill(Shift::default());
        self.shift.resize(self.bodies.len(), Shift::default());
        for _ in 0..SUBSTEPS {
            for &k in &self.awake_list {
                let m = &mut self.motion[k];
                m.v = m.v * (1.0 / (1.0 + DRAG * SUB));
                m.w = m.w * (1.0 / (1.0 + SPIN_DRAG * SUB));
                m.v.y -= GRAVITY * SUB;
                let spin = m.w.dot(m.w);
                if spin > MOST_SPIN * MOST_SPIN {
                    m.w = m.w * (MOST_SPIN / spin.sqrt());
                }
            }
            self.warm_start();
            self.solve_joints(true);
            self.solve_contacts(true);
            for &k in &self.awake_list {
                self.shift[k].r#move = self.shift[k].r#move + self.motion[k].v * SUB;
                self.shift[k].turn = self.shift[k].turn + self.motion[k].w * SUB;
            }
            self.solve_joints(false);
            self.solve_contacts(false);
            for p in &mut self.points {
                p.total += p.row.impulse;
            }
            for r in &mut self.rows {
                r.push_total = r.push_total + r.push;
                r.twist_total = r.twist_total + r.twist;
            }
        }
        self.bounce();
    }

    fn warm_start(&mut self) {
        let (mass, motion, points) = (&self.mass[..], &mut self.motion[..], &self.points[..]);
        for r in &self.rows {
            debug_assert!(r.a != r.b);
            let (ma, mb) = (mass[r.a], mass[r.b]);
            let (mut a, mut b) = (motion[r.a], motion[r.b]);
            let twist = if r.limp { r.twist - r.axis * r.stop } else { r.twist };
            a.v = a.v - r.push * ma.per_mass;
            a.w = a.w - ma.per_inertia * (r.from_a.cross(r.push) + twist);
            b.v = b.v + r.push * mb.per_mass;
            b.w = b.w + mb.per_inertia * (r.from_b.cross(r.push) + twist);
            motion[r.a] = a;
            motion[r.b] = b;
        }
        for c in &self.contacts {
            debug_assert!(c.a != c.b);
            let (mut a, mut b) = (motion[c.a], motion[c.b]);
            for p in &points[c.first..c.first + c.count] {
                push(&p.row, c.normal, p.row.impulse, c, &mut a, &mut b);
            }
            for i in 0..2 {
                push(&c.slide[i], c.side[i], c.slide[i].impulse, c, &mut a, &mut b);
            }
            a.w = a.w - c.twist_a * c.twist;
            b.w = b.w + c.twist_b * c.twist;
            motion[c.a] = a;
            motion[c.b] = b;
        }
    }

    fn solve_joints(&mut self, biased: bool) {
        let rigid = Softness::default();
        let (mass, shift, motion) = (&self.mass[..], &self.shift[..], &mut self.motion[..]);
        let n = motion.len();
        assert!(mass.len() >= n && shift.len() >= n);
        for r in &mut self.rows {
            let (ra, rb) = (r.a, r.b);
            debug_assert!(ra != rb);
            let (mut a, mut b) = (motion[ra], motion[rb]);
            let (ma, mb) = (mass[ra], mass[rb]);
            let (sa, sb) = (shift[ra], shift[rb]);
            let turned_by = sb.turn - sa.turn;
            {
                let s = if r.springy || biased { r.spring } else { rigid };
                let off = r.tilt + turned_by;
                let p = r.twist_mass * (b.w - a.w + off * s.bias) * -s.mass - r.twist * s.impulse;
                r.twist = r.twist + p;
                a.w = a.w - ma.per_inertia * p;
                b.w = b.w + mb.per_inertia * p;
            }
            if r.limp {
                let (room, closing) = (r.room - r.axis.dot(turned_by), r.axis.dot(b.w - a.w));
                let (bias, mass, give) = if room > 0.0 {
                    (room * PER_SUB, 1.0, 0.0)
                } else if biased {
                    (r.hold.mass * room * r.hold.bias, r.hold.mass, r.hold.impulse)
                } else {
                    (0.0, 1.0, 0.0)
                };
                let p = most(r.stop + r.stop_mass * (mass * closing - bias) - give * r.stop, 0.0) - r.stop;
                r.stop += p;
                a.w = a.w + ma.per_inertia * (r.axis * p);
                b.w = b.w - mb.per_inertia * (r.axis * p);
            }
            let s = if biased { r.hold } else { rigid };
            let gap = r.gap + (sb.r#move + sb.turn.cross(r.from_b)) - (sa.r#move + sa.turn.cross(r.from_a));
            let rate = (b.v + b.w.cross(r.from_b)) - (a.v + a.w.cross(r.from_a));
            let p = r.push_mass * (rate + gap * s.bias) * -s.mass - r.push * s.impulse;
            r.push = r.push + p;
            a.v = a.v - p * ma.per_mass;
            a.w = a.w - ma.per_inertia * r.from_a.cross(p);
            b.v = b.v + p * mb.per_mass;
            b.w = b.w + mb.per_inertia * r.from_b.cross(p);
            motion[ra] = a;
            motion[rb] = b;
        }
    }

    fn solve_contacts(&mut self, biased: bool) {
        let contact = softness(60.0, 5.0);
        let (shift, motion, points) = (&self.shift[..], &mut self.motion[..], &mut self.points[..]);
        for c in &mut self.contacts {
            debug_assert!(c.a != c.b);
            let (sa, sb) = (shift[c.a], shift[c.b]);
            let (mut a, mut b) = (motion[c.a], motion[c.b]);
            let ndmove = c.normal.dot(sb.r#move - sa.r#move);
            let mut pressed = 0.0;
            for p in &mut points[c.first..c.first + c.count] {
                let gap = p.gap + ndmove + sb.turn.dot(p.row.arm_b) - sa.turn.dot(p.row.arm_a);
                let (mut bias, mut mass, mut give) = (0.0, 1.0, 0.0);
                if gap > 0.0 {
                    bias = gap * PER_SUB;
                } else if biased {
                    bias = most(contact.mass * least(gap + 0.001, 0.0) * contact.bias, -PUSH_OUT);
                    mass = contact.mass;
                    give = contact.impulse;
                }
                let before = p.row.impulse;
                let wanted = before - p.row.mass * (mass * speed(&p.row, c.normal, &a, &b) + bias) - give * before;
                p.row.impulse = most(wanted, 0.0);
                push(&p.row, c.normal, p.row.impulse - before, c, &mut a, &mut b);
                pressed += p.row.impulse;
            }
            let grip = c.friction * pressed;
            {
                let (before, limit) = (c.twist, grip * c.lever);
                c.twist = least(most(before - c.twist_mass * c.normal.dot(b.w - a.w), -limit), limit);
                a.w = a.w - c.twist_a * (c.twist - before);
                b.w = b.w + c.twist_b * (c.twist - before);
            }
            let before = [c.slide[0].impulse, c.slide[1].impulse];
            let wanted = [
                before[0] - c.slide[0].mass * speed(&c.slide[0], c.side[0], &a, &b),
                before[1] - c.slide[1].mass * speed(&c.slide[1], c.side[1], &a, &b),
            ];
            let size_sq = wanted[0] * wanted[0] + wanted[1] * wanted[1];
            let scale = if size_sq > grip * grip { grip / size_sq.sqrt() } else { 1.0 };
            for i in 0..2 {
                c.slide[i].impulse = wanted[i] * scale;
                push(&c.slide[i], c.side[i], c.slide[i].impulse - before[i], c, &mut a, &mut b);
            }
            motion[c.a] = a;
            motion[c.b] = b;
        }
    }

    fn bounce(&mut self) {
        let (motion, points) = (&mut self.motion[..], &mut self.points[..]);
        for c in &self.contacts {
            if c.bounce == 0.0 {
                continue;
            }
            debug_assert!(c.a != c.b);
            let (mut a, mut b) = (motion[c.a], motion[c.b]);
            for p in &mut points[c.first..c.first + c.count] {
                if p.speed > -BOUNCE_SPEED || p.total == 0.0 {
                    continue;
                }
                let before = p.row.impulse;
                p.row.impulse = most(before - p.row.mass * (speed(&p.row, c.normal, &a, &b) + c.bounce * p.speed), 0.0);
                push(&p.row, c.normal, p.row.impulse - before, c, &mut a, &mut b);
                p.total += p.row.impulse - before;
            }
            motion[c.a] = a;
            motion[c.b] = b;
        }
    }

    pub fn finish(&mut self) {
        for &i in &self.awake_list {
            let b = &mut self.bodies[i];
            b.load = 0.0;
            b.strain = 0.0;
            b.face_load = [0.0; 6];
            b.face_strain = [0.0; 6];
            b.peak_force = 0.0;
            b.peak_along = 0.0;
            b.bend_stress = 0.0;
            b.bend_along = 0.0;
            b.joint_damage = 0.0;
            if is_beam(b) {
                self.beam_loads[i] = BeamLoad::default();
            }
        }
        self.touches.clear();
        let points = &self.points[..];
        for c in &self.contacts {
            let mut t = Touch {
                a: c.a,
                b: c.b,
                count: c.count,
                axis: c.axis,
                place: [Vec3::default(); 4],
                push: [0.0; 4],
                slide: [c.slide[0].impulse, c.slide[1].impulse],
                twist: c.twist,
            };
            let (mut pressed, mut fastest) = (0.0, 0.0);
            let share = 1.0 / c.count as f32;
            let mut mid_b = Vec3::default();
            let mut hardest = 0;
            let pts = &points[c.first..c.first + c.count];
            for (i, p) in pts.iter().enumerate() {
                t.place[i] = c.place[i];
                t.push[i] = p.row.impulse;
                pressed += p.total;
                mid_b = mid_b + c.place[i] * share;
                if p.total > 0.0 && p.speed < fastest {
                    fastest = p.speed;
                    hardest = i;
                }
            }
            self.touches.push(t);
            let force = pressed * (1.0 / STEP);
            let (b_at, b_axes) = (self.bodies[c.b].at, self.bodies[c.b].axes);
            let mid_w = b_at + b_axes.mul_vec(mid_b);
            if fastest < -BOUNCE_SPEED {
                self.meetings.push(Meeting { place: b_at + b_axes.mul_vec(c.place[hardest]), speed: -fastest, a: c.a, b: c.b });
            }
            self.bodies[c.a].load += pressed * (0.5 / STEP);
            self.bodies[c.b].load += pressed * (0.5 / STEP);
            let f_world = c.normal * force;
            if c.a > 0 {
                let lp_a = self.bodies[c.a].axes.to_local(mid_w - self.bodies[c.a].at);
                deposit_face_load(&mut self.bodies[c.a], c.normal, lp_a, force);
                add_beam_load(&self.bodies[c.a], &mut self.beam_loads[c.a], -f_world, Vec3::default(), lp_a);
            }
            deposit_face_load(&mut self.bodies[c.b], -c.normal, mid_b, force);
            add_beam_load(&self.bodies[c.b], &mut self.beam_loads[c.b], f_world, Vec3::default(), mid_b);
            for idx in [c.a, c.b] {
                if !self.bodies[idx].ball {
                    continue;
                }
                let w = &mut self.motion[idx].w;
                let (spin, slower) = (length(*w), ROLLING * self.bodies[idx].half.x * pressed * self.bodies[idx].per_inertia.x);
                *w = if spin > slower { *w * ((spin - slower) / spin) } else { Vec3::default() };
            }
        }
        for idx in 0..self.awake_list.len() {
            let i = self.awake_list[idx];
            let b = &mut self.bodies[i];
            let half = self.shift[i].turn * 0.5;
            let more = mul_quat(Quat { x: half.x, y: half.y, z: half.z, w: 0.0 }, b.turn);
            b.at = b.at + self.shift[i].r#move;
            b.turn = unit_quat(Quat { x: b.turn.x + more.x, y: b.turn.y + more.y, z: b.turn.z + more.z, w: b.turn.w + more.w });
            let w = abs_v(b.axes.to_local(self.shift[i].turn));
            let arc = v3(w.y * b.half.z + w.z * b.half.y, w.z * b.half.x + w.x * b.half.z, w.x * b.half.y + w.y * b.half.x);
            let moved = length(self.shift[i].r#move) + length(arc);
            let vw = abs_v(b.axes.to_local(self.motion[i].w));
            let varc = v3(vw.y * b.half.z + vw.z * b.half.y, vw.z * b.half.x + vw.x * b.half.z, vw.x * b.half.y + vw.y * b.half.x);
            let sp = length(self.motion[i].v) + length(varc);
            b.still = if most(sp, 0.5 * moved * (1.0 / STEP)) > STILL_SPEED { 0.0 } else { b.still + STEP };
            self.refresh(i);
        }
        self.grid_fresh = false;
    }

    pub fn check_joints(&mut self) {
        self.limp.clear();
        let mut lost = false;
        for r in &self.rows {
            let (ja, jb, at_a, at_b) = {
                let j = &mut self.joints[r.joint];
                j.push = r.push;
                j.twist = r.twist;
                j.stop = r.stop;
                (j.a, j.b, j.at_a, j.at_b)
            };
            let f_avg = r.push_total * (1.0 / STEP);
            let tau_avg = r.twist_total * (1.0 / STEP);
            if ja > 0 {
                add_beam_load(&self.bodies[ja], &mut self.beam_loads[ja], -f_avg, -tau_avg, at_a);
            }
            add_beam_load(&self.bodies[jb], &mut self.beam_loads[jb], f_avg, tau_avg, at_b);

            let j = &mut self.joints[r.joint];
            let f = r.push * PER_SUB;
            let tau = r.twist * PER_SUB;
            let b_axes = self.bodies[j.b].axes;
            let n = b_axes.mul_vec(j.normal_b);
            let f_n = f.dot(n);
            let compression = most(f_n, 0.0);
            let tension = most(-f_n, 0.0);
            let shear = length(f - n * f_n);
            let torque_mag = length(tau);
            let force_limit = if j.limp { j.force * LIMP_FORCE } else { j.force };
            let health = if j.limp { 1.0 } else { most(1.0 - j.damage, 0.05) };
            let f_cap = force_limit * health;
            let bn = if j.normal_b.x.abs() > 0.5 {
                0
            } else if j.normal_b.y.abs() > 0.5 {
                1
            } else {
                2
            };
            let tau_b = b_axes.to_local(tau);
            let p1 = axis_get(tau_b, (bn + 1) % 3) / j.arm2;
            let p2 = axis_get(tau_b, (bn + 2) % 3) / j.arm1;
            let pry_force = (p1 * p1 + p2 * p2).sqrt();
            let pry_tension = if j.limp { 0.0 } else { most(pry_force - compression, 0.0) };
            let tension_r = (tension + pry_tension) / f_cap;
            let shear_cap = f_cap * 0.70 + 0.65 * compression;
            let shear_r = shear / shear_cap;
            let comp_r = compression / (f_cap * 2.5);
            let bend_r = if j.limp { 0.0 } else { torque_mag / (j.torque * health + compression * least(j.arm1, j.arm2)) };
            let mut part = most(most(tension_r, shear_r), most(comp_r, bend_r));
            if self.held {
                part = least(part, 1.0);
            } else {
                let mut broke = part >= 1.0;
                if !broke && j.figure < 0 && part > 0.70 {
                    j.damage = least(j.damage + (part - 0.70) * 0.8, 1.0);
                    if j.damage >= 1.0 {
                        broke = true;
                    }
                }
                if broke {
                    if j.figure >= 0 && !j.limp {
                        self.limp.push(j.figure);
                    } else {
                        let b = &self.bodies[j.b];
                        self.snapped_at = b.at + b.axes.mul_vec(j.at_b);
                        self.snapped += 1;
                        self.broken += 1;
                        j.force = 0.0;
                        lost = true;
                        continue;
                    }
                }
            }
            let dmg = j.damage;
            if j.a > 0 {
                deposit_face_strain(&mut self.bodies[j.a], j.at_a, part, dmg);
            }
            deposit_face_strain(&mut self.bodies[j.b], j.at_b, part, dmg);
        }
        const STATIONS: [f32; 7] = [-0.6, -0.4, -0.2, 0.0, 0.2, 0.4, 0.6];
        for &i in &self.awake_list {
            let b = &mut self.bodies[i];
            if !b.live || b.ball || b.strength <= 0.0 {
                continue;
            }
            if is_beam(b) {
                let bl = &self.beam_loads[i];
                let la = long_axis(b.half);
                let t1 = (la + 1) % 3;
                let t2 = (la + 2) % 3;
                let h = axis_get(b.half, la);
                let (mut f1_tot, mut f2_tot, mut t1_tot, mut t2_tot) = (0.0_f32, 0.0_f32, 0.0_f32, 0.0_f32);
                for k in 0..8 {
                    f1_tot += bl.f1[k];
                    f2_tot += bl.f2[k];
                    t1_tot += bl.m1[k];
                    t2_tot += bl.m2[k];
                }
                let h1 = most(axis_get(b.half, t1), 0.08);
                let h2 = most(axis_get(b.half, t2), 0.08);
                let inv_m1 = 1.0 / (0.65 * b.strength * h1);
                let inv_m2 = 1.0 / (0.65 * b.strength * h2);
                let v_cap = 0.75 * b.strength;
                let inv_v2 = 1.0 / (v_cap * v_cap);
                let (mut f1_pre, mut f2_pre, mut m1_pre, mut m2_pre) = (0.0_f32, 0.0_f32, 0.0_f32, 0.0_f32);
                let (mut best_r2, mut best_s) = (0.0_f32, 0.0_f32);
                for (k, &s) in STATIONS.iter().enumerate() {
                    f1_pre += bl.f1[k];
                    f2_pre += bl.f2[k];
                    m1_pre += bl.m1[k];
                    m2_pre += bl.m2[k];
                    let op = 1.0 + s;
                    let op2 = op * op;
                    let half_op = 0.5 * op;
                    let q_f = 0.25 * h * op2;
                    let q_t = 0.25 * op2 * (2.0 - s);
                    let v1 = f1_pre - half_op * f1_tot;
                    let v2 = f2_pre - half_op * f2_tot;
                    let mm1 = (m1_pre - s * h * f1_pre) + q_f * f1_tot - q_t * t1_tot;
                    let mm2 = (m2_pre - s * h * f2_pre) + q_f * f2_tot - q_t * t2_tot;
                    let bm1 = mm1 * inv_m1;
                    let bm2 = mm2 * inv_m2;
                    let r2 = most(bm1 * bm1 + bm2 * bm2, (v1 * v1 + v2 * v2) * inv_v2);
                    if r2 > best_r2 {
                        best_r2 = r2;
                        best_s = s;
                    }
                }
                b.bend_stress = best_r2.sqrt();
                b.bend_along = best_s;
            }
            if !self.held {
                let health = most(1.0 - b.fatigue, 0.05);
                let eff_crush = (b.load / b.strength) / health;
                let eff_flex = b.bend_stress / health;
                let peak = most(eff_crush, eff_flex);
                if peak > 0.70 && peak < 1.0 {
                    b.fatigue = least(b.fatigue + (peak - 0.70) * 0.6, 1.0);
                }
            }
        }
        if lost {
            self.joints.retain(|j| j.force != 0.0);
            self.links_fresh = false;
        }
        if !self.limp.is_empty() {
            for j in &mut self.joints {
                if j.figure >= 0 && self.limp.contains(&j.figure) {
                    j.limp = true;
                }
            }
        }
    }
}
