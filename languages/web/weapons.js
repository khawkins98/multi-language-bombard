// Shared model assets in shot order. Each game positions these parts in its own
// drawing list. Coordinates are right, up and forward along the line of fire.
const wood = 1, copper = 2, stone = 3, iron = 5, brass = 6, paint = 7, steel = 8;
const box = 0, ball = 1;

function model(name, build) {
    const parts = [];
    function part(x, y, z, w, h, depth, look, shade, shape = box, roll = 0) {
        parts.push(x, y, z, 0, 0, Math.sin(roll / 2), Math.cos(roll / 2),
            w, h, depth, shade, shape, look, -1, -1, -1, -1, -1, -1, 0, 0);
    }
    // Four rectangles meet at the corners of a regular octagon. Stagger the end faces.
    function tube(x, y, z, radius, depth, look, shade) {
        for (let i = 0; i < 4; i++) {
            part(x, y, z, radius, radius * (Math.SQRT2 - 1), depth - i * 0.001, look, shade, box, i * Math.PI / 4);
        }
    }
    // The carriage and axle are common to all five weapons.
    part(0, -0.32, 0.5, 0.49, 0.12, 0.16, wood, 0.43);
    part(0, -0.19, 0.5, 0.3, 0.17, 0.65, paint, 0.5);
    const load = build(part, tube);
    const empty = Float32Array.from(parts);
    if (!load) return { name, empty, loaded: empty };
    load();
    return { name, empty, loaded: Float32Array.from(parts) };
}

const cannon = model("Field cannon", (part, tube) => {
    tube(0, 0, 0.86, 0.17, 1.16, iron, 0.36);
    tube(0, 0, 0.27, 0.2, 0.57, iron, 0.31);
    part(0, 0, -0.3, 0.26, 0.26, 0.25, iron, 0.34, ball);
    for (const z of [-0.16, 0.78, 1.85]) tube(0, 0, z, 0.215, 0.045, brass, 0.86);
    tube(0, 0, 1.98, 0.205, 0.08, iron, 0.3);
    part(0, 0.234, 1.98, 0.018, 0.045, 0.025, brass, 0.95);
});

const catapult = model("Timber catapult", (part) => {
    // A throwing arm with a cupped stone bed between two timber cheeks.
    part(0, -0.18, 0.93, 0.14, 0.11, 1.12, wood, 0.55);
    part(0, -0.05, 1.5, 0.52, 0.12, 0.49, wood, 0.5, ball);
    for (const sign of [-1, 1]) {
        const x = sign * 0.52;
        part(x, 0, 0.86, 0.08, 0.12, 1.09, wood, 0.57);
        part(x, 0.13, 1.55, 0.085, 0.36, 0.09, wood, 0.64);
        part(x, 0.48, 1.55, 0.099, 0.045, 0.105, iron, 0.4);
        part(x, 0.26, 1.45, 0.06, 0.06, 0.035, brass, 0.89, ball);
        for (const z of [0.26, 1.2, 1.85]) part(x, 0, z, 0.09, 0.13, 0.045, iron, 0.32);
        part(sign * 0.34, 0.055, 1.5, 0.08, 0.24, 0.36, wood, 0.45, box, -sign * 0.64);
    }
    part(0, -0.04, 0.31, 0.63, 0.09, 0.09, wood, 0.65);
    return () => part(0, 0.235, 1.5, 0.405, 0.37, 0.42, stone, 0.61, ball);
});

const mortar = model("Mortar", (part, tube) => {
    tube(0, 0, 0.72, 0.32, 0.79, copper, 0.67);
    part(0, 0, 0.05, 0.39, 0.39, 0.38, iron, 0.27, ball);
    for (const z of [0.24, 0.96]) tube(0, 0, z, 0.36, 0.06, brass, 0.94);
    tube(0, 0, 1.42, 0.41, 0.15, iron, 0.38);
    tube(0, 0, 1.51, 0.425, 0.038, brass, 0.92);
    return () => {
        part(0, 0.14, 1.77, 0.36, 0.36, 0.36, iron, 0.17, ball);
        part(0.13, 0.475, 1.77, 0.07, 0.052, 0.075, brass, 0.76, box, -0.5);
        part(0.215, 0.55, 1.77, 0.024, 0.1, 0.025, wood, 0.44, box, -0.93);
        part(0.294, 0.61, 1.77, 0.05, 0.05, 0.05, copper, 1.65, ball);
    };
});

const spring = model("Spring launcher", (part, tube) => {
    tube(0, 0, 0.68, 0.13, 0.86, paint, 0.85);
    for (let i = 0; i < 7; i++) part(0, 0, 0.12 + i * 0.205, 0.27, 0.27, 0.056, steel, 0.86, ball);
    tube(0, 0, 1.48, 0.32, 0.08, brass, 0.89);
    for (const sign of [-1, 1]) {
        part(0.355 * sign, 0.01, 1.24, 0.045, 0.06, 0.79, steel, 0.68);
        part(0.355 * sign, 0.01, 2, 0.075, 0.1, 0.1, paint, 1, ball);
    }
    return () => {
        part(0, 0.17, 1.84, 0.325, 0.325, 0.325, paint, 1, ball);
        part(0, 0.17, 1.84, 0.337, 0.337, 0.085, iron, 1.1, ball);
    };
});

const volley = model("Five-barrel volley gun", (part, tube) => {
    for (let i = -2; i <= 2; i++) {
        const x = 0.225 * i;
        tube(x, 0.08, 0.95, 0.085, 1.09, steel, 0.49);
        part(x, 0.08, 1.96, 0.11, 0.11, 0.095, brass, 0.88, ball);
    }
    for (const z of [0.32, 1.34]) {
        part(0, -0.035, z, 0.59, 0.09, 0.08, wood, 0.61);
        part(0, 0.165, z, 0.575, 0.027, 0.045, brass, 0.79);
    }
});

export const WEAPONS = [cannon, catapult, mortar, spring, volley];
