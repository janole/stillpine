import type { AxeNoise } from "./axe-sound.ts";
import type { Edits } from "./edits.ts";
import { choppingBand, notchDepth, openedBy } from "./notch.ts";
import type { Contact, Physics } from "./physics.ts";

// Swinging the axe. A swing takes the same time whatever it meets; at the moment the head comes
// round, a ray from the eye through Jolt says what is there. A blow to a standing trunk goes into
// the change log, at the height it was aimed at but no higher or lower than one can chop. Stones
// and the ground turn the axe away. It comes out with the first swing and is put away some seconds
// after the last. It only listens to the mouse and holds nothing the walker could bump into.

/** What the axe met: a trunk it cut, one it brought down, a notch that goes no deeper, dead wood, a stone, the ground, a vehicle or nothing. */
export type StrikeKind = "notch" | "fell" | "hinge" | "wood" | "stone" | "ground" | "body" | "miss";

/** One swing's end. */
export interface Strike
{
    kind: StrikeKind;
    /** The tree it cut. */
    target?: string;
}

/** Where a blow lands, and the horizontal direction out of the trunk there. */
interface Aim
{
    at: readonly [number, number, number];
    out: readonly [number, number];
    /** For a trunk, how steeply the edge comes down into it, in radians from level. */
    slant?: number;
    /** For a trunk, how far above its foot, in metres. */
    above?: number;
}

/** The axe as it is drawn. */
export interface AxeFrame
{
    /** From put away, at zero, to ready in the hands. */
    raised: number;
    /** Seconds into the swing, if there is one. */
    swing?: number;
    aim?: Aim;
    /** What this swing met, once it has. */
    met?: StrikeKind;
}

/** Where the walker looks from. */
export interface Gaze
{
    eye: readonly [number, number, number];
    yaw: number;
    pitch: number;
}

/** Seconds of a swing: up, down onto the target, and over. */
export const swingTimes = { up: 0.3, strike: 0.41, over: 0.95 } as const;
/** From the eye, in metres. */
export const axeReach = 1.8;
const raising = 0.22;
const lingering = 7;
// Blows into one notch take turns: along its upper face, and nearly level to chip that wood out.
const slants = [43 * Math.PI / 180, 6 * Math.PI / 180] as const;
// Matches the root flare the trunk's collider allows for (`solids.ts`).
const flare = 1.15;

const noises: Readonly<Record<Exclude<StrikeKind, "miss">, AxeNoise>> = { notch: "wood", fell: "wood", hinge: "dull", wood: "dull", stone: "stone", ground: "ground", body: "stone" };
// How far a blow nods the head down and rolls it, in radians.
const kicks: Readonly<Record<StrikeKind, number>> = { notch: 0.016, fell: 0.016, hinge: 0.011, wood: 0.011, stone: 0.02, ground: 0.012, body: 0.02, miss: 0 };

function sideOf(x: number, z: number): number
{
    return Math.atan2(z, x) * 180 / Math.PI;
}

/** Puts an axe into the walker's hands. */
export function createAxe(physics: Pick<Physics, "ray">, edits: Edits, { sound, record }: { sound: (noise: AxeNoise) => void; record: () => void })
{
    let raised = 0;
    let idle = Infinity;
    let swing: number | undefined;
    let wanted = false;
    let aim: Aim | undefined;
    let met: StrikeKind | undefined;
    let last: Strike | undefined;
    let swings = 0;
    // The kick as a spring let go with a speed.
    let kick = { angle: 0, speed: 0, roll: 1 };

    const look = ({ eye, yaw, pitch }: Gaze): Contact | undefined =>
        physics.ray(eye, [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)], axeReach);

    /** Where on the thing the head comes down. */
    const aimAt = ({ x, y, z, on }: Contact, { eye }: Gaze): Aim =>
    {
        const trunk = typeof on === "object" && on.kind === "trunk" ? on : undefined;
        const [ox, oz] = trunk ? [x - trunk.x, z - trunk.z] : [eye[0] - x, eye[2] - z];
        const away = Math.hypot(ox, oz) || 1;
        const out = [ox / away, oz / away] as const;
        if (!trunk) {return { at: [x, y, z], out };}
        const height = Math.min(choppingBand.max, Math.max(choppingBand.min, y - trunk.y));
        const radius = trunk.bottomRadius / flare;
        const cut = trunk.id === undefined ? undefined : edits.of(trunk.id);
        const open = cut?.kind === "notch" ? openedBy(cut.marks, { height, side: sideOf(ox, oz) }) : undefined;
        const slant = slants[(open?.hits ?? 0) % 2 === 0 ? 0 : 1];
        if (!open) {return { at: [trunk.x + out[0] * radius, trunk.y + height, trunk.z + out[1] * radius], out, slant, above: height };}
        // Into the bottom of the notch, the way it was opened.
        const angle = open.side * Math.PI / 180;
        const facing = [Math.cos(angle), Math.sin(angle)] as const;
        const left = radius - notchDepth(open.hits, radius);
        return { at: [trunk.x + facing[0] * left, trunk.y + open.height, trunk.z + facing[1] * left], out: facing, slant, above: open.height };
    };

    const strike = (contact: Contact | undefined): Strike =>
    {
        if (!contact) {return { kind: "miss" };}
        const { on } = contact;
        if (typeof on === "string") {return { kind: on };}
        if (on.kind === "stone") {return { kind: "stone" };}
        if (on.kind !== "trunk" || on.id === undefined) {return { kind: "wood" };}
        const edit = edits.strike({ target: on.id, height: contact.y - on.y, side: sideOf(contact.x - on.x, contact.z - on.z) });
        if (!edit) {return { kind: "hinge", target: on.id };}
        record();
        return { kind: edit.kind, target: on.id };
    };

    const stepKick = (step: number) =>
    {
        // Slices keep the spring steady through a long frame.
        for (let left = step; left > 0; left -= 1 / 240)
        {
            const slice = Math.min(left, 1 / 240);
            kick.speed -= (900 * kick.angle + 42 * kick.speed) * slice;
            kick.angle += kick.speed * slice;
        }
        if (Math.abs(kick.angle) < 1e-5 && Math.abs(kick.speed) < 1e-3) {kick = { ...kick, angle: 0, speed: 0 };}
    };

    return {
        /** Swings once more as soon as it can. */
        swing: () => { wanted = true; },
        /** Moves on by `step` seconds. With the button held, one swing follows the other. */
        advance: (step: number, gaze: Gaze, held = false) =>
        {
            stepKick(step);
            if (step <= 0) {return;}
            idle = wanted || held || swing !== undefined ? 0 : idle + step;
            raised = Math.min(1, Math.max(0, raised + (idle < lingering ? step : -step) / raising));
            if ((wanted || held) && swing === undefined && raised === 1)
            {
                wanted = false;
                swing = 0;
                swings++;
                aim = met = undefined;
            }
            if (swing === undefined) {return;}
            const before = swing;
            swing += step;
            if (before < swingTimes.up && swing >= swingTimes.up) {sound("swing");}
            if (before < swingTimes.strike)
            {
                const contact = look(gaze);
                aim = contact && aimAt(contact, gaze);
                if (swing >= swingTimes.strike)
                {
                    last = strike(contact);
                    met = last.kind;
                    if (met !== "miss") {sound(noises[met]);}
                    kick = { angle: kick.angle, speed: kick.speed - kicks[met] * 60, roll: -kick.roll };
                }
            }
            if (swing >= swingTimes.over) {swing = undefined;}
        },
        /** Drops it at once, as when getting into a vehicle. */
        putAway: () =>
        {
            raised = 0;
            idle = Infinity;
            swing = undefined;
            wanted = false;
            kick = { angle: 0, speed: 0, roll: 1 };
        },
        /** What a blow does to the view, in radians. */
        kick: () => ({ pitch: kick.angle, roll: kick.angle * 0.35 * kick.roll }),
        frame: (): AxeFrame | undefined => raised > 0 ? { raised, swing, aim, met } : undefined,
        /** For the checks. */
        state: () => ({ raised, swings, swinging: swing !== undefined, last }),
    };
}
