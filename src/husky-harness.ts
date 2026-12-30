import { bodyField, bodyWeights, strongest } from "./husky-shape.ts";
import { smoothstep } from "./noise.ts";

// The racing harness: padded webbing laid over the body of `husky-shape.ts`. Every strap is a path
// of a few places, drawn onto the skin and lifted off it by the thickness of flattened fur. It
// follows the same bones as the skin below, so it bends with the dog. Pure.

type Vec = [number, number, number];

/** One surface with bones, colours linear. */
export interface Webbing
{
    positions: Float32Array;
    normals: Float32Array;
    colours: Float32Array;
    bones: Uint8Array;
    weights: Float32Array;
    indices: number[];
}

/** Where the straps meet above the tail and the tug line is tied, on the standing dog. */
export const tugPoint = [0, 0.549, 0.292] as const;

interface Strap { path: readonly (readonly [number, number, number])[]; closed?: boolean; wide: number }
const mirrored = (wide: number, path: Strap["path"]): Strap[] => [1, -1].map(side => ({ wide, path: path.map(([x, y, z]) => [x * side, y, z] as const) }));
const straps: readonly Strap[] = [
    // Round the base of the neck, deep over the breastbone.
    { wide: 0.03, closed: true, path: [[0, 0.57, -0.12], [0.07, 0.535, -0.135], [0.1, 0.47, -0.175], [0.06, 0.41, -0.225], [0, 0.39, -0.245], [-0.06, 0.41, -0.225], [-0.1, 0.47, -0.175], [-0.07, 0.535, -0.135]] },
    // Round the ribs behind the elbows.
    { wide: 0.022, closed: true, path: [[0, 0.56, 0.02], [0.08, 0.51, 0.02], [0.1, 0.42, 0.015], [0.06, 0.33, 0.01], [0, 0.31, 0.01], [-0.06, 0.33, 0.01], [-0.1, 0.42, 0.015], [-0.08, 0.51, 0.02]] },
    // Along the flanks from the collar to the root of the tail, which take the pull.
    ...mirrored(0.022, [[0.095, 0.475, -0.17], [0.1, 0.47, -0.06], [0.09, 0.475, 0.06], [0.085, 0.495, 0.17], [0.05, 0.53, 0.26], [0, 0.545, 0.292]]),
    // Crossed over the back.
    ...mirrored(0.02, [[0.055, 0.55, -0.125], [0.03, 0.56, -0.04], [0, 0.56, 0.05], [-0.04, 0.55, 0.13], [-0.075, 0.51, 0.2]]),
];
const samples = 0.012;
/** Metres off the skin: as thick as the fur under it is flat. */
const high = 0.0125;
const red: Vec = [0.52, 0.018, 0.022];
const seam: Vec = [0.2, 0.008, 0.012];
const reflective: Vec = [0.72, 0.74, 0.72];

const outwards = (x: number, y: number, z: number): Vec =>
{
    const e = 0.004;
    const n: Vec = [bodyField(x + e, y, z) - bodyField(x - e, y, z), bodyField(x, y + e, z) - bodyField(x, y - e, z), bodyField(x, y, z + e) - bodyField(x, y, z - e)];
    const long = Math.hypot(...n) || 1;
    return [n[0] / long, n[1] / long, n[2] / long];
};
/** The nearest place on the skin, or near enough. */
function onSkin([x, y, z]: Vec): Vec
{
    let p: Vec = [x, y, z];
    for (let i = 0; i < 5; i++)
    {
        const n = outwards(...p);
        const d = bodyField(...p);
        p = [p[0] - n[0] * d, p[1] - n[1] * d, p[2] - n[2] * d];
    }
    return p;
}

/** Evenly spaced places along a strap, on the skin. */
function trace({ path, closed }: Strap): Vec[]
{
    const count = path.length;
    const at = (i: number): readonly [number, number, number] => path[closed ? (i + count) % count : Math.max(0, Math.min(count - 1, i))] ?? [0, 0, 0];
    const out: Vec[] = [];
    for (let i = 0; i < (closed ? count : count - 1); i++)
    {
        const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        const steps = Math.max(2, Math.round(Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]) / samples));
        for (let j = 0; j < steps; j++)
        {
            const t = j / steps;
            // A curve through all the places.
            out.push(onSkin([0, 1, 2].map(k => 0.5 * (2 * (b[k] ?? 0) + ((c[k] ?? 0) - (a[k] ?? 0)) * t + (2 * (a[k] ?? 0) - 5 * (b[k] ?? 0) + 4 * (c[k] ?? 0) - (d[k] ?? 0)) * t ** 2 + (3 * (b[k] ?? 0) - (a[k] ?? 0) - 3 * (c[k] ?? 0) + (d[k] ?? 0)) * t ** 3)) as Vec));
        }
    }
    if (!closed) {out.push(onSkin([...at(count - 1)] as Vec));}
    return out;
}

/** Lays the harness on the body. `pressed` says how flat it holds the fur, for `growCoat`. */
export function huskyHarness(): { webbing: Webbing; pressed: (x: number, y: number, z: number) => number }
{
    const [positions, normals, colours, boneList, weights, indices]: number[][] = [[], [], [], [], [], []];
    const covered: { p: Vec; wide: number }[] = [];
    /** Across a strap: how far out as a share of half its width, how high, and its colour. */
    const profile = [[-1, 0.1, seam], [-0.94, 0.8, seam], [-0.7, 1, red], [-0.16, 1.08, red], [-0.15, 1.1, reflective], [0.15, 1.1, reflective], [0.16, 1.08, red], [0.7, 1, red], [0.94, 0.8, seam], [1, 0.1, seam]] as const;
    for (const strap of straps)
    {
        const line = trace(strap);
        const start = (positions?.length ?? 0) / 3;
        for (const [i, p] of line.entries())
        {
            covered.push({ p, wide: strap.wide });
            const [before, after] = strap.closed ? [line.at(i - 1), line[(i + 1) % line.length]] : [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
            if (!before || !after) {continue;}
            const [tx, ty, tz] = [after[0] - before[0], after[1] - before[1], after[2] - before[2]];
            const n = outwards(...p);
            const aside: Vec = [ty * n[2] - tz * n[1], tz * n[0] - tx * n[2], tx * n[1] - ty * n[0]];
            const long = Math.hypot(...aside) || 1;
            for (const [out, up, colour] of profile)
            {
                const far = out * strap.wide / 2 / long;
                const q = onSkin([p[0] + aside[0] * far, p[1] + aside[1] * far, p[2] + aside[2] * far]);
                const m = outwards(...q);
                positions?.push(...q.map((value, k) => value + (m[k] ?? 0) * high * up));
                const tilt = Math.abs(out) > 0.9 ? 0.9 * Math.sign(out) / long : 0;
                const lit = m.map((value, k) => value + (aside[k] ?? 0) * tilt);
                const size = Math.hypot(...lit) || 1;
                normals?.push(...lit.map(value => value / size));
                colours?.push(...colour);
                const four = strongest(bodyWeights(...q));
                for (let k = 0; k < 4; k++)
                {
                    boneList?.push(four[k]?.[0] ?? 0);
                    weights?.push(four[k]?.[1] ?? 0);
                }
            }
        }
        const across = profile.length;
        for (let i = 0; i < (strap.closed ? line.length : line.length - 1); i++)
        {
            for (let j = 0; j + 1 < across; j++)
            {
                const [a, b] = [start + i * across + j, start + (i + 1) % line.length * across + j];
                indices?.push(a, a + 1, b, a + 1, b + 1, b);
            }
        }
    }
    return {
        webbing: {
            positions: new Float32Array(positions ?? []), normals: new Float32Array(normals ?? []), colours: new Float32Array(colours ?? []),
            bones: new Uint8Array(boneList ?? []), weights: new Float32Array(weights ?? []), indices: indices ?? [],
        },
        pressed: (x, y, z) =>
        {
            let flat = 0;
            for (const { p, wide } of covered)
            {
                const far = Math.hypot(x - p[0], y - p[1], z - p[2]) - wide / 2;
                if (far < 0.032) {flat = Math.max(flat, smoothstep(0.032, 0.004, far));}
            }
            return flat;
        },
    };
}
