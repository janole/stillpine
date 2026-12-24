import { BufferGeometry, Float32BufferAttribute, Vector3 } from "three/webgpu";

import type { Side } from "./arm-pose.ts";
import { isoSurface } from "./iso-surface.ts";
import { createNoise2, smoothstep } from "./noise.ts";

// A worn work glove closed round a bar, in metres and in a fist's own space (`arm-pose.ts`): the bar
// runs along y, the thumb is up, the wrist along +z and the back of the right hand along +x. Stout
// fingers with square tips, thumb and palm are melted into one implicit surface. It is solid, so
// nothing shows between it and the bar. Its cuff is laid over the sleeve in `sleeve-shape.ts`.

type Vec = readonly [number, number, number];

/** A piece of a finger: from where, which way, the way its back looks and across, how long and how thick at each end. */
interface Piece
{
    from: Vec;
    along: Vec;
    back: Vec;
    across: Vec;
    long: number;
    thick: readonly [number, number];
    /** Metres of finger before it. */
    before: number;
    tip: boolean;
}

/** A finger as pieces from the knuckle to the tip. */
interface Finger
{
    y: number;
    pieces: readonly Piece[];
    long: number;
}

const sum = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Joins joints to a finger whose back looks away from `middle`. */
function finger(joints: readonly Vec[], thick: readonly number[], middle: (joint: Vec) => Vec): Finger
{
    const pieces: Piece[] = [];
    let before = 0;
    for (const [i, to] of joints.slice(1).entries())
    {
        const from = joints[i] ?? to;
        const along = new Vector3(...to).sub(new Vector3(...from));
        const long = along.length();
        along.divideScalar(long);
        const half = new Vector3(...from).add(new Vector3(...to)).multiplyScalar(0.5);
        const back = half.clone().sub(new Vector3(...middle(half.toArray())));
        back.addScaledVector(along, -back.dot(along)).normalize();
        const across = along.clone().cross(back);
        pieces.push({ from, along: along.toArray(), back: back.toArray(), across: across.toArray(), long, thick: [thick[i] ?? 0, thick[i + 1] ?? 0], before, tip: i === joints.length - 2 });
        before += long;
    }
    return { y: joints[0]?.[1] ?? 0, pieces, long: before };
}

const fingers = [
    { y: 0.0385, r: 0.0141, long: 1 }, { y: 0.0122, r: 0.0146, long: 1.02 },
    { y: -0.0142, r: 0.0141, long: 1 }, { y: -0.0392, r: 0.0129, long: 0.96 },
].map(({ y, r, long }) =>
{
    // Round the bar from the knuckle over its front to the palm.
    const joints = [[20, 0.0395], [84, 0.0395 * long], [150, 0.036 * long], [206, 0.0325]].map(([angle = 0, out = 0], i): Vec =>
    {
        const a = angle * Math.PI / 180;
        return [out * Math.cos(a), y * (1 - 0.02 * i), -out * Math.sin(a)];
    });
    return finger(joints, [1.1, 1.04, 1, 0.95].map(part => part * r), ([, high]) => [0, high, 0]);
});
const thumb = finger([[0.012, 0.024, 0.064], [-0.02, 0.0455, 0.038], [-0.052, 0.0445, 0.012], [-0.0605, 0.0275, -0.013]], [0.0195, 0.0168, 0.0156, 0.0148], () => [0.004, 0.012, 0]);

/** A capsule from one end to the other, with a radius at each. */
type Bone = readonly [ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number];

const palm: Bone[] = [
    ...[0.036, 0.012, -0.012, -0.036].map((y): Bone => [0.0345, y, -0.006, 0.021, 0.6 * y, 0.072, 0.0163, 0.0196]),
    [-0.004, -0.028, 0.036, 0.01, -0.014, 0.072, 0.0194, 0.0196],
    [-0.005, 0.02, 0.042, 0.01, 0.012, 0.072, 0.0194, 0.0196],
    [0.016, 0.01, 0.07, 0.016, 0.003, 0.082, 0.02, 0.012],
    [0.016, -0.01, 0.07, 0.016, -0.003, 0.082, 0.02, 0.012],
];

function toBone(x: number, y: number, z: number, [ax, ay, az, bx, by, bz, ra, rb]: Bone): number
{
    const [dx, dy, dz, px, py, pz] = [bx - ax, by - ay, bz - az, x - ax, y - ay, z - az];
    const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
    return Math.sqrt((px - t * dx) ** 2 + (py - t * dy) ** 2 + (pz - t * dz) ** 2) - ra - (rb - ra) * t;
}

/** The nearer of two surfaces, melted together over `soft` metres. */
function melt(a: number, b: number, soft: number): number
{
    const h = Math.max(0, soft - Math.abs(a - b)) / soft;
    return Math.min(a, b) - h * h * soft / 4;
}

// How far a tip runs on past its last joint, and how round its rim is.
const past = 0.008;
const rim = 0.0065;

/** Distance to one piece: square in section, blunt at the tip, with one broad fold at every joint. */
function toPiece(x: number, y: number, z: number, { from, along, back, across, long, thick, before, tip }: Piece): number
{
    const [px, py, pz] = [x - from[0], y - from[1], z - from[2]];
    const run = px * along[0] + py * along[1] + pz * along[2];
    const u = px * back[0] + py * back[1] + pz * back[2];
    const v = px * across[0] + py * across[1] + pz * across[2];
    const t = Math.min(long, Math.max(0, run));
    const fold = before && Math.abs(run) < 0.012 ? 0.0019 * Math.exp(-((run / 0.0034) ** 2)) : 0;
    const puffed = 0.0007 * Math.sin(Math.PI * t / long);
    const r = thick[0] + (thick[1] - thick[0]) * t / long - fold + puffed;
    const beside = Math.sqrt(Math.sqrt(u ** 4 + v ** 4));
    if (tip && run > 0)
    {
        const [a, b] = [beside - r + rim, run - long - past + rim];
        return Math.sqrt(Math.max(0, a) ** 2 + Math.max(0, b) ** 2) + Math.min(0, Math.max(a, b)) - rim;
    }
    return Math.sqrt(beside ** 2 + (run - t) ** 2) - r;
}

function toFinger(x: number, y: number, z: number, { pieces }: Finger): number
{
    let near = Infinity;
    for (const piece of pieces) {near = near === Infinity ? toPiece(x, y, z, piece) : melt(near, toPiece(x, y, z, piece), 0.003);}
    return near;
}

function toPalm(x: number, y: number, z: number): number
{
    let near = Infinity;
    for (const bone of palm) {near = near === Infinity ? toBone(x, y, z, bone) : melt(near, toBone(x, y, z, bone), 0.014);}
    return near;
}

const uneven = createNoise2(41);

/** Signed distance to the glove in metres, negative inside. */
function gloveAt(x: number, y: number, z: number): number
{
    let front = Infinity;
    for (const each of fingers)
    {
        // No nearer than this, which is all one needs to know of a finger on the other side.
        const apart = Math.abs(y - each.y) - 0.0195;
        front = Math.min(front, apart > 0.012 ? apart : toFinger(x, y, z, each));
    }
    const under = 0.004 - y;
    const hand = melt(melt(toPalm(x, y, z), front, 0.005), under > 0.012 ? under : toFinger(x, y, z, thumb), 0.003);
    if (hand > 0.006 || hand < -0.006) {return hand;}
    // Stiff leather gathers in a few broad folds across the thumb's root and the heel of the hand.
    const folds = 0.0012 * Math.sin(z * 390 + 2.5 * uneven(x * 25, y * 25)) * smoothstep(0.028, 0.05, z) * smoothstep(0.03, 0.01, x);
    // The strap over the knuckles stands off the cloth.
    const strap = 0.0014 * smoothstep(0.024, 0.03, x) * smoothstep(strapEnd + 0.0015, strapEnd - 0.0015, z);
    return hand + folds - strap + 0.0005 * uneven(x * 60 + z * 40, y * 60 - z * 30);
}

const grid = { low: [-0.0815, -0.066, -0.0665], count: [51, 47, 61], cell: 0.0031 } as const;

const strapEnd = 0.014;
// How much of a finger from the knuckle the strap covers, and how much at the tip is leather again.
const strapped = 0.013;
const capped = 0.017;
const thumbCapped = 0.023;

/** What a place on the glove is made of: metres into the cloth from the nearest seam, negative on leather, and metres along that seam. */
function madeOf(x: number, y: number, z: number): [cloth: number, along: number]
{
    let near = toPalm(x, y, z);
    let cloth = Math.min(x - 0.02, z - strapEnd);
    let along = z - strapEnd < x - 0.02 ? y : z;
    for (const each of [...fingers, thumb])
    {
        if (each !== thumb && Math.abs(y - each.y) - 0.0195 > near) {continue;}
        for (const piece of each.pieces)
        {
            const far = toPiece(x, y, z, piece);
            if (far >= near) {continue;}
            near = far;
            const off: Vec = [x - piece.from[0], y - piece.from[1], z - piece.from[2]];
            // Held to the piece, so that it runs on evenly round the outside of a joint.
            const run = piece.before + Math.min(piece.tip ? Infinity : piece.long, Math.max(0, sum(off, piece.along)));
            const side = sum(off, piece.back) - 0.003;
            const ends = Math.min(each.long - (each === thumb ? thumbCapped : capped) + past - run, each === thumb ? Infinity : run - strapped);
            cloth = Math.min(side, ends);
            along = side < ends ? run : sum(off, piece.across);
        }
    }
    return [cloth, along];
}

/** The right glove's vertices with `made` for `glove-wear.ts`: cloth, the way along its seam, open to the light, and handled. */
function sewn(): { positions: number[]; normals: number[]; made: number[]; indices: number[] }
{
    const { positions, indices } = isoSurface(gloveAt, grid);
    const normals: number[] = [];
    const made: number[] = [];
    const h = 0.0008;
    for (let i = 0; i < positions.length; i += 3)
    {
        const [x = 0, y = 0, z = 0] = positions.slice(i, i + 3);
        // The slope from four corners of a cube.
        const a = gloveAt(x + h, y - h, z - h);
        const b = gloveAt(x - h, y - h, z + h);
        const c = gloveAt(x - h, y + h, z - h);
        const d = gloveAt(x + h, y + h, z + h);
        const normal = new Vector3(a - b - c + d, c + d - a - b, b + d - a - c).normalize();
        normals.push(...normal.toArray());
        const reach = 0.009;
        const open = Math.min(1, Math.max(0, gloveAt(x + reach * normal.x, y + reach * normal.y, z + reach * normal.z) / reach));
        // The bar rubs the palm, and the fingertips take hold of everything.
        const handled = smoothstep(0.04, 0.022, Math.hypot(x, z)) + smoothstep(-0.03, -0.055, x);
        made.push(...madeOf(x, y, z), open, Math.min(1, handled));
    }
    return { positions, normals, made, indices };
}

/** A left and a right glove. */
export function gloveShapes(): Record<Side, BufferGeometry>
{
    const { positions, normals, made, indices } = sewn();
    const glove = (side: Side): BufferGeometry =>
    {
        const mirrored = (values: number[]) => side === 1 ? values : values.map((value, i) => i % 3 ? value : -value);
        const geometry = new BufferGeometry();
        geometry.setAttribute("position", new Float32BufferAttribute(mirrored(positions), 3));
        geometry.setAttribute("normal", new Float32BufferAttribute(mirrored(normals), 3));
        geometry.setAttribute("made", new Float32BufferAttribute(made, 4));
        geometry.setIndex(side === 1 ? indices : [...indices].reverse());
        return geometry;
    };
    return { [-1]: glove(-1), 1: glove(1) };
}
