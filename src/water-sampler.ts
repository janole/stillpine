import type { Terrain } from "./terrain.ts";

// The basin belongs to the terrain. Walkers and plant roots use its mean shoreline
// even when the surface used for floating contacts moves.

/** The water column at world (x, z), in metres relative to the same origin as the terrain. */
export interface WaterSample
{
    /** The waterline itself is dry. */
    wet: boolean;
    meanLevel: number;
    bed: number;
    depth: number;
    /** Radial distance from the bank, positive on land and negative in water. */
    bankDistance: number;
    /** Horizontal current [x, z] in metres per second. */
    flow: [number, number];
}

/** Shared lake queries, with a cheap shoreline lookup for the water grid. */
export function createWaterSampler({ waterLevel: meanLevel, shore, surface: ground }: Terrain)
{
    function sample(x: number, z: number): WaterSample
    {
        const { height: bed, shore: bankDistance } = ground(x, z);
        // Reconstructing the bank in world coordinates can put it a few ulps underwater.
        const difference = meanLevel - bed;
        const depth = difference > 1e-12 ? difference : 0;
        return { wet: depth > 0, meanLevel, bed, depth, bankDistance, flow: [0, 0] };
    }

    // Use the same scene seconds as the shader. Its ripples only affect reflection,
    // so the contact normal stays aligned with the level mesh.
    function surface(_x: number, _z: number, _time: number)
    {
        return { height: meanLevel, normal: [0, 1, 0] as const };
    }

    return { meanLevel, bankDistance: shore, sample, surface };
}

/** Mean water columns and instantaneous contact surfaces shared by scene layers. */
export type WaterSampler = ReturnType<typeof createWaterSampler>;
