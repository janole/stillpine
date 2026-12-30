import type { Channel } from "./husky-rig.ts";
import { smoothstep } from "./noise.ts";

// What the study husky can do. A move gives the posture at a moment as numbers for the joints
// (`husky-rig.ts`), and how fast and with which steps the dog travels; `husky-motion.ts` joins the
// moves, plants the paws and adds what lags behind. Angles in radians, metres and seconds. Pure.

/** How the legs take turns. */
export interface Gait
{
    speed: number;
    /** Metres in one stride. */
    stride: number;
    /** Share of a stride each paw stands. */
    stance: number;
    /** When each paw lands: left and right fore, left and right hind. */
    lands: readonly [number, number, number, number];
    /** How high the paws lift, fore and hind. */
    lift: readonly [number, number];
}

export type Posture = Partial<Record<Channel, number>>;

/** One thing the dog does. */
export interface Move
{
    name: string;
    label: string;
    gait?: Gait;
    /** Radians a second it turns to the left. */
    turning?: number;
    /** Seconds it takes to get into it. */
    into: number;
    /** `t` counts from the start of the move, `phase` strides from 0 to 1. */
    at: (t: number, phase: number) => Posture;
}

const wave = (turns: number): number => Math.sin(2 * Math.PI * turns);
/** From 0 up to 1 and back, with `soft` seconds at either end. */
const during = (t: number, from: number, to: number, soft: number): number => smoothstep(from, from + soft, t) * smoothstep(to, to - soft, t);

/** Alert on four legs, weight going from side to side. */
function standing(t: number): Posture
{
    return {
        x: 0.006 * wave(t / 5.3), pelvisRoll: 0.02 * wave(t / 5.3),
        neckPitch: 0.1, napePitch: 0.1, headPitch: -0.2 + 0.02 * wave(t / 3.1),
        tailLift: 0.95, tailCurl: 0.46, tailYaw: 0.05 * wave(t / 3.7),
        lids: 0.04,
    };
}

function sitting(t: number): Posture
{
    return {
        y: -0.29, z: -0.045, pelvisPitch: 0.88, loinPitch: -0.12, chestPitch: -0.16,
        neckPitch: -0.02, napePitch: -0.1, headPitch: -0.52 + 0.02 * wave(t / 3.3),
        hocks: 1, LHx: -0.035, RHx: 0.035, LHz: -0.255, RHz: -0.255,
        LFz: 0.02, RFz: 0.02,
        tailLift: 0.16, tailCurl: 0.2, tailYaw: 0.18 + 0.05 * wave(t / 2.9),
        lids: 0.06,
    };
}

/** Looks one way, the other way, and cocks its head. */
function looking(t: number): Posture
{
    const c = t % 9;
    const left = during(c, 0.2, 2.6, 0.38);
    const right = during(c, 2.7, 5.2, 0.42);
    const tilt = during(c, 5.6, 8.2, 0.35);
    const turn = left - right;
    return {
        ...standing(t),
        neckYaw: 0.42 * turn, napeYaw: 0.4 * turn, headYaw: 0.42 * turn + 0.1 * tilt,
        headRoll: 0.46 * tilt - 0.06 * turn, headPitch: -0.2 + 0.08 * tilt, napeRoll: 0.12 * tilt,
        chestYaw: 0.05 * turn, gazeYaw: 0.16 * (during(c, 0.05, 1, 0.12) - during(c, 2.55, 3.5, 0.12)),
        earL: -0.12 * tilt - 0.25 * right, earR: -0.12 * tilt - 0.25 * left,
    };
}

/** Sits, draws breath, and lets it out with the nose to the sky. */
function howling(t: number): Posture
{
    const c = t % 6.6;
    const up = during(c, 0.5, 5.7, 0.85);
    const call = during(c, 1.15, 5.0, 0.45);
    const sit = sitting(t);
    const waver = 0.03 * wave(t * 4.2) * call;
    return {
        ...sit,
        neckPitch: -0.02 + 0.24 * up, napePitch: -0.1 + 0.36 * up, headPitch: -0.52 + 0.84 * up + waver,
        jaw: 0.27 * call + 0.03 * wave(t * 4.2) * call, earsBack: 0.75 * up, lids: 0.06 + 0.72 * up,
        tailYaw: 0.18,
    };
}

/** Beside itself with joy: the whole rear swings with the tail. */
function wagging(t: number): Posture
{
    const beat = wave(t * 2.7);
    return {
        ...standing(t),
        pelvisYaw: 0.1 * beat, loinYaw: -0.06 * beat, chestYaw: -0.05 * beat, pelvisRoll: 0.035 * beat, headYaw: 0.05 * beat,
        headRoll: 0.07 * wave(t * 1.35), tailLift: 0.75, tailCurl: 0.24, tailYaw: 0.36 * wave(t * 2.7 - 0.16),
        jaw: 0.42 + 0.06 * wave(t * 2.4), tongue: 0.9, earsBack: 0.42, lids: 0.2, headPitch: -0.1,
    };
}

/** Elbows down, rump up: come and play. */
function bowing(t: number): Posture
{
    const c = t % 4.4;
    const down = 0.88 + 0.12 * wave(t * 1.3);
    const hop = during(c, 3.4, 4.0, 0.18);
    return {
        pelvisPitch: -0.4 * down, y: 0.015, z: 0.05, loinPitch: -0.12 * down, chestPitch: 0.1,
        neckPitch: 0.3, napePitch: 0.2, headPitch: 0.05, headRoll: 0.24 * wave(t / 4.4), headYaw: 0.2 * wave(t / 4.4),
        LFz: -0.13, RFz: -0.13, LFx: -0.02, RFx: 0.02, LFy: 0.05 * hop,
        tailLift: 1.15, tailCurl: 0.2, tailYaw: 0.32 * wave(t * 3.1), pelvisYaw: 0.05 * wave(t * 3.1),
        jaw: 0.4, tongue: 0.7, earsBack: 0.2, lids: 0.08,
    };
}

/** Shakes the snow out of its coat, from the head back. */
function shaking(t: number): Posture
{
    const c = t % 3.6;
    const strong = (lag: number): number => during(c, 0.5 + lag, 2.1 + lag, 0.35);
    const roll = (lag: number): number => strong(lag) * wave((c - lag) * 4.6);
    const [head, chest, loin, pelvis] = [0.62 * roll(0), 0.3 * roll(0.07), 0.25 * roll(0.13), 0.2 * roll(0.19)];
    const on = strong(0.05);
    return {
        ...standing(t),
        pelvisRoll: pelvis, loinRoll: loin - pelvis, chestRoll: chest - loin, neckRoll: (head - chest) * 0.3, napeRoll: (head - chest) * 0.35, headRoll: (head - chest) * 0.35,
        y: -0.018 * on, neckPitch: 0.1 - 0.35 * on, headPitch: -0.2 + 0.1 * on, lids: 0.04 + 0.9 * on,
        earL: 0.5 * roll(0.05), earR: -0.5 * roll(0.05), earsBack: 0.35 * on, tailYaw: 0.4 * roll(0.24), tailLift: 0.95 - 0.35 * on,
        LFx: -0.02 * on, RFx: 0.02 * on, LHx: -0.02 * on, RHx: 0.02 * on,
    };
}

function walking(t: number, phase: number): Posture
{
    return {
        y: -0.008 + 0.005 * wave(2 * phase + 0.1), x: 0.008 * wave(phase + 0.1),
        pelvisRoll: 0.045 * wave(phase + 0.05), pelvisYaw: 0.05 * wave(phase + 0.3), loinYaw: -0.05 * wave(phase + 0.3),
        chestRoll: -0.06 * wave(phase + 0.3), chestYaw: -0.03 * wave(phase + 0.1),
        neckPitch: 0.02 + 0.03 * wave(2 * phase + 0.35), napePitch: 0.04, headPitch: -0.12 - 0.03 * wave(2 * phase + 0.25),
        tailLift: 0.72, tailCurl: 0.4, tailYaw: 0.1 * wave(phase + 0.2), jaw: 0.1, lids: 0.06,
        headYaw: 0.06 * wave(t / 4.1),
    };
}

function trotting(_t: number, phase: number): Posture
{
    return {
        y: -0.012 + 0.013 * wave(2 * phase - 0.12), pelvisPitch: 0.02 * wave(2 * phase),
        pelvisRoll: 0.03 * wave(phase), pelvisYaw: 0.05 * wave(phase + 0.25), loinYaw: -0.045 * wave(phase + 0.25), chestRoll: -0.03 * wave(phase), chestYaw: -0.035 * wave(phase + 0.25),
        // The neck stretches forwards, the eyes stay on the trail.
        neckPitch: -0.42 + 0.03 * wave(2 * phase + 0.2), napePitch: -0.16, headPitch: 0.5 - 0.03 * wave(2 * phase + 0.1),
        tailLift: 0.42, tailCurl: 0.26, tailYaw: 0.07 * wave(phase), jaw: 0.34 + 0.05 * wave(2 * phase), tongue: 0.75, earsBack: 0.14, lids: 0.08,
    };
}

/** The back rounds as the hind legs swing under and stretches as they push. */
function galloping(_t: number, phase: number): Posture
{
    const curl = wave(phase + 0.36);
    const nod = wave(phase + 0.3);
    return {
        y: -0.024 + 0.032 * wave(phase + 0.32), z: 0.012 * curl,
        pelvisPitch: 0.08 + 0.23 * curl, loinPitch: -0.27 * curl, chestPitch: -0.09 - 0.12 * curl,
        // Head and neck reach ahead. They dip as the hind legs swing under and rise as the body stretches.
        neckPitch: -0.42 - 0.07 * nod, napePitch: -0.16 - 0.06 * nod, headPitch: 0.52 + 0.2 * nod,
        pelvisYaw: 0.03, chestYaw: -0.03,
        tailLift: 0.08 - 0.12 * curl, tailCurl: 0.13 + 0.05 * wave(phase + 0.1), jaw: 0.5 + 0.07 * curl, tongue: 1, earsBack: 0.62, lids: 0.12,
    };
}

const walk: Gait = { speed: 0.95, stride: 0.66, stance: 0.6, lands: [0.25, 0.75, 0, 0.5], lift: [0.05, 0.036] };
const trot: Gait = { speed: 2.4, stride: 1.02, stance: 0.39, lands: [0, 0.5, 0.5, 0], lift: [0.085, 0.062] };
const gallop: Gait = { speed: 6.4, stride: 1.95, stance: 0.235, lands: [0.42, 0.54, 0, 0.11], lift: [0.12, 0.095] };

/** Everything it can do, in the order of the buttons. */
export const moves: readonly Move[] = [
    { name: "stand", label: "Stand", into: 0.55, at: standing },
    { name: "look", label: "Look", into: 0.45, at: looking },
    { name: "sit", label: "Sit", into: 0.85, at: sitting },
    { name: "howl", label: "Howl", into: 0.85, at: howling },
    { name: "wag", label: "Wag", into: 0.4, at: wagging },
    { name: "bow", label: "Play bow", into: 0.5, at: bowing },
    { name: "shake", label: "Shake", into: 0.4, at: shaking },
    { name: "walk", label: "Walk", into: 0.6, gait: walk, at: walking },
    { name: "trot", label: "Trot", into: 0.7, gait: trot, at: trotting },
    { name: "gallop", label: "Gallop", into: 0.8, gait: gallop, at: galloping },
    {
        name: "turn", label: "Turn", into: 0.7, gait: trot, turning: 1.25,
        at: (t, phase) => ({ ...trotting(t, phase), x: -0.02, pelvisRoll: 0.09, loinYaw: 0.1, chestYaw: 0.12, neckYaw: 0.14, napeYaw: 0.1, headYaw: 0.14, headRoll: -0.08, tailYaw: 0.16 }),
    },
];
