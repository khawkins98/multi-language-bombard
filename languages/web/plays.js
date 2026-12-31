// The scripted games that the conformance check and the benchmark play.
// Each shot is [step to fire at, shot kind, where to aim].

export const SIEGE = {
    name: "siege, eight shots", level: 3, steps: 1500,
    shots: [[160, 0, [-8, 1, 2.2]], [230, 0, [-6, 1, 2.2]], [300, 1, [-7, 1.2, 2.2]], [370, 2, [9, 5, -1]], [440, 0, [-1, 2, -9.8]], [510, 1, [7, 5, -11.8]], [580, 1, [-14, 5, -5.8]], [650, 0, [-21, 2, 2.2]]],
};

export const PLAYS = [
    { name: "cottage, two balls and a bomb", level: 0, steps: 900, shots: [[160, 0, [-2.5, 1.3, 2]], [260, 2, [1.2, 1.2, 2]], [420, 0, [2.5, 1.3, 2]]] },
    { name: "footbridge, two boulders", level: 1, steps: 900, shots: [[160, 1, [-2, 2.5, -1]], [300, 1, [2, 2.5, -1]]] },
    { name: "watchtower, ball, ball, boulder", level: 2, steps: 1000, shots: [[160, 0, [-1, 1, 2.2]], [240, 0, [1, 1, 2.2]], [320, 1, [0, 1.2, 2.2]]] },
    { name: "watchtower, bomb", level: 2, steps: 1000, shots: [[160, 2, [0, 0.6, 2.4]], [400, 0, [0, 2, 2.2]], [500, 0, [0, 4, 2.2]]] },
    { name: "cottage, three bouncy balls", level: 0, steps: 900, shots: [[160, 3, [-2.5, 1.3, 2]], [230, 3, [0, 2.6, 2]], [300, 3, [2.5, 1.3, 2]]] },
    SIEGE,
];
