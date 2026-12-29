import type { Lake, Outline } from "./lakes.ts";
import { radiusAlong } from "./lakes.ts";
import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";

// The base map, sampled once from the terrain: shaded relief with forest, clear-cuts and bog, or
// open highland coloured by height, as pixels, and each lake as outlines that stay sharp at any
// zoom. Pure, for the worker and the Node tests. The roads are drawn over it from the network's
// own links.

/** Closed rings as x, z pairs in metres: around a lake, then around each island. */
type Rings = Float32Array<ArrayBuffer>[];

/** A lake's waterline and where the bed drops away. */
interface LakeOutlines
{
    shore: Rings;
    deep: Rings;
}

/** The base map and the outlines of the lakes. */
export interface Survey
{
    /** Pixels per edge. */
    size: number;
    /** RGBA rows from north to south, west to east. */
    pixels: Uint8ClampedArray<ArrayBuffer>;
    lakes: LakeOutlines[];
    /** Milliseconds taken to sample it. */
    buildMs: number;
}

const forest = [176, 201, 158] as const;
const felled = [229, 219, 178] as const;
const marsh = [178, 199, 184] as const;
const reeds = [116, 156, 158] as const;
// Open ground from the valleys to the passes, and the heights where these colours are reached.
const heath = [200, 195, 152] as const;
const fell = [217, 210, 197] as const;
const heathBelow = 10;
const fellAbove = 125;

/** Points around a lake or an island. */
const outlinePoints = 360;

/** The point at `distance(radius, x, z)` metres on every bearing (x, z) from an outline's middle. */
function ring(outline: Outline, distance = (radius: number, _x: number, _z: number) => radius): Float32Array<ArrayBuffer>
{
    const points = new Float32Array(outlinePoints * 2);
    for (let i = 0; i < outlinePoints; i++)
    {
        const x = Math.cos(i * 2 * Math.PI / outlinePoints);
        const z = Math.sin(i * 2 * Math.PI / outlinePoints);
        const at = distance(radiusAlong(outline, x, z), x, z);
        points.set([outline.x + at * x, outline.z + at * z], i * 2);
    }
    return points;
}

/** A lake's waterline alone; quick enough for the main thread. */
export function shoreline({ bank, islands }: Lake): Rings
{
    return [bank, ...islands].map(outline => ring(outline));
}

/** The waterline, and where the bed drops away on the way in from the bank and out from the islands. */
function lakeOutlines({ height }: Terrain, lake: Lake): LakeOutlines
{
    const drop = 1.2;
    const depth = (x: number, z: number) => lake.level - height(x, z);
    const inwards = (radius: number, x: number, z: number) =>
    {
        while (radius > 1 && depth(lake.x + radius * x, lake.z + radius * z) < drop) {radius -= 0.25;}
        return radius;
    };
    const outwards = (island: Outline) => ring(island, (radius, x, z) =>
    {
        const farthest = radius + 30;
        while (radius < farthest && depth(island.x + radius * x, island.z + radius * z) < drop) {radius += 0.25;}
        return radius;
    });
    return { shore: shoreline(lake), deep: [ring(lake.bank, inwards), ...lake.islands.map(outwards)] };
}

/** Sample the whole world for the terrain's seed and lakebed, at two metres per pixel by default. */
export function surveyWorld(terrain: Terrain, size = 2048): Survey
{
    const start = performance.now();
    const { x: midX, z: midZ, radius } = terrain.bounds;
    const step = 2 * radius / size;
    const at = (i: number, centre: number) => centre - radius + (i + 0.5) * step;
    const heights = new Float32Array(size * size);
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++) {heights[j * size + i] = terrain.height(at(i, midX), at(j, midZ));}
    }

    // The highlands are steep and rough: slopes over a wider span and a softer light keep their hills legible.
    const reach = terrain.wooded ? 1 : Math.max(1, Math.round(16 / step));
    const steepness = terrain.wooded ? 2.6 : 1.6;
    const pixels = new Uint8ClampedArray(size * size * 4);
    const stand = createNoise2(terrain.seed + 303);
    const random = createRandom(terrain.seed + 811);
    const height = (i: number, j: number) => heights[Math.min(size - 1, Math.max(0, j)) * size + Math.min(size - 1, Math.max(0, i))] ?? 0;
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const x = at(i, midX);
            const z = at(j, midZ);
            // Light from the north-west, exaggerated where the land is gentle.
            const slope = (height(i + reach, j) - height(i - reach, j) + height(i, j + reach) - height(i, j - reach)) / (2 * reach * step);
            const shade = 1 + 0.26 * Math.tanh(slope * steepness);
            const bog = smoothstep(0.08, 0.3, terrain.bog(x, z));
            const open = terrain.clearCut(x, z);
            // The same field that thins the trees, with a little grain for the crowns.
            const crowns = open || !terrain.wooded ? 1 : 1 - 0.045 * stand(x / 30, z / 30) + 0.05 * (random() - 0.5);
            // Broken level strokes, as printed maps mark wet ground.
            const stroke = bog > 0.5 && j % 5 === 0 && (i + 7 * (j / 5 % 3)) % 14 < 9;
            const ground = open ? felled : forest;
            const high = smoothstep(heathBelow, fellAbove, height(i, j));
            for (let c = 0; c < 3; c++)
            {
                const dry = terrain.wooded ? ground[c] ?? 0 : (heath[c] ?? 0) * (1 - high) + (fell[c] ?? 0) * high;
                const land = dry * (1 - bog) + (marsh[c] ?? 0) * bog;
                pixels[(j * size + i) * 4 + c] = (stroke ? reeds[c] ?? 0 : land) * shade * crowns;
            }
            pixels[(j * size + i) * 4 + 3] = 255;
        }
    }
    const lakes = terrain.lakes.map(lake => lakeOutlines(terrain, lake));
    return { size, pixels, lakes, buildMs: performance.now() - start };
}
