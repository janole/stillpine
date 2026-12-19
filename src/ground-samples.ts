import type { Terrain } from "./terrain.ts";

// The physics ground: the shared terrain sampler's heights on a half-metre grid over the resident
// walk and lake. Fine enough for the road's crown and ditches, and the same numbers whether a
// worker samples them for the page or a Node test does. Pure.

/** Ground heights, row-major along x then z, `count` per side from `origin` every `spacing` metres. */
export interface GroundSamples
{
    heights: Float32Array;
    count: number;
    spacing: number;
    origin: { x: number; z: number };
}

const spacing = 0.5;

/** Samples the ground square, padded to an even count per side for Jolt's height-field blocks. */
export function groundSamples(terrain: Terrain): GroundSamples
{
    const bounds = terrain.core;
    const span = Math.ceil(2 * bounds.radius / spacing) + 1;
    const count = span + (span % 2);
    const origin = { x: bounds.x - bounds.radius, z: bounds.z - bounds.radius };
    const heights = new Float32Array(count * count);
    for (let j = 0; j < count; j++)
    {
        for (let i = 0; i < count; i++) {heights[i + j * count] = terrain.height(origin.x + i * spacing, origin.z + j * spacing);}
    }
    return { heights, count, spacing, origin };
}
