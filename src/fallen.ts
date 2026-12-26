import type { Curves } from "./bow.ts";
import type { Fell } from "./edits.ts";
import type { Sapling } from "./forest-solids.ts";
import type { DebrisSolid, LogSolid } from "./solids.ts";
import { restingStem } from "./stem.ts";

// The trunk of a felled tree as a row of round pieces along its curve: for the body that falls and
// for the colliders where it lies. Lengths in metres. Pure.

type Point = readonly [number, number, number];

/** A round section of a trunk, seen from the middle of its lower end before the tree is turned. */
export interface Section
{
    at: Point;
    radius: number;
}

const pieces = 8;
/** Beyond this share of its height a trunk is a twig. */
const reach = 0.94;
/** A thinner trunk is something to step over and roll across, a thicker one stands in the way. */
export const thinTrunk = 0.09;
// A single ray stands in for each tyre, so thin or broken wood gets sloping sides it can climb.
export const rampSlope = 5;
export const rampWidth = 0.25;
// Wood held higher than this is thin crown, not something to step onto.
const highestRamp = 0.32;

/** The sections of a trunk above its stump. */
export function trunkSections({ id, height, radius }: Pick<Sapling, "height" | "radius"> & { id?: string }, stump: number, curves?: Curves): Section[]
{
    const curve = id === undefined ? undefined : curves?.get(id);
    // A little wider at the roots, as drawn.
    const thick = (y: number) => Math.max(0.008, radius * (1 - 0.96 * y / height + 0.45 * Math.exp(-y / (1.6 * radius))));
    const from = stump + thick(stump);
    return Array.from({ length: pieces + 1 }, (_, i) =>
    {
        const y = from + (reach * height - from) * i / pieces;
        const [x, z] = curve?.(y) ?? [0, 0];
        return { at: [x, y - stump, z] as const, radius: thick(y) };
    });
}

/** One end of a low hull over wood lying at `at`, and how high that is above the ground. */
export function rampEnd([x, y, z]: Point, radius: number, [sx, sz]: readonly [number, number], height: (x: number, z: number) => number)
{
    const ground = height(x, z);
    const rise = y + radius - ground;
    const top = Math.min(rise, 2 * radius);
    const wide = Math.max(rampWidth, rampSlope * top);
    const at = (aside: number, level: number) => [x + sx * aside, level, z + sz * aside] as const;
    return { rise, points: [at(-wide, ground - 0.05), at(wide, ground - 0.05), at(-radius * 0.7, ground + top), at(radius * 0.7, ground + top)] };
}

/** Joins two ends into a hull, unless the wood lies in the ground or too high there. */
export function ramp(from: ReturnType<typeof rampEnd>, to: ReturnType<typeof rampEnd>): Point[] | undefined
{
    return Math.min(from.rise, to.rise) < 0.01 || Math.max(from.rise, to.rise) > highestRamp ? undefined : [...from.points, ...to.points];
}

/** The colliders of a felled trunk where it lies: round wood, and ramps over its thin end. */
export function fallenSolids(edit: Fell, foot: { id?: string; x: number; y: number; z: number }, tree: Sapling, height: (x: number, z: number) => number, curves?: Curves): (LogSolid | DebrisSolid)[]
{
    const { id, x, z } = foot;
    const { base, rotation } = restingStem(edit, foot, tree, height, edit.height);
    const sections = trunkSections({ id, height: tree.height, radius: tree.radius }, edit.height, curves).map(({ at, radius }) =>
    {
        const [px, py, pz] = at;
        // Turned by the quaternion: p + 2w(q × p) + 2q × (q × p).
        const { x: qx, y: qy, z: qz, w } = rotation;
        const [cx, cy, cz] = [qy * pz - qz * py, qz * px - qx * pz, qx * py - qy * px];
        const turned = [px + 2 * (w * cx + qy * cz - qz * cy), py + 2 * (w * cy + qz * cx - qx * cz), pz + 2 * (w * cz + qx * cy - qy * cx)] as const;
        return { at: [base[0] + turned[0], base[1] + turned[1], base[2] + turned[2]] as const, radius };
    });
    return sections.slice(1).flatMap((to, i): (LogSolid | DebrisSolid)[] =>
    {
        const from = sections[i] ?? to;
        if ((from.radius + to.radius) / 2 >= thinTrunk) {return [{ kind: "log", id, x, z, from: from.at, to: to.at, radii: [from.radius, to.radius] }];}
        const [dx, dz] = [to.at[0] - from.at[0], to.at[2] - from.at[2]];
        const across = Math.hypot(dx, dz);
        // Hung up in another tree, it is nothing to step on.
        if (across < 0.3 * Math.hypot(across, to.at[1] - from.at[1])) {return [];}
        const side = [-dz / across, dx / across] as const;
        const points = ramp(rampEnd(from.at, from.radius, side, height), rampEnd(to.at, to.radius, side, height));
        return points ? [{ kind: "debris", id, x, z, points }] : [];
    });
}
