import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";

// The base map, sampled once from the terrain: shaded relief with forest, clear-cuts and bog as
// pixels, and the lake as two outlines that stay sharp at any zoom. Pure, for the worker and the
// Node tests. The roads are drawn over it from the network's own links.

/** The base map and the lake's outlines. */
export interface Survey
{
    /** Pixels per edge. */
    size: number;
    /** RGBA rows from north to south, west to east. */
    pixels: Uint8ClampedArray<ArrayBuffer>;
    /** Closed outlines as x, z pairs in metres: the waterline and where the bed drops away. */
    shore: Float32Array<ArrayBuffer>;
    deep: Float32Array<ArrayBuffer>;
    /** Milliseconds taken to sample it. */
    buildMs: number;
}

const forest = [176, 201, 158] as const;
const felled = [229, 219, 178] as const;
const marsh = [178, 199, 184] as const;
const reeds = [116, 156, 158] as const;

/** Points around the lake. */
const outlinePoints = 360;

/** The direction from the lake's middle to point `i`, and how far off the waterline is, where the shore distance is exact. */
function bankAt({ lake, shore }: Terrain, i: number): [x: number, z: number, radius: number]
{
    const x = Math.cos(i * 2 * Math.PI / outlinePoints);
    const z = Math.sin(i * 2 * Math.PI / outlinePoints);
    return [x, z, lake.radius - shore(lake.x + lake.radius * x, lake.z + lake.radius * z)];
}

/** The waterline alone, as x, z pairs in metres; quick enough for the main thread. */
export function shoreline(terrain: Terrain): Float32Array<ArrayBuffer>
{
    const { lake } = terrain;
    const points = new Float32Array(outlinePoints * 2);
    for (let i = 0; i < outlinePoints; i++)
    {
        const [x, z, radius] = bankAt(terrain, i);
        points.set([lake.x + radius * x, lake.z + radius * z], i * 2);
    }
    return points;
}

/** The waterline, and where the bed drops away on the way in from it. */
function lakeOutlines(terrain: Terrain)
{
    const { lake, waterLevel } = terrain;
    const shore = shoreline(terrain);
    const deep = new Float32Array(outlinePoints * 2);
    for (let i = 0; i < outlinePoints; i++)
    {
        const [x, z, radius] = bankAt(terrain, i);
        let inner = radius;
        while (inner > 1 && waterLevel - terrain.height(lake.x + inner * x, lake.z + inner * z) < 1.2) {inner -= 0.25;}
        deep.set([lake.x + inner * x, lake.z + inner * z], i * 2);
    }
    return { shore, deep };
}

/** Sample the whole world for the terrain's seed and lakebed, at two metres per pixel by default. */
export function surveyWorld(terrain: Terrain, size = 1024): Survey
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
            // Light from the north-west, exaggerated since the land is gentle.
            const slope = (height(i + 1, j) - height(i - 1, j) + height(i, j + 1) - height(i, j - 1)) / (2 * step);
            const shade = 1 + 0.26 * Math.tanh(slope * 2.6);
            const bog = smoothstep(0.08, 0.3, terrain.bog(x, z));
            const open = terrain.clearCut(x, z);
            // The same field that thins the trees, with a little grain for the crowns.
            const crowns = open ? 1 : 1 - 0.045 * stand(x / 30, z / 30) + 0.05 * (random() - 0.5);
            // Broken level strokes, as printed maps mark wet ground.
            const stroke = bog > 0.5 && j % 5 === 0 && (i + 7 * (j / 5 % 3)) % 14 < 9;
            const ground = open ? felled : forest;
            for (let c = 0; c < 3; c++)
            {
                const land = (ground[c] ?? 0) * (1 - bog) + (marsh[c] ?? 0) * bog;
                pixels[(j * size + i) * 4 + c] = (stroke ? reeds[c] ?? 0 : land) * shade * crowns;
            }
            pixels[(j * size + i) * 4 + 3] = 255;
        }
    }
    const outlines = lakeOutlines(terrain);
    return { size, pixels, ...outlines, buildMs: performance.now() - start };
}
