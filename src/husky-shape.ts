import type { JointName } from "./husky-rig.ts";
import { boneNumber, joints } from "./husky-rig.ts";
import type { Field, Grid } from "./iso-surface.ts";
import { isoSurface } from "./iso-surface.ts";
import { smoothstep } from "./noise.ts";

// The husky under its coat: trunk with legs and tail, head with ears, and lower jaw, each one
// closed surface melted from round pieces, and which bones every point follows. The coat hides where
// head and trunk overlap. The body is slimmer than the dog, as the fur adds a few centimetres.

type Vec = readonly [number, number, number];

/** One closed skin with its outward directions, up to four bones for each vertex, and how open it lies to the sky. */
export interface Skin
{
    positions: Float32Array;
    normals: Float32Array;
    indices: number[];
    bones: Uint8Array;
    weights: Float32Array;
    open: Float32Array;
}

/** A ball that grows or shrinks from `a` to `b`. */
function cone(p: Vec, a: Vec, b: Vec, ra: number, rb: number): number
{
    const [bx, by, bz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [px, py, pz] = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / Math.max(1e-9, bx * bx + by * by + bz * bz)));
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}

function egg(p: Vec, c: Vec, r: Vec): number
{
    const [x, y, z] = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
    const k = Math.hypot(x / r[0], y / r[1], z / r[2]);
    const g = Math.hypot(x / r[0] ** 2, y / r[1] ** 2, z / r[2] ** 2);
    return g < 1e-6 ? -Math.min(...r) : k * (k - 1) / g;
}

/** The nearer of two surfaces, melted together within `k`. */
function melt(a: number, b: number, k: number): number
{
    const h = Math.max(0, k - Math.abs(a - b)) / k;
    return Math.min(a, b) - h * h * k / 4;
}
const cut = (a: number, b: number, k: number): number => -melt(-a, -b, k);

function trunkField(x: number, y: number, z: number): number
{
    const p = [Math.abs(x), y, z] as const;
    // The back runs level from the withers to the croup, which slopes to the tail.
    let d = cone(p, [0.028, 0.466, 0.19], [0.026, 0.452, 0.272], 0.071, 0.07);
    d = melt(d, cone(p, [0.022, 0.462, -0.07], [0.022, 0.467, 0.18], 0.083, 0.071), 0.03);
    // The belly rises gently from the breastbone, level with the elbows, to the flank.
    d = melt(d, cone(p, [0.012, 0.397, -0.05], [0.018, 0.428, 0.2], 0.09, 0.07), 0.04);
    d = melt(d, egg(p, [0, 0.427, -0.07], [0.092, 0.122, 0.165]), 0.05);
    // Throat and breastbone run down to the forelegs in one line, with no ball ahead of them.
    d = melt(d, cone(p, [0, 0.555, -0.238], [0, 0.385, -0.165], 0.064, 0.064), 0.06);
    d = melt(d, cone(p, [0.012, 0.485, -0.16], [0.006, 0.58, -0.25], 0.076, 0.063), 0.06);
    return melt(d, cone(p, [0, 0.58, -0.25], [0, 0.665, -0.3], 0.068, 0.062), 0.04);
}

function foreleg(p: Vec): number
{
    let d = cone(p, [0.056, 0.485, -0.145], [0.07, 0.385, -0.178], 0.044, 0.041);
    d = melt(d, cone(p, [0.07, 0.385, -0.178], [0.079, 0.275, -0.151], 0.041, 0.029), 0.025);
    d = melt(d, cone(p, joints.fore, joints.wrist, 0.031, 0.0225), 0.012);
    d = melt(d, cone(p, joints.wrist, joints.paw, 0.0235, 0.022), 0.012);
    return melt(d, toes(p, joints.paw, 1), 0.014);
}

function hindleg(p: Vec): number
{
    let d = cone(p, [0.052, 0.445, 0.255], [0.073, 0.32, 0.245], 0.07, 0.036);
    // Loose skin spans from the flank to the knee, and the buttock runs down towards the heel.
    d = melt(d, cone(p, [0.042, 0.42, 0.18], [0.066, 0.345, 0.234], 0.05, 0.034), 0.05);
    d = melt(d, cone(p, [0.054, 0.43, 0.29], [0.073, 0.245, 0.292], 0.055, 0.027), 0.04);
    d = melt(d, cone(p, joints.shin, joints.hock, 0.037, 0.0215), 0.03);
    d = melt(d, cone(p, joints.hock, joints.foot, 0.021, 0.021), 0.015);
    return melt(d, toes(p, joints.foot, 0.94), 0.014);
}

/** Big round snowshoe paws: a pad and four toes, flat underneath. */
function toes(p: Vec, [x, , z]: Vec, size: number): number
{
    let d = egg(p, [x, 0.024, z - 0.008], [0.031 * size, 0.024, 0.036 * size]);
    for (const [i, ahead] of [0.03, 0.043, 0.043, 0.03].entries())
    {
        d = melt(d, egg(p, [x + (i - 1.5) * 0.0165 * size, 0.017, z - ahead * size], [0.0112 * size, 0.0155, 0.0195 * size]), 0.005);
    }
    return cut(d, -(p[1] - 0.001), 0.004);
}

function tailField(p: Vec): number
{
    return cone(p, [0, 0.504, 0.315], [0, 0.512, 0.62], 0.031, 0.013);
}

/** Trunk, legs and tail as one. */
export const bodyField: Field = (x, y, z) =>
{
    const p = [Math.abs(x), y, z] as const;
    let d = trunkField(x, y, z);
    if (z < 0.02) {d = melt(d, foreleg(p), 0.05);}
    else {d = melt(d, hindleg(p), 0.036);}
    return melt(d, tailField(p), 0.03);
};

/** How high the lips meet. The corners of the mouth turn up. */
export const lipLine = (z: number): number => 0.653 + 0.24 * Math.max(0, z + 0.427);

/** Skull, brows, cheeks, muzzle and ears, with room under the muzzle for the jaw. */
export const headField: Field = (x, y, z) =>
{
    const p = [Math.abs(x), y, z] as const;
    let d = egg(p, [0, 0.71, -0.335], [0.086, 0.07, 0.082]);
    d = melt(d, egg(p, [0.046, 0.68, -0.345], [0.046, 0.044, 0.052]), 0.03);
    d = melt(d, cone(p, [0, 0.672, -0.29], [0, 0.64, -0.27], 0.075, 0.07), 0.04);
    // Brow ridge and stop, then a short soft muzzle.
    d = melt(d, egg(p, [0.031, 0.741, -0.386], [0.028, 0.018, 0.021]), 0.022);
    let muzzle = cone(p, [0.009, 0.681, -0.39], [0.006, 0.678, -0.457], 0.037, 0.0285);
    muzzle = melt(muzzle, egg(p, [0.0165, 0.667, -0.452], [0.02, 0.0175, 0.028]), 0.012);
    d = melt(d, muzzle, 0.03);
    // Sockets.
    d = cut(d, -egg(p, [0.0405, 0.7155, -0.424], [0.0175, 0.0145, 0.0185]), 0.008);
    // Room for the jaw.
    const slot = Math.max(y - lipLine(z), z + 0.384, 0.62 - y);
    d = cut(d, -slot, 0.006);
    // Upright ears, rounded at the tip and hollow in front.
    const flat: Vec = [p[0], y, -0.33 + (z + 0.33) * 2.1 + (y - 0.77) * -0.15];
    let ear = cone(flat, [0.05, 0.757, -0.33], [0.066, 0.815, -0.33], 0.035, 0.0085) * 0.62;
    ear = cut(ear, -cone(flat, [0.0525, 0.766, -0.362], [0.065, 0.803, -0.35], 0.025, 0.005) * 0.6, 0.006);
    return melt(d, ear, 0.012);
};

/** The lower jaw, closed against the muzzle. */
export const jawField: Field = (x, y, z) =>
{
    const p = [Math.abs(x), y, z] as const;
    const d = melt(cone(p, [0.012, 0.65, -0.372], [0.004, 0.65, -0.44], 0.0225, 0.0185), egg(p, [0.02, 0.655, -0.37], [0.02, 0.02, 0.03]), 0.02);
    return cut(d, y - lipLine(z) + 0.0008, 0.004);
};

/** Bones along a limb, from the root out. The last takes everything beyond it. */
const limbs = {
    spine: ["pelvis", "loin", "chest", "neck", "nape", "head"],
    foreleg: ["blade", "upper", "fore", "wrist", "paw"],
    hindleg: ["thigh", "shin", "hock", "foot"],
    tail: ["tail0", "tail1", "tail2", "tail3", "tail4", "tail5"],
} as const satisfies Record<string, readonly JointName[]>;
const ends: Record<keyof typeof limbs, Vec> = { spine: [0, 0.72, -0.4], foreleg: [0.074, 0.02, -0.235], hindleg: [0.072, 0.02, 0.285], tail: [0, 0.51, 0.635] };
/** Metres either side of a joint over which one bone hands over to the next. */
const handover = { spine: 0.055, foreleg: 0.026, hindleg: 0.028, tail: 0.025 } as const;

/** Shares of a limb's bones at a point: whichever stretch of the limb is nearest, softly at the joints. */
function along(limb: keyof typeof limbs, p: Vec, share: number, into: Map<number, number>, side: number): void
{
    const names: readonly JointName[] = limbs[limb];
    const points: Vec[] = [...names.map(name => joints[name]), ends[limb]];
    let best = Infinity;
    let where = 0;
    let before = 0;
    const starts: number[] = [];
    for (let i = 0; i < names.length; i++)
    {
        const [a, b] = [points[i] ?? p, points[i + 1] ?? p];
        const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / long ** 2));
        const d = Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1]), p[2] - a[2] - t * (b[2] - a[2]));
        starts.push(before);
        if (d < best) {best = d; where = before + t * long;}
        before += long;
    }
    let left = 1;
    for (let i = names.length - 1; i >= 0; i--)
    {
        // The neck bends furthest: over a short stretch its throat would fold and its mane stand off the withers.
        const soft = names[i] === "neck" ? 0.11 : names[i] === "nape" ? 0.08 : handover[limb];
        const past = i ? smoothstep((starts[i] ?? 0) - soft, (starts[i] ?? 0) + soft, where) : 1;
        const own = left * past;
        left -= own;
        const bone = boneNumber(names[i] ?? "pelvis", side);
        if (own * share > 1e-4) {into.set(bone, (into.get(bone) ?? 0) + own * share);}
    }
}

/** Which bones a point of the body follows, and how much. */
export function bodyWeights(x: number, y: number, z: number): Map<number, number>
{
    const p = [Math.abs(x), y, z] as const;
    const side = x < 0 ? -1 : 1;
    const into = new Map<number, number>();
    const trunk = trunkField(x, y, z);
    const leg = z < 0.02 ? foreleg(p) : hindleg(p);
    const tail = tailField(p);
    const parts = [["spine", trunk, 0.02], [z < 0.02 ? "foreleg" : "hindleg", leg, 0.02], ["tail", tail, 0.012]] as const;
    const least = Math.min(trunk, leg, tail);
    // Nothing on the middle line may follow one leg.
    const shares = parts.map(([limb, d, soft]) => Math.exp((least - d) / soft) * (limb === "tail" || limb === "spine" ? 1 : smoothstep(0.006, 0.05, p[0])));
    const total = shares.reduce((a, b) => a + b, 0) || 1;
    for (const [i, [limb]] of parts.entries()) {along(limb, p, (shares[i] ?? 0) / total, into, side);}
    return into;
}

function headWeights(x: number, y: number): Map<number, number>
{
    const ear = smoothstep(0.762, 0.788, y - 0.2 * Math.max(0, 0.05 - Math.abs(x)));
    const into = new Map([[boneNumber("head", 0), 1 - ear]]);
    if (ear > 0) {into.set(boneNumber("ear", x < 0 ? -1 : 1), ear);}
    return into;
}

/** The four bones that matter most, their shares adding up to 1. */
export function strongest(shares: Map<number, number>): [bone: number, share: number][]
{
    const four = [...shares].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = four.reduce((sum, [, w]) => sum + w, 0) || 1;
    return four.map(([bone, w]) => [bone, w / total]);
}

/** Shapes a field into a skin with bones. */
function skin(field: Field, grid: Grid, weigh: (x: number, y: number, z: number) => Map<number, number>, sky: Field): Skin
{
    const { positions, indices } = isoSurface(field, grid);
    const count = positions.length / 3;
    const made: Skin = {
        positions: new Float32Array(positions), normals: new Float32Array(count * 3), indices,
        bones: new Uint8Array(count * 4), weights: new Float32Array(count * 4), open: new Float32Array(count),
    };
    const e = 0.0015;
    for (let i = 0; i < count; i++)
    {
        const [x, y, z] = [positions[3 * i] ?? 0, positions[3 * i + 1] ?? 0, positions[3 * i + 2] ?? 0];
        const n = [field(x + e, y, z) - field(x - e, y, z), field(x, y + e, z) - field(x, y - e, z), field(x, y, z + e) - field(x, y, z - e)] as const;
        const long = Math.hypot(...n) || 1;
        const [nx, ny, nz] = [n[0] / long, n[1] / long, n[2] / long];
        made.normals.set([nx, ny, nz], 3 * i);
        // How soon other parts of the dog stand in the way.
        let open = 1;
        for (const far of [0.03, 0.07, 0.12]) {open = Math.min(open, 0.25 + 0.75 * Math.max(0, sky(x + nx * far, y + ny * far, z + nz * far) / far));}
        made.open[i] = open;
        for (const [j, [bone, w]] of strongest(weigh(x, y, z)).entries())
        {
            made.bones[4 * i + j] = bone;
            made.weights[4 * i + j] = w;
        }
    }
    return made;
}

const grid = (low: Vec, high: Vec, cell: number): Grid =>
    ({ low, cell, count: [0, 1, 2].map(i => Math.ceil(((high[i] ?? 0) - (low[i] ?? 0)) / cell) + 1) as [number, number, number] });

/** The three skins of the dog. `coarse` makes their triangles that much larger, for a dog seen from further away. */
export function huskySkins(coarse = 1): Record<"body" | "head" | "jaw", Skin>
{
    const whole: Field = (x, y, z) => Math.min(bodyField(x, y, z), headField(x, y, z));
    return {
        body: skin(bodyField, grid([-0.15, -0.012, -0.38], [0.15, 0.76, 0.66], 0.0052 * coarse), bodyWeights, whole),
        head: skin(headField, grid([-0.12, 0.55, -0.52], [0.12, 0.87, -0.18], 0.0031 * coarse), headWeights, whole),
        jaw: skin(jawField, grid([-0.05, 0.615, -0.48], [0.05, 0.67, -0.32], 0.0028 * coarse), () => new Map([[boneNumber("jaw", 0), 1]]), whole),
    };
}
