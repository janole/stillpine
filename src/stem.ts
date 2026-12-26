import { Euler, Quaternion, Vector3 } from "three/webgpu";

import type { Bend, Lie } from "./edits.ts";
import type { Sapling } from "./forest-solids.ts";
import { createRandom } from "./noise.ts";

// How a young stem gives way: how hard it holds against a bumper, how far it leans before it
// snaps, the shape it bends into and where a broken one lies. Sizes in metres, forces in newtons.
// Pure, so the page, the colliders and the Node tests agree on every number.

/** A stem breaks at this share of its height, below its first branches. */
export const breakHeight = 0.04;
/** The share of a fallen stem that is thick enough to step on. */
export const stemReach = 0.7;
/** Up to this radius a sapling is brush: it bends flat instead of breaking. */
export const brushRadius = 0.03;
/** Where a bumper pushes, above the ground. */
export const bumperHeight = 0.6;
/** The farthest a stem leans under a vehicle. */
export const flat = 88 * Math.PI / 180;
/** A sapling pressed beyond this lean stays down. */
export const pressed = 60 * Math.PI / 180;

/** Green wood gives way at some 50 MPa; roots and soil yield long before all of that reaches the bumper. */
const strength = 30e6;
const greenWood = 900;
const crownShare = 1.6;

/** Lean at which a stem of this radius snaps: the same strain, so slim ones lean farther. */
export function snapLean(radius: number): number
{
    return Math.min(flat, 0.038 / radius);
}

/** Speed square into the stem that snaps it at once, before it can lean away. */
export function snapSpeed(radius: number): number
{
    return 3 + 53 * Math.max(0, radius - brushRadius);
}

/** Force on the bumper that bends the stem to its limit. */
export function stemForce(radius: number): number
{
    return strength * Math.PI / 4 * radius ** 3 / bumperHeight;
}

/** Mass of the stem with its branches, in kilograms. */
export function stemMass({ radius, height }: Pick<Sapling, "radius" | "height">): number
{
    return greenWood * crownShare * Math.PI * radius ** 2 * height / 3;
}

/**
 * Momentum a snapping stem takes from a vehicle that pushes into it at `speed`: what it takes to
 * throw the stem and to break its fibres, never more than a fifth of what the vehicle has.
 */
export function snapImpulse(stem: Pick<Sapling, "radius" | "height">, speed: number, vehicleMass: number): number
{
    if (speed <= 0) {return 0;}
    const work = stemForce(stem.radius) * bumperHeight * Math.tan(Math.min(1, snapLean(stem.radius))) / 2;
    return Math.min(stemMass(stem) * speed + work / speed, vehicleMass * speed / 5);
}

/** The unit direction a push from `side` degrees goes, on the ground plane. */
export function pushFrom(side: number): [number, number]
{
    const angle = side * Math.PI / 180;
    return [-Math.cos(angle), -Math.sin(angle)];
}

/** The side in degrees that a push in this direction comes from. */
export function sideOf(dx: number, dz: number): number
{
    return Math.atan2(-dz, -dx) * 180 / Math.PI;
}

/** How far a flattened sapling keeps leaning, each a little differently. */
export function laidLean({ index }: Pick<Bend, "index">): number
{
    return (79 + 8 * createRandom(4099 + 7919 * index)()) * Math.PI / 180;
}

const up = new Vector3(0, 1, 0);

/** A tree standing at its turn, then tipped by `lean` in a direction on the ground plane. */
export function tipped(turn: number, dx: number, dz: number, lean: number): Quaternion
{
    return new Quaternion().setFromAxisAngle(new Vector3(dz, 0, -dx), lean).multiply(new Quaternion().setFromAxisAngle(up, turn));
}

const centimetres = 100;
const tenths = 1800 / Math.PI;

/** Writes a broken stem's pose for the change log, seen from the foot of its tree. */
export function lieAt(offset: Vector3, rotation: Quaternion): Lie
{
    const { x, y, z } = new Euler().setFromQuaternion(rotation);
    return [offset.x * centimetres, offset.y * centimetres, offset.z * centimetres, x * tenths, y * tenths, z * tenths];
}

/** Where a broken or felled stem lies: its lower end, the way it points and its length above the `stump`. */
export function restingStem({ side, lie }: { side: number; lie?: Lie }, foot: { x: number; y: number; z: number }, { height: tall, radius, turn }: Sapling, height: (x: number, z: number) => number, stump = breakHeight * tall)
{
    const length = tall - stump;
    let base: [number, number, number];
    let rotation: Quaternion;
    if (lie)
    {
        base = [foot.x + lie[0] / centimetres, foot.y + lie[1] / centimetres, foot.z + lie[2] / centimetres];
        rotation = new Quaternion().setFromEuler(new Euler(lie[3] / tenths, lie[4] / tenths, lie[5] / tenths));
    }
    else
    {
        // Until it has fallen for real, straight away from the push with its broken end on the stump.
        const [dx, dz] = pushFrom(side);
        base = [foot.x + dx * radius, foot.y + stump, foot.z + dz * radius];
        const tip = height(foot.x + dx * length, foot.z + dz * length) + 0.05;
        rotation = tipped(turn, dx, dz, Math.acos(Math.max(-1, Math.min(1, (tip - base[1]) / length))));
    }
    const { x, y, z } = up.clone().applyQuaternion(rotation);
    return { base, rotation, axis: [x, y, z] as [number, number, number], length };
}

// A pressed stem curves over this share of its height and is straight above.
const curve = 0.2;

/**
 * Bends a tree's vertices, or its normals with `turnOnly`, over to `lean` towards (dx, dz) in its own
 * frame. The foot stays upright in the ground and the curve above it keeps the stem's length.
 */
export function bendStem(rest: ArrayLike<number>, heights: ArrayLike<number>, bent: Float32Array, tall: number, lean: number, [dx, dz]: readonly [number, number], turnOnly = false): void
{
    const reach = curve * tall;
    for (let i = 0; i < bent.length; i += 3)
    {
        const [x, y, z] = [rest[i] ?? 0, rest[i + 1] ?? 0, rest[i + 2] ?? 0];
        const along = Math.max(0, heights[i + 1] ?? 0);
        const angle = lean * Math.min(1, along / reach);
        const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
        const out = x * dx + z * dz;
        const across = x * dz - z * dx;
        let forward = out * cos;
        let rise = -out * sin;
        if (turnOnly)
        {
            forward += y * sin;
            rise += y * cos;
        }
        else if (y <= 0 || lean < 1e-6) {forward = out; rise = y;}
        else
        {
            const radius = reach / lean;
            const straight = Math.max(0, along - reach);
            forward += radius * (1 - cos) + straight * sin;
            rise += radius * sin + straight * cos;
        }
        bent[i] = forward * dx + across * dz;
        bent[i + 1] = rise;
        bent[i + 2] = forward * dz - across * dx;
    }
}
