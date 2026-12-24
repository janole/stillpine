import type { Curves } from "./bow.ts";
import type { Break, Edits } from "./edits.ts";
import { fallenSolids, ramp, rampEnd, rampSlope, rampWidth } from "./fallen.ts";
import type { Patch } from "./floor-placement.ts";
import { floorStoneSize } from "./floor-placement.ts";
import type { placeStones } from "./gravel.ts";
import { stoneRotation } from "./gravel.ts";
import { breakHeight, restingStem, stemReach } from "./stem.ts";
import type { TreeSpot } from "./tree-placement.ts";

// What the drawn features contribute to the physics world, in the same metres and transforms as
// their meshes: trunks as tapered capsules and stones as scaled, rotated icosahedra. Layers push
// these into the layer context, so `?off=` takes a feature's colliders out with its meshes. Pure,
// so the Node tests build the same world as the page.

/** A trunk standing on the ground: a capsule tapering from the root flare towards the crown. */
export interface TrunkSolid
{
    kind: "trunk";
    /** The tree's id in the change log. */
    id?: string;
    x: number;
    /** Ground height at the trunk's centre. */
    y: number;
    z: number;
    bottomRadius: number;
    topRadius: number;
    /** Height of the tapered part above the ground. */
    length: number;
    /** The tree's size and turn, for how it falls and lies. */
    tree?: Sapling;
    /** Slim enough for a heavy vehicle to push over. */
    young?: boolean;
}

/** A tree's size and turn, as placed. */
export type Sapling = Pick<TreeSpot, "radius" | "height" | "turn">;

/** A stone: the unit icosahedron scaled per axis, then turned by a YXZ Euler rotation, as three.js does. */
export interface StoneSolid
{
    kind: "stone";
    /** The stone's id in the change log. */
    id?: string;
    x: number;
    y: number;
    z: number;
    scale: readonly [number, number, number];
    rotation: readonly [number, number, number];
}

/** What a cut leaves of a trunk: an upright cylinder on the ground. */
export interface StumpSolid
{
    kind: "stump";
    id?: string;
    x: number;
    y: number;
    z: number;
    radius: number;
    length: number;
}

/** Broken wood a foot steps over and a wheel rolls over: a low hull through points in world metres. */
export interface DebrisSolid
{
    kind: "debris";
    id?: string;
    x: number;
    z: number;
    points: readonly (readonly [number, number, number])[];
}

/** A piece of a felled trunk, tapering between two points in world metres. */
export interface LogSolid
{
    kind: "log";
    id?: string;
    x: number;
    z: number;
    from: readonly [number, number, number];
    to: readonly [number, number, number];
    radii: readonly [number, number];
}

/** Anything static the physics world collides with besides the ground. */
export type Solid = TrunkSolid | StoneSolid | StumpSolid | DebrisSolid | LogSolid;

// Road chips smaller than this are gravel in the texture, not something a foot or wheel meets.
const smallestRoadStone = 0.025;
// The walker already keeps this much clear of a trunk's drawn radius for the flare.
const flare = 1.15;
// Above three quarters of its height a stem is about a quarter of its base and among branches.
const trunkReach = 0.75;
const topTaper = 0.28;

/** Trunks at the tree footprints, standing on the given ground height. */
export function trunkSolids(trees: readonly TreeSpot[], height: (x: number, z: number) => number): TrunkSolid[]
{
    return trees.map(tree => ({
        kind: "trunk",
        id: tree.id,
        x: tree.x,
        y: height(tree.x, tree.z),
        z: tree.z,
        bottomRadius: tree.radius * flare,
        topRadius: tree.radius * topTaper,
        length: tree.height * trunkReach,
        tree: { radius: tree.radius, height: tree.height, turn: tree.turn },
        ...tree.young && { young: true },
    }));
}

/** The road's loose stones large enough to feel underfoot. */
export function roadStoneSolids(stones: ReturnType<typeof placeStones>): StoneSolid[]
{
    return stones.filter(stone => stone.radius >= smallestRoadStone).map(stone => ({
        kind: "stone",
        id: stone.id,
        x: stone.x,
        y: stone.y,
        z: stone.z,
        scale: [stone.radius, stone.rise, stone.breadth],
        rotation: stoneRotation(stone.turn),
    }));
}

/** The forest floor's stones at full size. */
export function floorStoneSolids(patches: readonly Patch[]): StoneSolid[]
{
    return patches.filter(patch => patch.kind === "stone").map(patch => ({
        kind: "stone",
        id: patch.id,
        x: patch.x,
        y: patch.y,
        z: patch.z,
        scale: [floorStoneSize[0] * patch.scale, floorStoneSize[1] * patch.scale, floorStoneSize[2] * patch.scale],
        rotation: [0, patch.turn, patch.tilt],
    }));
}

/** What is left of a seeded collider after the change log: itself, a stump, felled or broken wood or nothing. `height` is the ground's, `curves` the drawn trunks'. */
export function solidAfter(edits: Pick<Edits, "of">, height?: (x: number, z: number) => number, curves?: Curves): (solid: Solid) => Solid[]
{
    return solid =>
    {
        const edit = solid.id === undefined ? undefined : edits.of(solid.id);
        if (!edit || edit.kind === "notch") {return [solid];}
        if (solid.kind !== "trunk") {return [];}
        const { id, x, y, z, bottomRadius, young, tree } = solid;
        if (edit.kind === "cut") {return [{ kind: "stump", id, x, y, z, radius: bottomRadius, length: edit.height }];}
        const ground = height ?? (() => y);
        if (edit.kind === "fell" && tree)
        {
            // The side it falls to is hewn away, so the trunk's end passes lower than the stump's middle.
            const stump: StumpSolid = { kind: "stump", id, x, y, z, radius: bottomRadius, length: edit.height - (edit.falling ? 0.9 : 0.3) * tree.radius };
            return edit.falling ? [stump] : [stump, ...fallenSolids(edit, solid, tree, ground, curves)];
        }
        return edit.kind === "break" && young && tree ? brokenSolids(edit, solid, tree, ground) : [];
    };
}

// What is left of a broken stump's height once a wheel has pressed the torn fibres down.
const pressedStump = 0.1;

function brokenSolids(edit: Break, { id, x, y, z, bottomRadius }: TrunkSolid, young: Sapling, height: (x: number, z: number) => number): DebrisSolid[]
{
    const { base, axis, length } = restingStem(edit, { x, y, z }, young, height);
    const solids: DebrisSolid[] = [];
    const ring = (radius: number, top: number) => Array.from({ length: 8 }, (_, i) =>
        [x + radius * Math.cos(i * Math.PI / 4), top, z + radius * Math.sin(i * Math.PI / 4)] as const);
    const stump = Math.min(pressedStump, breakHeight * young.height);
    solids.push({ kind: "debris", id, x, z, points: [...ring(Math.max(rampWidth, rampSlope * stump), y - 0.05), ...ring(bottomRadius, y + stump)] });
    const across = Math.hypot(axis[0], axis[2]);
    // A stem left standing on its end is nothing to roll over.
    if (across < 0.3) {return solids;}
    const side = [-axis[2] / across, axis[0] / across] as const;
    const section = (share: number) =>
    {
        const [px, py, pz] = [base[0] + axis[0] * share * length, base[1] + axis[1] * share * length, base[2] + axis[2] * share * length];
        return rampEnd([px, py, pz], young.radius * (1 - 0.9 * share), side, height);
    };
    const pieces = 4;
    for (let i = 0; i < pieces; i++)
    {
        const points = ramp(section(i / pieces * stemReach), section((i + 1) / pieces * stemReach));
        if (points) {solids.push({ kind: "debris", id, x, z, points });}
    }
    return solids;
}

const golden = (1 + Math.sqrt(5)) / 2;
const icosahedron = [
    [-1, golden, 0], [1, golden, 0], [-1, -golden, 0], [1, -golden, 0],
    [0, -1, golden], [0, 1, golden], [0, -1, -golden], [0, 1, -golden],
    [golden, 0, -1], [golden, 0, 1], [-golden, 0, -1], [-golden, 0, 1],
].map(([x = 0, y = 0, z = 0]) =>
{
    const length = Math.hypot(x, y, z);
    return [x / length, y / length, z / length] as const;
});

/** A stone's hull points around its centre, scaled but not yet rotated: the vertices three.js's unit icosahedron has. */
export function stoneHull(stone: StoneSolid): [number, number, number][]
{
    const [sx, sy, sz] = stone.scale;
    return icosahedron.map(([x, y, z]) => [x * sx, y * sy, z * sz]);
}

/** A YXZ Euler rotation as a quaternion [x, y, z, w], matching three.js's `Quaternion.setFromEuler`. */
export function eulerQuaternion([x, y, z]: readonly [number, number, number]): [number, number, number, number]
{
    const c1 = Math.cos(x / 2);
    const c2 = Math.cos(y / 2);
    const c3 = Math.cos(z / 2);
    const s1 = Math.sin(x / 2);
    const s2 = Math.sin(y / 2);
    const s3 = Math.sin(z / 2);
    return [
        s1 * c2 * c3 + c1 * s2 * s3,
        c1 * s2 * c3 - s1 * c2 * s3,
        c1 * c2 * s3 - s1 * s2 * c3,
        c1 * c2 * c3 + s1 * s2 * s3,
    ];
}
