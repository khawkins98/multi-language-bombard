//! Places a level's parts. The rules never look at the level again once it is built.

use crate::phys::{self, Hold, Slot};
use crate::rules::{Dummy, Game, Material};
use math::{Quat, Vec3, atan2, cos, sin, v3};

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Cottage,
    Footbridge,
    Watchtower,
    Siege,
    SmallManor,
    Manor,
    GreatManor,
    RomanFort,
    SquareKeep,
    RoundCastle,
    StarFort,
}

const FRAME: Hold = Hold { force: 60000.0, torque: 12000.0, turn: 0.0 };
/// Holds just as hard, but can turn a little: walls sink more than posts do, and would bend a stiff floor until it broke.
const PIN: Hold = Hold { turn: 2.0, ..FRAME };
/// Holds a board at both ends, but not one that sticks out: long boards levering on one beam shake it apart.
const NAIL: Hold = Hold { force: 9000.0, torque: 400.0, turn: 2.0 };
/// Beams carry the walls above, up to three storeys of them.
const BEAM: Hold = Hold { force: 150000.0, torque: 30000.0, turn: 0.0 };
const MORTAR: Hold = Hold { force: 90000.0, torque: 9000.0, turn: 0.0 };
const PUTTY: Hold = Hold { force: 3000.0, torque: 600.0, turn: 0.0 };
const LIMB: Hold = Hold { force: 5000.0, torque: 250.0, turn: 0.0 };

impl Level {
    pub fn from_index(i: i32) -> Level {
        match i {
            0 => Level::Cottage,
            1 => Level::Footbridge,
            2 => Level::Watchtower,
            4 => Level::SmallManor,
            5 => Level::Manor,
            6 => Level::GreatManor,
            7 => Level::RomanFort,
            8 => Level::SquareKeep,
            9 => Level::RoundCastle,
            10 => Level::StarFort,
            _ => Level::Siege,
        }
    }

    pub fn shots(self) -> u32 {
        match self {
            Level::Cottage | Level::Watchtower => 3,
            Level::Footbridge => 2,
            Level::SmallManor => 6,
            Level::Siege | Level::Manor => 8,
            Level::GreatManor => 12,
            Level::RomanFort => 10,
            Level::SquareKeep => 6,
            Level::RoundCastle => 8,
            Level::StarFort => 12,
        }
    }

    pub fn build(self, game: &mut Game) {
        match self {
            Level::Cottage => cottage(game, 0.0, 0.0),
            Level::Footbridge => bridge(game, 0.0, -2.0, 5),
            Level::Watchtower => tower(game, 0.0, 0.0, 20),
            Level::Siege => {
                tower(game, -7.0, 0.0, 20);
                bridge(game, 9.0, -2.0, 5);
                tower(game, -14.0, -8.0, 20);
                tower(game, -1.0, -12.0, 20);
                tower(game, 7.0, -14.0, 20);
                tower(game, -21.0, 0.0, 20);
            }
            Level::SmallManor => manor(game, 4, 2, 2, 6),
            Level::Manor => manor(game, 6, 3, 3, 12),
            Level::GreatManor => manor(game, 8, 4, 4, 20),
            Level::RomanFort | Level::SquareKeep | Level::RoundCastle | Level::StarFort => fort(game, self),
        }
    }
}

fn timber(g: &mut Game, at: Vec3, half: Vec3) -> Slot {
    g.add_part(at, half, Material::Timber)
}

fn join(a: Slot, b: Slot, at: Vec3) {
    phys::weld(Some(a), b, at, FRAME);
}

fn pin(a: Slot, b: Slot, at: Vec3) {
    phys::weld(Some(a), b, at, PIN);
}

fn nail(a: Slot, b: Slot, at: Vec3) {
    phys::weld(Some(a), b, at, NAIL);
}

/// A post in two halves, so it can snap in the middle. Answers the upper half.
fn post(g: &mut Game, x: f32, z: f32, h: f32, r: f32) -> Slot {
    let low = timber(g, v3(x, h * 0.25, z), v3(r, h * 0.25, r));
    let high = timber(g, v3(x, h * 0.75, z), v3(r, h * 0.25, r));
    phys::weld(None, low, v3(x, 0.0, z), FRAME);
    join(low, high, v3(x, h * 0.5, z));
    high
}

/// A 4.5 m square tower. Each row turns the corner the other way, so the blocks interlock.
fn tower(g: &mut Game, x: f32, z: f32, rows: u32) {
    let (along_x, along_z) = (v3(0.5, 0.25, 0.25), v3(0.25, 0.25, 0.5));
    for r in 0..rows {
        let y = 0.25 + r as f32 * 0.5;
        let shift = if r % 2 == 1 { 0.5 } else { 0.0 };
        // The nine-course gate towers have two brick bands and a crenellated top.
        let material = if rows == 9 && (r == 2 || r == 6) { Material::Brick } else { Material::Stone };
        for i in 0..4 {
            if rows == 9 && r == 8 && i % 2 == 1 { continue; }
            let a = -1.75 + i as f32 + shift;
            g.add_part(v3(x + a, y, z - 2.0), along_x, material);
            g.add_part(v3(x + 2.0, y, z + a), along_z, material);
            g.add_part(v3(x - a, y, z + 2.0), along_x, material);
            g.add_part(v3(x - 2.0, y, z - a), along_z, material);
        }
    }
}

/// A timber trestle bridge along x: 4 m spans, 5 m high, with an 800 kg cart in the middle.
fn bridge(g: &mut Game, x: f32, z: f32, spans: u32) {
    let (h, r) = (5.0, 0.15);
    let x0 = x - spans as f32 * 2.0;
    let mut last: [Option<Slot>; 2] = [None; 2];
    for i in 0..=spans {
        let px = x0 + i as f32 * 4.0;
        let tops = [post(g, px, z - 1.0, h, r), post(g, px, z + 1.0, h, r)];
        let brace = timber(g, v3(px, 3.1, z), v3(0.09, r, 1.0 - r));
        join(brace, tops[0], v3(px, 3.1, z - 1.0 + r));
        join(brace, tops[1], v3(px, 3.1, z + 1.0 - r));
        for (top, (last, bz)) in tops.into_iter().zip(last.iter_mut().zip([z - 1.0, z + 1.0])) {
            if i == spans {
                if let Some(last) = *last {
                    join(last, top, v3(px, h, bz));
                }
                continue;
            }
            let near = timber(g, v3(px + 1.0, h + r, bz), v3(1.0, r, r));
            join(top, near, v3(px, h, bz));
            if let Some(last) = *last {
                join(last, near, v3(px, h + r, bz));
            }
            let far = timber(g, v3(px + 3.0, h + r, bz), v3(1.0, r, r));
            join(near, far, v3(px + 2.0, h + r, bz));
            *last = Some(far);
        }
    }
    for i in 0..spans * 8 {
        timber(g, v3(x0 + 0.25 + i as f32 * 0.5, h + 2.0 * r + 0.05, z), v3(0.24, 0.05, 1.2));
    }
    g.add_part(v3(x, h + 2.0 * r + 0.6, z), v3(1.0, 0.5, 0.6), Material::Cart);
}

/// A one-storey timber cottage, 5 m by 4 m, with boarded walls and a pitched roof.
fn cottage(g: &mut Game, x: f32, z: f32) {
    let (h, r, rise) = (2.6, 0.12, 1.4);
    let eave = h + 2.0 * r;
    let mut posts = [[0; 3]; 2];
    let mut beams = [[0; 2]; 2];
    let mut ridge = [0; 2];
    for side in 0..2 {
        let wz = if side == 0 { z - 2.0 } else { z + 2.0 };
        for (i, slot) in posts[side].iter_mut().enumerate() {
            *slot = post(g, x - 2.5 + i as f32 * 2.5, wz, h, r);
        }
        for i in 0..2 {
            let bx = x - 1.25 + i as f32 * 2.5;
            let (left, right) = (posts[side][i], posts[side][i + 1]);
            let beam = timber(g, v3(bx, h + r, wz), v3(1.25, r, r));
            join(left, beam, v3(bx - 1.25, h, wz));
            join(right, beam, v3(bx + 1.25, h, wz));
            beams[side][i] = beam;
            // The front wall, nearest the cannon, leaves a doorway on the left.
            let first_board = if side == 1 && i == 0 { 8 } else { 0 };
            for b in first_board..10 {
                let y = 0.13 + b as f32 * 0.255;
                let board = timber(g, v3(bx, y, wz), v3(1.12, 0.12, 0.03));
                nail(left, board, v3(bx - 1.12, y, wz));
                nail(right, board, v3(bx + 1.12, y, wz));
            }
        }
    }
    for end in 0..3 {
        let ex = x - 2.5 + end as f32 * 2.5;
        let tie = timber(g, v3(ex, h + r, z), v3(r, r, 1.88));
        join(posts[0][end], tie, v3(ex, h, z - 1.88));
        join(posts[1][end], tie, v3(ex, h, z + 1.88));
        let king = timber(g, v3(ex, eave + rise * 0.5 - 0.1, z), v3(0.08, rise * 0.5 - 0.1, 0.08));
        join(tie, king, v3(ex, eave, z));
        if end > 0 {
            let beam = timber(g, v3(ex - 1.25, eave + rise - 0.1, z), v3(1.25, 0.1, 0.1));
            join(king, beam, v3(ex, eave + rise - 0.2, z));
            ridge[end - 1] = beam;
        }
    }
    join(ridge[0], ridge[1], v3(x, eave + rise - 0.1, z));
    let slope = atan2(rise, 2.0);
    let (run, drop) = (cos(slope) * 1.3, sin(slope) * 1.3);
    for i in 0..10 {
        let bx = x - 2.25 + i as f32 * 0.5;
        let half = if i < 5 { 0 } else { 1 };
        for (side, s) in [-1.0, 1.0].into_iter().enumerate() {
            let at = v3(bx, eave + rise + 0.09 - drop, z + s * run);
            let turn = Quat { x: sin(s * slope * 0.5), y: 0.0, z: 0.0, w: cos(slope * 0.5) };
            let board = g.add_turned_part(at, turn, v3(0.24, 0.03, 1.25), Material::Timber);
            nail(ridge[half], board, v3(bx, eave + rise, z));
            nail(beams[side][half], board, v3(bx, eave, z + s * 2.0));
        }
    }
}

// -------------------------------------------------------------------- the manor

/// Metres along the wall, and between floors.
const BAY: f32 = 3.0;
/// Half a brick.
const COLUMN: f32 = 0.3;
/// Half the thickness of a wall.
const WALL: f32 = 0.15;
const BAY_COLUMNS: usize = 10;

/// What the next course of a column stands on.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Under {
    Nothing,
    Ground,
    Part(Slot),
}

enum Gap {
    None,
    Opening,
    Lintel,
}

/// One side of the building.
struct Wall {
    from: Vec3,
    along_x: bool,
    /// The bay with a door on the ground floor.
    door: Option<usize>,
    /// What is now on top of each column.
    top: Vec<Under>,
}

impl Wall {
    fn new(from: Vec3, along_x: bool, columns: usize, door: Option<usize>) -> Wall {
        Wall { from, along_x, door, top: vec![Under::Ground; columns] }
    }

    fn at(&self, along: f32, y: f32) -> Vec3 {
        if self.along_x { v3(self.from.x + along, y, self.from.z) } else { v3(self.from.x, y, self.from.z + along) }
    }

    fn size(&self, along: f32, up: f32, across: f32) -> Vec3 {
        if self.along_x { v3(along, up, across) } else { v3(across, up, along) }
    }

    /// The beam along the top of a finished storey.
    fn beam(&self, column: usize) -> Slot {
        match self.top[column] {
            Under::Part(slot) => slot,
            Under::Nothing | Under::Ground => unreachable!("every storey ends with a beam"),
        }
    }

    /// What belongs at a column of a course: windows from courses 3 to 6, a door up to course 5, and a beam over each.
    fn gap_at(&self, column: usize, course: usize, ground_floor: bool) -> Gap {
        let along = column % BAY_COLUMNS;
        let door = ground_floor && self.door == Some(column / BAY_COLUMNS);
        let (first, beam) = if door { (0, 6) } else { (3, 7) };
        if (first..beam).contains(&course) && (3..7).contains(&along) {
            Gap::Opening
        } else if course == beam && (2..8).contains(&along) {
            Gap::Lintel
        } else {
            Gap::None
        }
    }

    /// Lays a part across some columns and fixes it to everything under it.
    #[allow(clippy::too_many_arguments)]
    fn lay(&mut self, g: &mut Game, first: usize, columns: usize, y: f32, up: f32, across: f32, material: Material, hold: Hold) {
        let half = columns as f32 * COLUMN * 0.5;
        let slot = g.add_part(self.at(first as f32 * COLUMN + half, y), self.size(half - 0.005, up, across), material);
        let mut last = Under::Nothing;
        for c in first..first + columns {
            let below = std::mem::replace(&mut self.top[c], Under::Part(slot));
            let at = self.at((c as f32 + 0.5) * COLUMN, y - up);
            match below {
                Under::Nothing => {}
                _ if below == last => {}
                Under::Ground => phys::weld(None, slot, at, hold),
                Under::Part(under) => phys::weld(Some(under), slot, at, hold),
            }
            last = below;
        }
    }

    /// One storey of brick with its windows and door, then a timber beam all along the top.
    fn raise(&mut self, g: &mut Game, base: f32, ground_floor: bool) {
        for course in 0..9 {
            let y = base + (course as f32 + 0.5) * COLUMN;
            let mut c = 0;
            while c < self.top.len() {
                match self.gap_at(c, course, ground_floor) {
                    Gap::Opening => {
                        if course == 3 && matches!(self.gap_at(c, 0, ground_floor), Gap::None) {
                            for pane in [c, c + 2] {
                                self.lay(g, pane, 2, base + 0.9 + 0.57, 0.57, 0.03, Material::Glass, PUTTY);
                            }
                        }
                        // Nothing rests on glass or on an open door.
                        self.top[c..c + 4].fill(Under::Nothing);
                        c += 4;
                    }
                    Gap::Lintel => {
                        self.lay(g, c, 6, y, WALL, WALL, Material::Timber, BEAM);
                        c += 6;
                    }
                    Gap::None => {
                        // Every other course starts half a brick along.
                        let room = c + 1 < self.top.len() && matches!(self.gap_at(c + 1, course, ground_floor), Gap::None);
                        let columns = if (c + course) % 2 == 0 && room { 2 } else { 1 };
                        self.lay(g, c, columns, y, WALL, WALL, Material::Brick, MORTAR);
                        c += columns;
                    }
                }
            }
        }
        for c in (0..self.top.len()).step_by(BAY_COLUMNS) {
            let columns = BAY_COLUMNS.min(self.top.len() - c);
            self.lay(g, c, columns, base + 2.85, WALL, WALL, Material::Timber, BEAM);
        }
    }

    /// Two courses round the roof, the upper one with gaps.
    fn raise_parapet(&mut self, g: &mut Game, roof: f32) {
        for (course, step) in [(0, 2), (1, 4)] {
            for c in (0..self.top.len() - 1).step_by(step) {
                self.lay(g, c, 2, roof + (course as f32 + 0.5) * COLUMN, WALL, WALL, Material::Brick, MORTAR);
            }
        }
    }
}

/// Stiff until something hits it, then limp. Ten parts, 1.8 m tall, facing the cannon.
fn dummy(g: &mut Game, feet: Vec3) {
    let figure = g.dummies.len();
    let mut part = |x: f32, y: f32, half: Vec3| g.add_part(feet + v3(x, y, 0.0), half, Material::Dummy);
    let limb = |a: Slot, b: Slot, x: f32, y: f32, bend: f32| phys::limb(a, b, feet + v3(x, y, 0.0), LIMB, bend, figure);
    let pelvis = part(0.0, 0.95, v3(0.16, 0.085, 0.1));
    let torso = part(0.0, 1.3, v3(0.18, 0.26, 0.11));
    let head = part(0.0, 1.7, v3(0.09, 0.12, 0.1));
    limb(pelvis, torso, 0.0, 1.037, 0.6);
    limb(torso, head, 0.0, 1.57, 0.7);
    for s in [-1.0, 1.0] {
        let shin = part(s * 0.09, 0.22, v3(0.06, 0.22, 0.11));
        let thigh = part(s * 0.09, 0.655, v3(0.065, 0.205, 0.075));
        let arm = part(s * 0.245, 1.4, v3(0.05, 0.155, 0.055));
        let forearm = part(s * 0.245, 1.08, v3(0.045, 0.155, 0.05));
        limb(thigh, shin, s * 0.09, 0.445, 1.6);
        limb(pelvis, thigh, s * 0.09, 0.865, 1.4);
        limb(torso, arm, s * 0.21, 1.5, 2.0);
        limb(arm, forearm, s * 0.245, 1.24, 1.8);
    }
    g.dummies.push(Dummy::new(head));
}

/// Brick walls with glass windows, floors of boards on girders and posts, and a flat roof with a parapet.
/// The front stays at z = 2, however deep the building is.
fn manor(g: &mut Game, wide: usize, deep: usize, storeys: usize, dummies: usize) {
    let (w, d) = (wide as f32 * BAY * 0.5, deep as f32 * BAY * 0.5);
    let z = 2.0 - d;
    let (inside_x, inside_z) = (w - 2.0 * WALL, d - 2.0 * WALL);
    let (long, short) = (wide * BAY_COLUMNS, deep * BAY_COLUMNS - 2);
    // Back, front, left, right.
    let mut walls = [
        Wall::new(v3(-w, 0.0, z - d + WALL), true, long, None),
        Wall::new(v3(-w, 0.0, z + d - WALL), true, long, Some(wide / 2)),
        Wall::new(v3(-w + WALL, 0.0, z - inside_z), false, short, None),
        Wall::new(v3(w - WALL, 0.0, z - inside_z), false, short, None),
    ];
    // The girders of the floor below, by row then bay. An upper post stands on the one to its right.
    let mut girders = vec![0; wide * (deep - 1)];

    for storey in 0..storeys {
        let base = storey as f32 * BAY;
        let (beam, floor) = (base + 2.85, base + BAY);
        for wall in &mut walls {
            wall.raise(g, base, storey == 0);
        }
        let [back, front, left, right] = &walls;
        for (side, x, end) in [(left, -w + WALL, 0), (right, w - WALL, long - 1)] {
            pin(back.beam(end), side.beam(0), v3(x, beam, z - inside_z));
            pin(front.beam(end), side.beam(short - 1), v3(x, beam, z + inside_z));
        }
        for row in 1..deep {
            let gz = z - d + row as f32 * BAY;
            let column = row * BAY_COLUMNS - 1;
            let mut before = None;
            for bay in 0..wide {
                let x0 = (-w + bay as f32 * BAY).max(-inside_x);
                let x1 = (-w + (bay + 1) as f32 * BAY).min(inside_x);
                let girder = timber(g, v3((x0 + x1) * 0.5, beam, gz), v3((x1 - x0) * 0.5 - 0.005, 0.15, 0.12));
                let below = &mut girders[(row - 1) * wide + bay];
                if let Some(before) = before {
                    // Upper posts stand on the floorboards, which are 8 cm thick.
                    let foot = if storey == 0 { 0.0 } else { base + 0.08 };
                    let half = (base + 2.7 - foot) * 0.5;
                    let post = timber(g, v3(x0, foot + half, gz), v3(0.12, half, 0.12));
                    phys::weld((storey > 0).then_some(*below), post, v3(x0, base, gz), PIN);
                    pin(post, before, v3(x0, base + 2.7, gz));
                    pin(post, girder, v3(x0, base + 2.7, gz));
                } else {
                    pin(left.beam(column), girder, v3(x0, beam, gz));
                }
                if bay == wide - 1 {
                    pin(right.beam(column), girder, v3(x1, beam, gz));
                }
                *below = girder;
                before = Some(girder);
            }
        }
        let boards = (inside_x * 4.0) as usize;
        for row in 0..deep {
            let z0 = if row == 0 { z - inside_z } else { z - d + row as f32 * BAY };
            let z1 = if row == deep - 1 { z + inside_z } else { z - d + (row + 1) as f32 * BAY };
            // Each board is held to the next, and the end ones to the walls. Otherwise they slide past each other and the
            // middle of a long wall leans out.
            let middle = (z0 + z1) * 0.5;
            let side_column = ((middle - z + inside_z) / COLUMN) as usize;
            let mut last = left.beam(side_column);
            for i in 0..boards {
                let x = -inside_x + (i as f32 + 0.5) * 0.5;
                let bay = (((x + w) / BAY) as usize).min(wide - 1);
                let column = ((x + w) / COLUMN) as usize;
                let board = timber(g, v3(x, floor + 0.04, middle), v3(0.24, 0.04, (z1 - z0) * 0.5 - 0.005));
                nail(if row == 0 { back.beam(column) } else { girders[(row - 1) * wide + bay] }, board, v3(x, floor, z0));
                nail(if row == deep - 1 { front.beam(column) } else { girders[row * wide + bay] }, board, v3(x, floor, z1));
                nail(last, board, v3(x - 0.25, floor, middle));
                last = board;
            }
            nail(right.beam(side_column), last, v3(inside_x, floor, middle));
        }
    }

    let roof = storeys as f32 * BAY;
    for wall in &mut walls {
        wall.raise_parapet(g, roof);
    }

    // Some on guard between the raised bricks along the front, some on the ground, some at the windows upstairs.
    for i in 0..dummies {
        let place = i / 3 * 2;
        let along = place % wide + place / wide % 2;
        let bay = -w + (along as f32 + 0.5) * BAY;
        let feet = match i % 3 {
            0 => v3(-w + ((along * BAY_COLUMNS + 4) / 4 * 4 + 3) as f32 * COLUMN, roof + COLUMN, walls[1].from.z),
            1 => v3(bay + 0.6, 0.0, 3.2 + (i % 2) as f32),
            _ => v3(bay, BAY + 0.08, z + inside_z - 0.6),
        };
        dummy(g, feet);
    }
}

// Alternate half stones at the ends. Narrow pairs of stones leave an
// opening through two courses, with a full stone spanning it above.
fn curtain(g: &mut Game, x: f32, z: f32, angle: f32, length: f32, count: usize, rows: usize, gate: bool) {
    let width = length / (count as f32);
    let turn = Quat { x: 0.0, y: sin(angle * 0.5), z: 0.0, w: cos(angle * 0.5) };
    for r in 0..=rows {
        // Leave a three-metre passage. The lintel bears on both jambs.
        if gate && r < 6 {
            let edge = if r == 5 { 1.8 } else { 1.2 };
            let half = (length * 0.5 - edge) * 0.25;
            let y = ((r as f32) + 0.5) * 0.6;
            for k in 0..2 {
                let offset = edge + (2.0 * (k as f32) + 1.0) * half;
                g.add_part(v3(-offset, y, z), v3(half - 0.005, 0.3, 0.3), Material::Stone);
                g.add_part(v3(offset, y, z), v3(half - 0.005, 0.3, 0.3), Material::Stone);
            }
            if r == 5 {
                g.add_part(v3(0.0, y, z), v3(1.795, 0.3, 0.3), Material::Stone);
            }
            continue;
        }
        let slit = r == 3 || r == 4;
        let shift = !slit && r < rows && r % 2 == 1;
        for i in 0..count + usize::from(shift) {
            if r == rows && i % 2 == 1 { continue; }
            let mut lo = (if shift && i > 0 { i as f32 - 0.5 } else { i as f32 }) * width;
            let mut hi = (if i == count { count as f32 } else { i as f32 + if shift { 0.5 } else { 1.0 } }) * width;
            if slit && i % 2 == 1 { lo += 0.12; }
            if slit && i % 2 == 0 && i + 1 < count { hi -= 0.12; }
            let d = (lo + hi - length) * 0.5;
            g.add_turned_part(v3(x + d * cos(angle), ((r as f32) + 0.5) * 0.6, z - d * sin(angle)), turn, v3((hi - lo) * 0.5 - 0.005, 0.3, 0.3), Material::Stone);
        }
    }
}

fn turret(g: &mut Game, x: f32, z: f32) {
    for r in 0..=11 {
        for i in 0..12 {
            if r == 11 && i % 2 == 1 { continue; }
            let a = ((i as f32) + ((r % 2) as f32) * 0.5) * 0.5235988;
            g.add_turned_part(v3(x + 1.92 * sin(a), ((r as f32) + 0.5) * 0.6, z + 1.92 * cos(a)), Quat { x: 0.0, y: sin(a * 0.5), z: 0.0, w: cos(a * 0.5) }, v3(0.46, 0.3, 0.18), Material::Stone);
        }
    }
}

fn platform(g: &mut Game, canopy: bool, height: f32) {
    let mut beams = [0; 2];
    for k in 0..2 {
        let z = if k == 0 { -1.25 } else { 1.25 };
        let left = post(g, -1.75, z, 3.0, 0.15);
        let right = post(g, 1.75, z, 3.0, 0.15);
        let beam = g.add_part(v3(0.0, 3.15, z), v3(2.0, 0.15, 0.15), Material::Timber);
        join(left, beam, v3(-1.75, 3.0, z));
        join(right, beam, v3(1.75, 3.0, z));
        beams[k] = beam;
        if canopy {
            let pole = g.add_part(v3(0.0, 4.96, z), v3(0.1, 1.54, 0.1), Material::Timber);
            join(beam, pole, v3(0.0, 3.3, z));
            let sheet = g.add_part(v3(0.0, 6.54, z), v3(2.4, 0.04, 1.24), Material::Cloth);
            nail(pole, sheet, v3(0.0, 6.5, z));
        }
    }
    for i in 0..8 {
        let x = ((i as f32) - 3.5) * 0.5;
        let board = g.add_part(v3(x, 3.36, 0.0), v3(0.24, 0.06, 1.5), Material::Timber);
        nail(beams[0], board, v3(x, 3.3, -1.25));
        nail(beams[1], board, v3(x, 3.3, 1.25));
    }
    // Each timber course supports the shorter one above it. The top is flush with the deck.
    for i in 0..9 {
        let depth = 2.06 - (i as f32) * 0.2;
        g.add_part(v3(2.8, ((i as f32) + 0.5) * 0.38, depth - 1.5), v3(0.75, 0.19, depth), Material::Timber);
    }
    let mast = post(g, -1.0, -3.0, height, 0.09);
    let flag = g.add_part(v3(0.11, height - 0.7, -3.0), v3(1.0, 0.6, 0.04), Material::Cloth);
    nail(mast, flag, v3(-0.9, height - 0.7, -3.0));
}

fn fort(g: &mut Game, level: Level) {
    let side = 1.5707964;
    if level == Level::RomanFort {
        curtain(g, 0.0, -5.0, 0.0, 16.0, 16, 5, false);
        for s in [-1.0, 1.0] {
            curtain(g, s * 7.7, 0.0, side, 9.38, 10, 5, false);
            curtain(g, s * 4.8, 5.0, 0.0, 6.4, 6, 5, false);
            tower(g, s * 4.0, 7.6, 9);
        }
        platform(g, true, 8.0);
    } else if level == Level::SquareKeep {
        for s in [-1.0, 1.0] {
            curtain(g, 0.0, s * 4.0, 0.0, 10.0, 6, 13, s > 0.0);
            curtain(g, s * 4.7, 0.0, side, 7.38, 6, 13, false);
            for x in [-4.3, 4.3] {
                curtain(g, x, s * 4.61, 0.0, 1.4, 1, 15, false);
            }
        }
        platform(g, false, 11.0);
    } else if level == Level::RoundCastle {
        for s in [-1.0, 1.0] {
            curtain(g, 0.0, s * 5.0, 0.0, 9.64, 8, 7, s > 0.0);
            curtain(g, s * 7.0, 0.0, side, 5.64, 4, 7, false);
            turret(g, -7.0, s * 5.0);
            turret(g, 7.0, s * 5.0);
        }
        platform(g, false, 9.0);
    } else {
        for s in [-1.0, 1.0] {
            curtain(g, 0.0, s * 5.0, 0.0, 6.58, 4, 5, s > 0.0);
            curtain(g, s * 5.0, 0.0, side, 6.58, 4, 5, false);
            for t in [-1.0, 1.0] {
                let a = s * t * 0.4;
                curtain(g, t * 3.6, s * 5.64, side, 1.86, 2, 5, false);
                curtain(g, s * 5.64, t * 3.6, 0.0, 1.86, 2, 5, false);
                curtain(g, t * 5.98, s * 7.61, -a, 4.54, 4, 6, false);
                curtain(g, s * 7.61, t * 5.98, a - side, 4.54, 4, 6, false);
            }
        }
        platform(g, false, 7.0);
    }
}
