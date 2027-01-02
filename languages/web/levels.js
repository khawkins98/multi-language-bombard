// Level construction uses the same slot and joint order as the compiled games.
export const shotsIn = [3, 2, 3, 8, 6, 8, 12, 10, 6, 8, 12];

export function buildLevel(level, add, weld, limbJoint, dummies) {
    const FRAME_FORCE = 60000;
    const FRAME_TORQUE = 12000;
    const NAIL_FORCE = 9000;
    const NAIL_TORQUE = 400;
    const LOOSE = 2;
    const GROUND = -1;

    function join(a, b, at) { weld(a, b, at[0], at[1], at[2], FRAME_FORCE, FRAME_TORQUE, 0); }

    // Holds just as hard, but can turn a little: walls sink more than posts do, and would bend a stiff floor until it broke.
    function pin(a, b, at) { weld(a, b, at[0], at[1], at[2], FRAME_FORCE, FRAME_TORQUE, LOOSE); }

    // Nails hold a board at both ends, but not one that sticks out: long boards levering on one beam shake it apart.
    function nail(a, b, at) { weld(a, b, at[0], at[1], at[2], NAIL_FORCE, NAIL_TORQUE, LOOSE); }

    // A post in two halves, so it can snap in the middle. Returns the upper half.
    function post(x, z, h, r) {
        const low = add([x, h * 0.25, z], [r, h * 0.25, r], "timber");
        const high = add([x, h * 0.75, z], [r, h * 0.25, r], "timber");
        join(GROUND, low, [x, 0, z]);
        join(low, high, [x, h * 0.5, z]);
        return high;
    }

    // A 4.5 m square tower. Each row turns the corner the other way, so the blocks interlock.
    function tower(x, z, rows) {
        const alongX = [0.5, 0.25, 0.25], alongZ = [0.25, 0.25, 0.5];
        for (let r = 0; r < rows; r++) {
            const y = 0.25 + r * 0.5;
            const shift = r % 2 === 1 ? 0.5 : 0;
            // The nine-course gate towers have two brick bands and a crenellated top.
            const material = rows === 9 && (r === 2 || r === 6) ? "brick" : "stone";
            for (let i = 0; i < 4; i++) {
                if (rows === 9 && r === 8 && i % 2 === 1) continue;
                const a = -1.75 + i + shift;
                add([x + a, y, z - 2.0], alongX, material);
                add([x + 2, y, z + a], alongZ, material);
                add([x - a, y, z + 2.0], alongX, material);
                add([x - 2, y, z - a], alongZ, material);
            }
        }
    }

    // A timber trestle bridge along x: 4 m spans, 5 m high, with an 800 kg cart in the middle.
    function bridge(x, z, spans) {
        const h = 5, r = 0.15;
        const x0 = x - spans * 2;
        const last = [GROUND, GROUND];
        for (let i = 0; i <= spans; i++) {
            const px = x0 + i * 4;
            const nearPost = post(px, z - 1, h, r);
            const farPost = post(px, z + 1, h, r);
            const tops = [nearPost, farPost];
            const brace = add([px, 3.1, z], [0.09, r, 1 - r], "timber");
            join(brace, tops[0], [px, 3.1, z - 1 + r]);
            join(brace, tops[1], [px, 3.1, z + 1 - r]);
            for (let k = 0; k < 2; k++) {
                const bz = k === 0 ? z - 1 : z + 1;
                if (i === spans) {
                    join(last[k], tops[k], [px, h, bz]);
                    continue;
                }
                const first = add([px + 1, h + r, bz], [1, r, r], "timber");
                join(tops[k], first, [px, h, bz]);
                if (i > 0) join(last[k], first, [px, h + r, bz]);
                const second = add([px + 3, h + r, bz], [1, r, r], "timber");
                join(first, second, [px + 2, h + r, bz]);
                last[k] = second;
            }
        }
        for (let i = 0; i < spans * 8; i++)
            add([x0 + 0.25 + i * 0.5, h + 2 * r + 0.05, z], [0.24, 0.05, 1.2], "timber");
        add([x, h + 2 * r + 0.6, z], [1, 0.5, 0.6], "cart");
    }

    // A one-storey timber cottage, 5 m by 4 m, with boarded walls and a pitched roof.
    function cottage(x, z) {
        const h = 2.6, r = 0.12, eave = h + 2 * r, rise = 1.4;
        const posts = [[], []];
        const beams = [[], []];
        const ridge = [];
        for (let side = 0; side < 2; side++) {
            const wz = side === 0 ? z - 2 : z + 2;
            for (let i = 0; i < 3; i++) posts[side][i] = post(x - 2.5 + i * 2.5, wz, h, r);
            for (let i = 0; i < 2; i++) {
                const bx = x - 1.25 + i * 2.5;
                const left = posts[side][i], right = posts[side][i + 1];
                const beam = add([bx, h + r, wz], [1.25, r, r], "timber");
                join(left, beam, [bx - 1.25, h, wz]);
                join(right, beam, [bx + 1.25, h, wz]);
                beams[side][i] = beam;
                for (let b = 0; b < 10; b++) {
                    // The front wall, nearest the cannon, leaves a doorway on the left.
                    if (side === 1 && i === 0 && b < 8) continue;
                    const y = 0.13 + b * 0.255;
                    const board = add([bx, y, wz], [1.12, 0.12, 0.03], "timber");
                    nail(left, board, [bx - 1.12, y, wz]);
                    nail(right, board, [bx + 1.12, y, wz]);
                }
            }
        }
        for (let end = 0; end < 3; end++) {
            const ex = x - 2.5 + end * 2.5;
            const tie = add([ex, h + r, z], [r, r, 1.88], "timber");
            join(posts[0][end], tie, [ex, h, z - 1.88]);
            join(posts[1][end], tie, [ex, h, z + 1.88]);
            const king = add([ex, eave + rise * 0.5 - 0.1, z], [0.08, rise * 0.5 - 0.1, 0.08], "timber");
            join(tie, king, [ex, eave, z]);
            if (end > 0) {
                const beam = add([ex - 1.25, eave + rise - 0.1, z], [1.25, 0.1, 0.1], "timber");
                join(king, beam, [ex, eave + rise - 0.2, z]);
                ridge[end - 1] = beam;
            }
        }
        join(ridge[0], ridge[1], [x, eave + rise - 0.1, z]);
        const slope = Math.atan2(rise, 2.0);
        const run = Math.cos(slope) * 1.3, drop = Math.sin(slope) * 1.3;
        for (let i = 0; i < 10; i++) {
            const bx = x - 2.25 + i * 0.5;
            const half = i < 5 ? 0 : 1;
            for (let side = 0; side < 2; side++) {
                const s = side === 0 ? -1 : 1;
                const board = add([bx, eave + rise + 0.09 - drop, z + s * run], [0.24, 0.03, 1.25], "timber", [Math.sin(s * slope * 0.5), 0, 0, Math.cos(slope * 0.5)]);
                nail(ridge[half], board, [bx, eave + rise, z]);
                nail(beams[side][half], board, [bx, eave, z + s * 2.0]);
            }
        }
    }

    // ---------------------------------------------------------------- the manor

    // Beams carry the walls above, up to four storeys of them.
    const BEAM_FORCE = 150000;
    const BEAM_TORQUE = 30000;
    const MORTAR_FORCE = 90000;
    const MORTAR_TORQUE = 9000;
    const PUTTY_FORCE = 3000;
    const BAY = 3;       // Metres along the wall, and between floors.
    const COLUMN = 0.3;    // Half a brick.
    const WALL = 0.15;     // Half the thickness of a wall.
    const BAY_COLUMNS = 10;
    const NOTHING = -2;

    // One side of the building. `top` is the part now on top of each column, so the next course knows what to stand on.
    // What belongs at a column of a course: windows from courses 3 to 6, a door up to course 5, and a beam over each.
    function gapAt(w, column, course, groundFloor) {
        const offset = column % BAY_COLUMNS;
        const door = groundFloor && Math.floor(column / BAY_COLUMNS) === w.door;
        const first = door ? 0 : 3, beam = door ? 6 : 7;
        if (course >= first && course < beam && offset >= 3 && offset < 7) return "opening";
        if (course === beam && offset >= 2 && offset < 8) return "lintel";
        return null;
    }

    // Lays a part across some columns and fixes it to everything under it.
    function lay(w, first, columns, y, up, across, material, force, torque) {
        const half = columns * COLUMN * 0.5;
        const slot = add(w.at(first * COLUMN + half, y), w.size(half - 0.005, up, across), material);
        let last = NOTHING;
        for (let c = first; c < first + columns; c++) {
            const below = w.top[c];
            if (below !== last && below !== NOTHING) {
                const p = w.at((c + 0.5) * COLUMN, y - up);
                weld(below, slot, p[0], p[1], p[2], force, torque, 0);
            }
            last = below;
            w.top[c] = slot;
        }
        return slot;
    }

    // One storey of brick with its windows and door, then a timber beam all along the top.
    function raiseWall(w, base, groundFloor) {
        for (let course = 0; course < 9; course++) {
            const y = base + (course + 0.5) * COLUMN;
            for (let c = 0; c < w.columns;) {
                const gap = gapAt(w, c, course, groundFloor);
                if (gap === "opening") {
                    if (course === 3 && gapAt(w, c, 0, groundFloor) === null)
                        for (let pane = c; pane < c + 4; pane += 2) lay(w, pane, 2, base + 0.9 + 0.57, 0.57, 0.03, "glass", PUTTY_FORCE, PUTTY_FORCE * 0.2);
                    // Nothing rests on glass or on an open door.
                    for (let k = c; k < c + 4; k++) w.top[k] = NOTHING;
                    c += 4;
                } else if (gap === "lintel") {
                    lay(w, c, 6, y, WALL, WALL, "timber", BEAM_FORCE, BEAM_TORQUE);
                    c += 6;
                } else {
                    // Every other course starts half a brick along.
                    const whole = (c + course) % 2 === 0 && c + 1 < w.columns && gapAt(w, c + 1, course, groundFloor) === null;
                    lay(w, c, whole ? 2 : 1, y, WALL, WALL, "brick", MORTAR_FORCE, MORTAR_TORQUE);
                    c += whole ? 2 : 1;
                }
            }
        }
        for (let c = 0; c < w.columns; c += BAY_COLUMNS)
            lay(w, c, Math.min(BAY_COLUMNS, w.columns - c), base + 2.85, WALL, WALL, "timber", BEAM_FORCE, BEAM_TORQUE);
    }

    // Stiff until something hits it, then limp. Ten parts, 1.8 m tall, facing the cannon.
    function dummy(feet) {
        const figure = dummies.length;
        const part = (x, y, half) => add([feet[0] + x, feet[1] + y, feet[2]], half, "dummy");
        const limb = (a, b, x, y, bend) => {
            limbJoint(a, b, feet[0] + x, feet[1] + y, feet[2], 5000, 250, bend, figure);
        };
        const pelvis = part(0, 0.95, [0.16, 0.085, 0.1]);
        const torso = part(0, 1.3, [0.18, 0.26, 0.11]);
        const head = part(0, 1.7, [0.09, 0.12, 0.1]);
        limb(pelvis, torso, 0, 1.037, 0.6);
        limb(torso, head, 0, 1.57, 0.7);
        for (const s of [-1, 1]) {
            const shin = part(s * 0.09, 0.22, [0.06, 0.22, 0.11]);
            const thigh = part(s * 0.09, 0.655, [0.065, 0.205, 0.075]);
            const arm = part(s * 0.245, 1.4, [0.05, 0.155, 0.055]);
            const forearm = part(s * 0.245, 1.08, [0.045, 0.155, 0.05]);
            limb(thigh, shin, s * 0.09, 0.445, 1.6);
            limb(pelvis, thigh, s * 0.09, 0.865, 1.4);
            limb(torso, arm, s * 0.21, 1.5, 2.0);
            limb(arm, forearm, s * 0.245, 1.24, 1.8);
        }
        dummies.push({ head, down: false, height: 0 });
    }

    // Brick walls with glass windows, floors of boards on girders and posts, and a flat roof with a parapet.
    // The front stays at z = 2, however deep the building is.
    function manor(wide, deep, storeys, figures) {
        const w = wide * BAY * 0.5, d = deep * BAY * 0.5;
        const z = 2 - d, insideX = w - 2 * WALL, insideZ = d - 2 * WALL;
        const longColumns = wide * BAY_COLUMNS, shortColumns = deep * BAY_COLUMNS - 2;
        function wall(from, alongX, columns, door) {
            return {
                from, columns, door, top: Array(columns).fill(GROUND),
                at: (along, y) => alongX ? [from[0] + along, y, from[2]] : [from[0], y, from[2] + along],
                size: (along, up, across) => alongX ? [along, up, across] : [across, up, along],
            };
        }
        const back = wall([-w, 0, z - d + WALL], true, longColumns, -1), front = wall([-w, 0, z + d - WALL], true, longColumns, wide / 2);
        const left = wall([-w + WALL, 0, z - insideZ], false, shortColumns, -1), right = wall([w - WALL, 0, z - insideZ], false, shortColumns, -1);
        // The girder to the right of each inner crossing on the floor below, by row then bay.
        const girders = Array(wide * (deep - 1)).fill(GROUND);
        const girder = (row, bay) => (row - 1) * wide + bay;

        for (let storey = 0; storey < storeys; storey++) {
            const base = storey * BAY, beam = base + 2.85, floor = base + BAY;
            for (const side of [back, front, left, right]) raiseWall(side, base, storey === 0);
            for (const side of [left, right]) {
                const x = side === left ? -w + WALL : w - WALL;
                const end = side === left ? 0 : (longColumns - 1);
                pin(back.top[end], side.top[0], [x, beam, z - insideZ]);
                pin(front.top[end], side.top.at(-1), [x, beam, z + insideZ]);
            }
            for (let row = 1; row < deep; row++) {
                const gz = z - d + row * BAY;
                const column = (row * BAY_COLUMNS - 1);
                let before = NOTHING;
                for (let bay = 0; bay < wide; bay++) {
                    const x0 = Math.max(-insideX, -w + bay * BAY), x1 = Math.min(insideX, -w + (bay + 1) * BAY);
                    const slot = add([(x0 + x1) * 0.5, beam, gz], [(x1 - x0) * 0.5 - 0.005, 0.15, 0.12], "timber");
                    if (bay === 0) {
                        pin(left.top[column], slot, [x0, beam, gz]);
                    } else {
                        // Upper posts stand on the floorboards, which are 8 cm thick.
                        const foot = storey === 0 ? 0 : base + 0.08, half = (base + 2.7 - foot) * 0.5;
                        const post = add([x0, foot + half, gz], [0.12, half, 0.12], "timber");
                        pin(storey === 0 ? GROUND : girders[girder(row, bay)], post, [x0, base, gz]);
                        pin(post, before, [x0, base + 2.7, gz]);
                        pin(post, slot, [x0, base + 2.7, gz]);
                        girders[girder(row, bay)] = slot;
                    }
                    if (bay === wide - 1) pin(right.top[column], slot, [x1, beam, gz]);
                    before = slot;
                    if (bay === 0) girders[girder(row, 0)] = slot;
                }
            }
            const boards = Math.floor(insideX * 4);
            for (let row = 0; row < deep; row++) {
                const z0 = row === 0 ? z - insideZ : z - d + row * BAY;
                const z1 = row === deep - 1 ? z + insideZ : z - d + (row + 1) * BAY;
                // Each board is held to the next, and the end ones to the walls. Otherwise they slide past each other and the
                // middle of a long wall leans out.
                const middle = (z0 + z1) * 0.5;
                const sideColumn = Math.floor((middle - z + insideZ) / COLUMN);
                let last = left.top[sideColumn];
                for (let i = 0; i < boards; i++) {
                    const x = -insideX + (i + 0.5) * 0.5;
                    const bay = Math.min(Math.floor((x + w) / BAY), wide - 1);
                    const column = Math.floor((x + w) / COLUMN);
                    const slot = add([x, floor + 0.04, middle], [0.24, 0.04, (z1 - z0) * 0.5 - 0.005], "timber");
                    nail(row === 0 ? back.top[column] : girders[girder(row, bay)], slot, [x, floor, z0]);
                    nail(row === deep - 1 ? front.top[column] : girders[girder(row + 1, bay)], slot, [x, floor, z1]);
                    nail(last, slot, [x - 0.25, floor, middle]);
                    last = slot;
                }
                nail(right.top[sideColumn], last, [insideX, floor, middle]);
            }
        }

        const roof = storeys * BAY;
        for (const side of [back, front, left, right])
            for (let course = 0; course < 2; course++)
                for (let c = 0; c + 1 < side.columns; c += course === 0 ? 2 : 4)
                    lay(side, c, 2, roof + (course + 0.5) * COLUMN, WALL, WALL, "brick", MORTAR_FORCE, MORTAR_TORQUE);

        // Some on guard between the raised bricks along the front, some on the ground, some at the windows upstairs.
        for (let i = 0; i < figures; i++) {
            const pair = Math.floor(i / 3) * 2;
            const along = pair % wide + Math.floor(pair / wide) % 2;
            const bay = -w + (along + 0.5) * BAY;
            if (i % 3 === 0) dummy([-w + (Math.floor((along * BAY_COLUMNS + 4) / 4) * 4 + 3) * COLUMN, roof + COLUMN, front.from[2]]);
            else if (i % 3 === 1) dummy([bay + 0.6, 0, 3.2 + (i % 2)]);
            else dummy([bay, BAY + 0.08, z + insideZ - 0.6]);
        }
    }

    // Alternate half stones at the ends. Narrow pairs of stones leave an
    // opening through two courses, with a full stone spanning it above.
    function curtain(x, z, angle, length, count, rows, gate) {
        const width = length / count;
        const turn = [0, Math.sin(angle * 0.5), 0, Math.cos(angle * 0.5)];
        for (let r = 0; r <= rows; r++) {
            // Leave a three-metre passage. The lintel bears on both jambs.
            if (gate && r < 6) {
                const edge = r === 5 ? 1.8 : 1.2;
                const half = (length * 0.5 - edge) * 0.25;
                const y = (r + 0.5) * 0.6;
                for (let k = 0; k < 2; k++) {
                    const offset = edge + (2.0 * k + 1.0) * half;
                    add([-offset, y, z], [half - 0.005, 0.3, 0.3], "stone");
                    add([offset, y, z], [half - 0.005, 0.3, 0.3], "stone");
                }
                if (r === 5) {
                    add([0.0, y, z], [1.795, 0.3, 0.3], "stone");
                }
                continue;
            }
            const slit = r === 3 || r === 4;
            const shift = !slit && r < rows && r % 2 === 1;
            for (let i = 0; i < count + Number(shift); i++) {
                if (r === rows && i % 2 === 1) continue;
                let lo = Math.max(0, i - (shift ? 0.5 : 0)) * width;
                let hi = Math.min(count, i + (shift ? 0.5 : 1)) * width;
                if (slit && i % 2 === 1) lo += 0.12;
                if (slit && i % 2 === 0 && i + 1 < count) hi -= 0.12;
                const d = (lo + hi - length) * 0.5;
                add([x + d * Math.cos(angle), (r + 0.5) * 0.6, z - d * Math.sin(angle)],
                    [(hi - lo) * 0.5 - 0.005, 0.3, 0.3], "stone", turn);
            }
        }
    }

    function turret(x, z) {
        for (let r = 0; r <= 11; r++) {
            for (let i = 0; i < 12; i += r === 11 ? 2 : 1) {
                const a = (i + (r % 2) * 0.5) * 0.5235988;
                add([x + 1.92 * Math.sin(a), (r + 0.5) * 0.6, z + 1.92 * Math.cos(a)],
                    [0.46, 0.3, 0.18], "stone", [0, Math.sin(a * 0.5), 0, Math.cos(a * 0.5)]);
            }
        }
    }

    function platform(canopy, height) {
        const beams = [];
        for (const z of [-1.25, 1.25]) {
            const left = post(-1.75, z, 3, 0.15), right = post(1.75, z, 3, 0.15);
            const beam = add([0, 3.15, z], [2, 0.15, 0.15], "timber");
            join(left, beam, [-1.75, 3, z]);
            join(right, beam, [1.75, 3, z]);
            beams.push(beam);
            if (canopy) {
                const pole = add([0, 4.96, z], [0.1, 1.54, 0.1], "timber");
                join(beam, pole, [0, 3.3, z]);
                const sheet = add([0, 6.54, z], [2.4, 0.04, 1.24], "cloth");
                nail(pole, sheet, [0, 6.5, z]);
            }
        }
        for (let i = 0; i < 8; i++) {
            const x = (i - 3.5) * 0.5;
            const board = add([x, 3.36, 0], [0.24, 0.06, 1.5], "timber");
            nail(beams[0], board, [x, 3.3, -1.25]);
            nail(beams[1], board, [x, 3.3, 1.25]);
        }
        // Each timber course supports the shorter one above it. The top is flush with the deck.
        for (let i = 0; i < 9; i++) {
            const depth = 2.06 - i * 0.2;
            add([2.8, (i + 0.5) * 0.38, depth - 1.5], [0.75, 0.19, depth], "timber");
        }
        const mast = post(-1, -3, height, 0.09);
        const flag = add([0.11, height - 0.7, -3], [1, 0.6, 0.04], "cloth");
        nail(mast, flag, [-0.9, height - 0.7, -3]);
    }

    function fort() {
        const side = 1.5707964;
        if (level === 7) {
            curtain(0, -5, 0, 16, 16, 5, false);
            for (const s of [-1, 1]) {
                curtain(s * 7.7, 0, side, 9.38, 10, 5, false);
                curtain(s * 4.8, 5, 0, 6.4, 6, 5, false);
                tower(s * 4, 7.6, 9);
            }
            platform(true, 8);
        } else if (level === 8) {
            for (const s of [-1, 1]) {
                curtain(0, s * 4, 0, 10, 6, 13, s > 0);
                curtain(s * 4.7, 0, side, 7.38, 6, 13, false);
                for (const x of [-4.3, 4.3]) curtain(x, s * 4.61, 0, 1.4, 1, 15, false);
            }
            platform(false, 11);
        } else if (level === 9) {
            for (const s of [-1, 1]) {
                curtain(0, s * 5, 0, 9.64, 8, 7, s > 0);
                curtain(s * 7, 0, side, 5.64, 4, 7, false);
                turret(-7, s * 5);
                turret(7, s * 5);
            }
            platform(false, 9);
        } else {
            for (const s of [-1, 1]) {
                curtain(0, s * 5, 0, 6.58, 4, 5, s > 0);
                curtain(s * 5, 0, side, 6.58, 4, 5, false);
                for (const t of [-1, 1]) {
                    const a = s * t * 0.4;
                    curtain(t * 3.6, s * 5.64, side, 1.86, 2, 5, false);
                    curtain(s * 5.64, t * 3.6, 0, 1.86, 2, 5, false);
                    curtain(t * 5.98, s * 7.61, -a, 4.54, 4, 6, false);
                    curtain(s * 7.61, t * 5.98, a - side, 4.54, 4, 6, false);
                }
            }
            platform(false, 7);
        }
    }

    switch (level) {
        case 7: case 8: case 9: case 10: return fort();
        case 0: return cottage(0, 0);
        case 1: return bridge(0, -2, 5);
        case 2: return tower(0, 0, 20);
        case 4: return manor(4, 2, 2, 6);
        case 5: return manor(6, 3, 3, 12);
        case 6: return manor(8, 4, 4, 20);
        default:
            tower(-7, 0, 20);
            bridge(9, -2, 5);
            tower(-14, -8, 20);
            tower(-1, -12, 20);
            tower(7, -14, 20);
            tower(-21, 0, 20);
    }
}
