// Every sound in the game, worked out from sums rather than recorded. To use a recording instead, see sound.js.
//
// A recipe returns mono samples from -1 to 1 at RATE. Its seed changes the details, so repeats do not sound the same.

export const RATE = 44100;

// Small repeatable random numbers from 0 to 1.
function randomFrom(seed) {
    let s = (seed + 1) * 0x9e3779b1;
    return () => {
        s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d);
        s = Math.imul(s ^ (s >>> 12), 0x297a2d39);
        s ^= s >>> 15;
        return (s >>> 0) / 4294967296;
    };
}

function sound(seconds, seed, build) {
    const out = new Float32Array(Math.round(seconds * RATE)), random = randomFrom(seed);
    // Past nine decay times a sound is too faint to matter, so stop there.
    const end = (at, decay) => Math.min(out.length, Math.round((at + decay * 9) * RATE));
    const mix = {
        random,
        // A sine that slides from one pitch to another and dies away. `decay` is the time to fall to a third.
        tone({ from, to = from, slide = 0.05, decay, gain, at = 0 }) {
            let phase = 0;
            const stop = end(at, decay);
            for (let i = Math.round(at * RATE), t = 0; i < stop; i++, t += 1 / RATE) {
                phase += (2 * Math.PI * (to + (from - to) * Math.exp(-t / slide))) / RATE;
                out[i] += Math.sin(phase) * gain * Math.exp(-t / decay) * Math.min(1, t * 1500);
            }
        },
        // Noise between two pitches that dies away. `closing` lowers the top pitch as it fades.
        noise({ low = 20, high, decay, gain, at = 0, attack = 0.001, closing = Infinity }) {
            let a = 0, b = 0, c = 0;
            const k = (hz) => 1 - Math.exp((-2 * Math.PI * hz) / RATE), bottom = k(low), stop = end(at, decay);
            for (let i = Math.round(at * RATE), t = 0; i < stop; i++, t += 1 / RATE) {
                const top = k(high * Math.exp(-t / closing));
                a += top * (random() * 2 - 1 - a);
                b += top * (a - b);
                c += bottom * (b - c);
                out[i] += (b - c) * gain * Math.exp(-t / decay) * Math.min(1, t / attack);
            }
        },
    };
    build(mix);
    // Bend the peaks over gently, set the loudest to 0.95, and fade the end so it cannot click.
    let peak = 0;
    for (let i = 0; i < out.length; i++) {
        out[i] = Math.tanh(out[i]);
        peak = Math.max(peak, Math.abs(out[i]));
    }
    const fade = Math.min(out.length, 0.01 * RATE);
    for (let i = 0; i < out.length; i++) out[i] *= (0.95 / peak) * Math.min(1, (out.length - 1 - i) / fade);
    return out;
}

// A struck object rings at several unrelated pitches, and the high ones die first.
const ring = (mix, base, ratios, decay, gain) =>
    ratios.forEach((ratio, i) => mix.tone({ from: base * ratio * (0.97 + mix.random() * 0.06), decay: decay / (1 + i * 0.7), gain: gain / (1 + i * 0.6) }));

export const RECIPES = {
    fire: (seed) => sound(1.3, seed, (m) => {
        m.noise({ high: 5000, decay: 0.03, gain: 2.5 });
        m.tone({ from: 150, to: 42, slide: 0.06, decay: 0.24, gain: 1.6 });
        m.noise({ high: 900, decay: 0.16, gain: 3, closing: 0.5 });
        m.noise({ high: 260, decay: 0.45, gain: 3, attack: 0.05 });
    }),
    timber: (seed) => sound(0.28, seed, (m) => {
        ring(m, 210 + m.random() * 130, [1, 2.4, 4.1, 6.3], 0.05, 0.9);
        m.noise({ low: 300, high: 2600, decay: 0.012, gain: 2 });
    }),
    stone: (seed) => sound(0.3, seed, (m) => {
        ring(m, 620 + m.random() * 420, [1, 1.7, 2.9, 4.6], 0.02, 0.5);
        m.noise({ low: 500, high: 5200, decay: 0.018, gain: 2.2 });
        m.tone({ from: 150, to: 85, decay: 0.05, gain: 0.8 });
    }),
    ground: (seed) => sound(0.45, seed, (m) => {
        // Phone speakers cannot play the low thump, so the scuff on top has to carry it there.
        m.tone({ from: 150 + m.random() * 30, to: 60, slide: 0.04, decay: 0.09, gain: 1.1 });
        m.noise({ low: 150, high: 1100, decay: 0.05, gain: 3.4 });
    }),
    bounce: (seed) => sound(0.5, seed, (m) => {
        const base = 120 + m.random() * 40;
        m.tone({ from: base, to: base * 2.1, slide: 0.09, decay: 0.12, gain: 1.1 });
        m.tone({ from: base * 2, to: base * 4.2, slide: 0.09, decay: 0.09, gain: 0.7 });
        m.noise({ high: 1200, decay: 0.01, gain: 1.2 });
    }),
    snap: (seed) => sound(0.4, seed, (m) => {
        // A few splits close together, then the wood rings.
        let at = 0;
        for (let i = 0; i < 5; i++) {
            m.noise({ low: 900, high: 6500, decay: 0.006 + m.random() * 0.008, gain: 3.2 - i * 0.45, at });
            at += 0.008 + m.random() * 0.028;
        }
        ring(m, 320 + m.random() * 120, [1, 2.3, 3.9], 0.045, 0.6);
    }),
    crack: (seed) => sound(0.9, seed, (m) => {
        m.noise({ low: 200, high: 4200, decay: 0.05, gain: 3 });
        m.tone({ from: 130, to: 60, decay: 0.12, gain: 1 });
        // Fragments pattering down, thinning out.
        for (let i = 0; i < 26; i++) m.noise({ low: 700, high: 3000 + m.random() * 3500, decay: 0.004 + m.random() * 0.012, gain: 1.6 * (1 - i / 30), at: 0.03 + (i / 26) ** 1.6 * 0.7 + m.random() * 0.02 });
    }),
    blast: (seed) => sound(2, seed, (m) => {
        m.noise({ high: 7000, decay: 0.05, gain: 3 });
        m.tone({ from: 110, to: 30, slide: 0.1, decay: 0.42, gain: 2 });
        m.noise({ high: 1400, decay: 0.3, gain: 4, closing: 0.6 });
        m.noise({ high: 220, decay: 0.7, gain: 4, attack: 0.06 });
        for (let i = 0; i < 18; i++) m.noise({ low: 500, high: 2600, decay: 0.01 + m.random() * 0.02, gain: 0.7, at: 0.3 + m.random() * 1.1 });
    }),
    glass: (seed) => sound(1.1, seed, (m) => {
        m.noise({ low: 2500, high: 12000, decay: 0.025, gain: 2.4 });
        // Shards ringing as they land, each at its own pitch.
        for (let i = 0; i < 22; i++) {
            const at = (i / 22) ** 1.5 * 0.7 + m.random() * 0.03, pitch = 2200 + m.random() * 4800;
            m.tone({ from: pitch, decay: 0.02 + m.random() * 0.05, gain: 0.55 * (1 - i / 26), at });
            m.tone({ from: pitch * 1.62, decay: 0.015 + m.random() * 0.02, gain: 0.3 * (1 - i / 26), at });
        }
    }),
};
