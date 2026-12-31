// Plays what the game reports through snd_play.
//
// To use a recording for any sound, put the file next to this page and name it here, for example
//     const FILES = { fire: ["cannon.mp3"], timber: ["wood-1.mp3", "wood-2.mp3"] };
// Sounds without a file come from synth.js.
import { SOUNDS } from "./load.js";
import { RATE, RECIPES } from "./synth.js";

const FILES = {};
const VARIATIONS = 4;
const MOST_AT_ONCE = 28;
const DEFAULT_EAR = [0, 2.5, 30]; // Initial player position.
const SPEED_OF_SOUND = 343;
// How loud each sound is against the others, before energy and distance.
const LEVEL = { fire: 0.9, timber: 0.55, stone: 0.5, ground: 0.6, bounce: 0.6, snap: 0.6, crack: 0.75, blast: 1, glass: 0.6 };
// Only so many of the same sound in a row, or a falling tower turns into noise.
const GAP = 0.022;

/** How hard a sound is, from 0 at 20 joules to 1 at half a megajoule. Ears hear energy in steps like this. */
export const strength = (energy) => Math.min(1, Math.max(0, (Math.log10(energy) - 1.3) / 4.4));

const made = {};
const samples = (name) => (made[name] ??= Array.from({ length: VARIATIONS }, (_, seed) => RECIPES[name](seed)));

/** Works the sounds out ahead of time, one per turn of the event loop, so the first tap does not stutter. */
export async function prepare() {
    for (const name of SOUNDS) {
        samples(name);
        await new Promise((r) => setTimeout(r, 30));
    }
}

/** `context` is an AudioContext, or an OfflineAudioContext in tests. */
export function createSpeaker(context) {
    const out = context.createDynamicsCompressor();
    const volume = context.createGain();
    volume.gain.value = 0.8;
    out.connect(volume).connect(context.destination);

    const buffers = SOUNDS.map((name) => samples(name).map((data) => {
        const buffer = context.createBuffer(1, data.length, RATE);
        buffer.copyToChannel(data, 0);
        return buffer;
    }));
    SOUNDS.forEach(async (name, i) => {
        if (!FILES[name]) return;
        buffers[i] = await Promise.all(FILES[name].map(async (file) => context.decodeAudioData(await (await fetch(file)).arrayBuffer())));
    });

    let earX = DEFAULT_EAR[0], earY = DEFAULT_EAR[1], earZ = DEFAULT_EAR[2], earYaw = 0;
    let ends = []; // When each sound now playing will stop.
    const last = SOUNDS.map(() => -1);
    return {
        setListener(x, y, z, yaw = 0) {
            earX = x;
            earY = y;
            earZ = z;
            earYaw = yaw;
        },
        play(sound, energy, x, y, z, when = context.currentTime) {
            const hard = strength(energy);
            ends = ends.filter((t) => t > when);
            if (ends.length >= MOST_AT_ONCE || (when - last[sound] < GAP && hard < 0.8)) return;
            last[sound] = when;
            const dx = x - earX, dy = y - earY, dz = z - earZ;
            const away = Math.hypot(dx, dy, dz);
            const sy = Math.sin(earYaw), cy = Math.cos(earYaw);
            const localRight = dx * cy + dz * sy;
            const localForward = dx * sy - dz * cy;

            const source = context.createBufferSource();
            source.buffer = buffers[sound][Math.floor(Math.random() * buffers[sound].length)];
            // Bigger knocks sound deeper.
            source.playbackRate.value = (1.25 - 0.45 * hard) * (0.94 + Math.random() * 0.12);
            const gain = context.createGain();
            gain.gain.value = LEVEL[SOUNDS[sound]] * (0.05 + 0.95 * hard ** 1.7) * (30 / (30 + away));
            const pan = context.createStereoPanner();
            pan.pan.value = Math.max(-0.8, Math.min(0.8, localRight / (Math.abs(localForward) + 10)));
            source.connect(gain).connect(pan).connect(out);
            const start = when + away / SPEED_OF_SOUND;
            source.start(start);
            ends.push(start + source.buffer.duration / source.playbackRate.value);
        },
    };
}
