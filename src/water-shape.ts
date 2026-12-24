import type { Lake } from "./lakes.ts";
import { smoothstep } from "./noise.ts";
import type { ShoreData, windFetch } from "./shoaling.ts";
import { bendWeight, shoreField } from "./shoaling.ts";
import { originalWaves, waveModes, windHeading } from "./spectrum.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { waveNoise } from "./wave-noise.ts";

// Everything about a lake's surface that stays the same from frame to frame, in plain arrays, so a
// worker can prepare it. One tensor grid keeps all edges shared. Concentrate samples where the
// walker reaches the lake, then grow cells gradually back to the metre grid.
const fine = 0.05;

/** A lake's surface at rest, in lake-local metres with x and z in `uv` as world metres. */
export interface WaterShape
{
    xs: Float32Array;
    zs: Float32Array;
    position: Float32Array;
    uv: Float32Array;
    index: Uint32Array;
    /** Distance to the shoreline, positive in the water. */
    bank: Float32Array;
    coast?: ShoreData;
    /** Absent while the surface stays flat. */
    waves?: {
        /** Vertices the waves move, and the metres they span: left, top, right, bottom. */
        active: Uint32Array;
        bounds: [number, number, number, number];
        /** Weighted sine and cosine of the spatial phase for each active vertex and wave. */
        coefficients: Float32Array;
    };
    /** Boxes around the wet patches in world metres, two corners each. */
    regions: Float32Array;
}

/** A place on the ground. */
export interface Point
{
    x: number;
    z: number;
}

function axis(centre: number, extent: number)
{
    const points = [centre];
    for (const sign of [-1, 1])
    {
        let step = fine;
        for (let distance = step; distance < extent - sign * centre; distance += step)
        {
            points.push(centre + sign * distance);
            if (distance >= 4) {step = Math.min(1, step * 1.15);}
        }
    }
    return Float32Array.from(points.sort((a, b) => a - b));
}

function metres(extent: number)
{
    return Float32Array.from({ length: Math.ceil(2 * extent) + 1 }, (_, i) => i - extent);
}

function spacing(axis: Float32Array, i: number)
{
    const p = axis[i] ?? 0;
    return Math.max(p - (axis[i - 1] ?? p), (axis[i + 1] ?? p) - p);
}

/** The wave modes the water is drawn with, whether or not the grid resolves them. */
export function surfaceModes(seed: number, { radius }: Lake, water: WaterConditions)
{
    return water.waves === "spectrum" ? waveModes(seed, radius) : originalWaves.map(({ length, turn }) =>
    {
        const k = 2 * Math.PI / length;
        return { angle: windHeading() + turn, k, omega: Math.sqrt(9.81 * k), phase: 0 };
    });
}

/** Those long enough for the finest cells, longest first. */
export function resolvedModes(seed: number, lake: Lake, water: WaterConditions)
{
    return surfaceModes(seed, lake, water).filter(({ k }) => 2 * Math.PI / k > 3 * fine);
}

/** Lays out the surface with its finest cells around `focus` in world metres. */
export function shapeWater(terrain: Terrain, lake: Lake, water: WaterConditions, fetch: ReturnType<typeof windFetch>, focus: Point): WaterShape
{
    const moving = water.displacement === "mesh";
    // Overlap dry ground so the terrain itself cuts the outline.
    const xs = moving ? axis(focus.x - lake.x, lake.radius + 21) : metres(lake.radius + 20);
    const zs = moving ? axis(focus.z - lake.z, lake.radius + 21) : metres(lake.radius + 20);
    const count = xs.length * zs.length;
    const position = new Float32Array(3 * count);
    const uv = new Float32Array(2 * count);
    const bank = new Float32Array(count);
    for (const [j, z] of zs.entries())
    {
        for (const [i, x] of xs.entries())
        {
            const n = j * xs.length + i;
            const wx = lake.x + x;
            const wz = lake.z + z;
            position.set([x, 0, z], 3 * n);
            uv.set([wx, wz], 2 * n);
            bank[n] = -lake.shore(wx, wz);
        }
    }
    const rest = { xs, zs, bank };
    const coast = water.shore === "fetch" || water.shore === "shoal" ? shoreField(terrain, lake, fetch, water.shore === "shoal", rest) : undefined;
    return {
        ...rest, position, uv, coast,
        index: triangles(xs.length, zs.length),
        waves: moving ? spatialPhases(terrain.seed, lake, water, rest, coast?.field) : undefined,
        regions: wetRegions(lake, rest),
    };
}

function triangles(columns: number, rows: number)
{
    const index = new Uint32Array(6 * (columns - 1) * (rows - 1));
    let n = 0;
    for (let j = 0; j < rows - 1; j++)
    {
        for (let i = 0; i < columns - 1; i++)
        {
            const a = j * columns + i;
            const b = a + columns;
            index.set([a, b, a + 1, b, b + 1, a + 1], n);
            n += 6;
        }
    }
    return index;
}

function spatialPhases(seed: number, lake: Lake, water: WaterConditions, { xs, zs, bank }: Pick<WaterShape, "xs" | "zs" | "bank">, field?: Float32Array)
{
    const spectrum = water.waves === "spectrum";
    const waves = resolvedModes(seed, lake, water).map(({ angle, k }) => ({ dx: Math.cos(angle), dz: Math.sin(angle), k }));
    const longest = 2 * Math.PI / (waves[0]?.k ?? Infinity);
    const active: number[] = [];
    const phases: number[] = [];
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const [j, z] of zs.entries())
    {
        const row = spacing(zs, j);
        for (const [i, x] of xs.entries())
        {
            const index = j * xs.length + i;
            const distance = bank[index] ?? 0;
            const step = Math.max(spacing(xs, i), row);
            // Reject wavelengths below three cells and admit them fully at five.
            if (distance <= 0 || step * 3 >= longest) {continue;}
            active.push(index);
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, z);
            bottom = Math.max(bottom, z);
            const wx = lake.x + x;
            const wz = lake.z + z;
            const px = spectrum ? wx + 0.085 * waveNoise(wx, wz) : wx;
            const pz = spectrum ? wz + 0.085 * waveNoise(wx + 17.3, wz + 17.3) : wz;
            const advance = field?.[4 * index + 1] ?? 0;
            const envelope = field ? 1 : smoothstep(0, 6, distance);
            for (const { dx, dz, k } of waves)
            {
                const projection = bendWeight(k) * (dx * x + dz * z) / lake.radius;
                const bend = advance * projection;
                // Keep the grid filter conservative where the shelf compresses crests.
                const compression = field && advance ? Math.max(1, Math.hypot(
                    dx + projection * (field[4 * index + 2] ?? 0), dz + projection * (field[4 * index + 3] ?? 0),
                )) : 1;
                const weight = envelope * smoothstep(3, 5, 2 * Math.PI / (k * step * compression));
                const angle = k * (px * dx + pz * dz + bend);
                phases.push(weight * Math.sin(angle), weight * Math.cos(angle));
            }
        }
    }
    const bounds: [number, number, number, number] = [left, top, right, bottom];
    return { active: Uint32Array.from(active), bounds, coefficients: Float32Array.from(phases) };
}

// Cull small wet patches independently. The grid also extends well under dry land.
function wetRegions(lake: Lake, { xs, zs, bank }: Pick<WaterShape, "xs" | "zs" | "bank">)
{
    const regions = new Map<string, [number, number, number, number]>();
    for (const [n, distance] of bank.entries())
    {
        if (distance <= 0) {continue;}
        const x = lake.x + (xs[n % xs.length] ?? 0);
        const z = lake.z + (zs[Math.floor(n / xs.length)] ?? 0);
        const key = Math.floor(x / 6) + "," + Math.floor(z / 6);
        const box = regions.get(key);
        if (!box) {regions.set(key, [x, z, x, z]);}
        else
        {
            box[0] = Math.min(box[0], x);
            box[1] = Math.min(box[1], z);
            box[2] = Math.max(box[2], x);
            box[3] = Math.max(box[3], z);
        }
    }
    // Include adjacent triangles and all vertical motion.
    return Float32Array.from([...regions.values()].flatMap(([left, top, right, bottom]) =>
        [left - 1, lake.level - 0.1, top - 1, right + 1, lake.level + 0.1, bottom + 1]));
}
