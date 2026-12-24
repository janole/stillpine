import { Matrix4, Quaternion, Vector3 } from "three/webgpu";

import type { Arm } from "./arm-pose.ts";
import { reachArm } from "./arm-pose.ts";
import type { AxeFrame } from "./axe.ts";
import { swingTimes } from "./axe.ts";
import { edgeDrop, edgeReach, gripBelow, handleBend } from "./axe-shape.ts";

// Where the axe is held through a swing. It is a rigid thing turning about the lower hand, so its
// edge always stands square to its handle and comes round the arc edge first. A right-handed swing
// at something ahead comes from the right: when it lands, the hands are to the left of the head.

/** The lower hand and how the axe is turned about it, seen from the camera. The handle runs up +y to the head, the edge looks along +x. */
export interface Hold
{
    grip: Vector3;
    turn: Quaternion;
}

const turned = (edge: Vector3, shaft: Vector3): Quaternion =>
{
    const y = shaft.clone().normalize();
    const x = edge.clone().addScaledVector(y, -edge.dot(y)).normalize();
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
};

const hold = (head: readonly [number, number, number], shaft: readonly [number, number, number], edge: readonly [number, number, number]): Hold =>
{
    const along = new Vector3(...shaft).normalize();
    return { grip: new Vector3(...head).addScaledVector(along, -gripBelow), turn: turned(new Vector3(...edge), along) };
};

const ready = hold([0.28, -0.14, -0.68], [-0.12, 0.85, -0.45], [-0.45, -0.3, -0.8]);
const lowered = hold([0.42, -0.95, -0.5], [0.1, 0.9, -0.2], [-0.45, -0.3, -0.8]);
const lifted = hold([0.4, 0.2, -0.5], [0.42, 0.85, 0.3], [-0.45, 0.15, -0.85]);
const missed = hold([0.02, -0.3, -1], [0.75, 0.13, -0.6], [-0.55, -0.35, -0.83]);
const through = hold([-0.95, -0.6, -0.75], [-0.75, -0.15, -0.65], [-0.6, -0.2, 0.75]);

const degrees = Math.PI / 180;
// The way of the blow, to the left of straight ahead: the arc about hands that are nearer than the
// head. Close to a trunk they would end up behind the back, so there it comes in straighter.
const across = 35 * degrees;
// How far from square to the trunk it may come in for that.
const mostAslant = 40 * degrees;
// How far to the left it may come at all, even into a notch still further round: beyond, the elbows give out.
const farthest = 55 * degrees;
// The handle from level, so the edge lies across the grain.
const lowest = -20 * degrees;
const highest = 38 * degrees;
// The room a fist needs above the ground.
const knuckles = 0.11;
// How far round the arc a blow comes, and how far back along it the edge is drawn out.
const arc = 80 * degrees;
const drawn = 25 * degrees;
// The edge stays in the wood for a moment, and springs off what it cannot cut.
const stuck = 0.13;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

const smooth = (t: number): number =>
{
    const u = clamp(t, 0, 1);
    return u * u * (3 - 2 * u);
};

const between = (a: Hold, b: Hold, t: number): Hold => ({ grip: a.grip.clone().lerp(b.grip, t), turn: a.turn.clone().slerp(b.turn, t) });

/** The same hold with the axe turned back about the hand by an angle, against the way of its edge. */
const back = ({ grip, turn }: Hold, angle: number): Hold =>
    ({ grip, turn: turn.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle)) });

/** The end of a blow: the edge in what it met. `seen` places the camera in the world. */
export function contactHold({ at, out, slant, above }: NonNullable<AxeFrame["aim"]>, seen: Matrix4): Hold
{
    const up = new Vector3(0, 1, 0);
    const right = new Vector3().setFromMatrixColumn(seen, 0).setY(0).normalize();
    const ahead = up.clone().cross(right);
    const point = new Vector3(...at);
    const eye = new Vector3().setFromMatrixPosition(seen);
    // Where the hands like to be: in front of the belly and below the blow, which also keeps the
    // handle's end out of sight, but above something on the ground.
    const hands = eye.clone().addScaledVector(ahead, 0.35).addScaledVector(right, -0.1).setY(Math.min(eye.y - 0.75, point.y + (slant === undefined ? 0.25 : -0.3)));
    const reach = point.clone().sub(hands);
    const shaft = new Vector3();
    const edge = new Vector3();
    if (slant === undefined)
    {
        // Down onto it, wherever the hands are.
        shaft.copy(reach).addScaledVector(ahead, Math.max(0, 0.3 - reach.dot(ahead))).normalize();
        edge.set(0, -1, 0).addScaledVector(shaft, shaft.y).normalize();
    }
    else
    {
        const into = new Vector3(-out[0], 0, -out[1]);
        const square = Math.atan2(-into.dot(right), into.dot(ahead));
        // Hardly from the other side of square, where the handle would lie in the trunk.
        const way = clamp(across * smooth((point.clone().sub(eye).dot(ahead) - 0.25) / 0.65), Math.min(square, farthest), square + mostAslant);
        const level = ahead.clone().multiplyScalar(Math.cos(way)).addScaledVector(right, -Math.sin(way));
        edge.copy(level).multiplyScalar(Math.cos(slant)).addScaledVector(up, -Math.sin(slant));
        const side = level.clone().cross(up);
        const rise = side.clone().cross(edge);
        // The lower hand stays off the ground.
        const drop = above === undefined ? Infinity : (above - knuckles) / gripBelow;
        const steepest = Math.min(highest, Math.asin(clamp(drop / rise.y, -1, 1)));
        const lift = clamp(Math.atan2(reach.dot(rise), Math.max(0.2, reach.dot(side))), lowest, steepest);
        shaft.copy(side).multiplyScalar(Math.cos(lift)).addScaledVector(rise, Math.sin(lift));
    }
    const sunk = slant === undefined ? 0.015 : 0.03;
    const grip = point.addScaledVector(edge, sunk - edgeReach).addScaledVector(shaft, edgeDrop - gripBelow);
    const inverse = seen.clone().invert();
    const facing = new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(inverse));
    return { grip: grip.applyMatrix4(inverse), turn: facing.multiply(turned(edge, shaft)) };
}

/** How the axe is held `swing` seconds into a blow that ends at `contact`, or goes past if it met nothing. */
export function swingHold(swing: number, contact: Hold | undefined, met: AxeFrame["met"]): Hold
{
    const { up, strike, over } = swingTimes;
    const end = contact ?? missed;
    if (swing < up) {return between(ready, lifted, smooth(swing / up));}
    if (swing < strike)
    {
        const u = (swing - up) / (strike - up);
        return between(lifted, back(end, arc * (1 - u ** 1.5)), smooth(u));
    }
    if (!contact)
    {
        const past = strike + 0.13;
        return swing < past ? between(end, through, (swing - strike) / (past - strike)) : between(through, ready, smooth((swing - past) / (over - past)));
    }
    const sticks = met === "notch" || met === "ground" ? stuck : 0.02;
    const u = clamp((swing - strike - sticks) / (over - strike - sticks), 0, 1);
    return between(back(end, drawn * smooth(3 * u)), ready, smooth(u));
}

/** The hold for a frame, coming up from below the view as the axe is raised. */
export function axeHold({ raised, swing, aim, met }: AxeFrame, seen: Matrix4): Hold
{
    const pose = swing === undefined ? ready : swingHold(swing, aim && contactHold(aim, seen), met);
    return between(lowered, pose, smooth(raised));
}

// The upper hand above the lower one: at ease, near the head as it goes up, and against the lower hand.
const slides = { ready: 0.53, lifted: 0.56, struck: 0.115 } as const;

/** How far above the lower hand the upper one holds, `swing` seconds into a blow. */
export function upperHand(swing: number | undefined): number
{
    const { up, strike, over } = swingTimes;
    const { ready: rest, lifted: high, struck } = slides;
    if (swing === undefined) {return rest;}
    if (swing < up) {return rest + (high - rest) * smooth(swing / up);}
    if (swing < strike) {return high + (struck - high) * smooth((swing - up) / (strike - up));}
    const free = strike + stuck;
    return struck + (rest - struck) * smooth((swing - free) / (over - free));
}

/** The left arm, whose hand stays at the grip, and the right one, `above` it on the handle. */
export function axeArms({ grip, turn }: Hold, above: number): [Arm, Arm]
{
    const along = new Vector3(0, 1, 0).applyQuaternion(turn);
    const behind = new Vector3(-1, 0, 0).applyQuaternion(turn);
    const on = (height: number) => new Vector3(handleBend(height - gripBelow), height, 0).applyQuaternion(turn).add(grip);
    return [reachArm(-1, on(0), along, behind), reachArm(1, on(above), along, behind)];
}
