import { createDisturbances } from "./disturbances.ts";
import { shoreField, windFetch } from "./shoaling.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { waterGrid } from "./water-grid.ts";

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

/** Shared queries of one lake's moving water, with a cheap shoreline lookup. `sample` and the still surface also answer beside the other lakes. */
export function createWaterSampler(terrain: Terrain, conditions?: WaterConditions, lake = terrain.home)
{
    const fetch = windFetch(lake);
    const field = conditions?.shore === "fetch" || conditions?.shore === "shoal"
        ? shoreField(terrain, lake, fetch, conditions.shore === "shoal") : undefined;
    const grid = conditions?.displacement === "mesh" ? waterGrid(terrain, lake, conditions, field) : undefined;
    function sample(x: number, z: number): WaterSample
    {
        const { height: bed, shore: bankDistance } = terrain.surface(x, z);
        const meanLevel = terrain.lakeAt(x, z).level;
        // Reconstructing the bank in world coordinates can put it a few ulps underwater.
        const difference = meanLevel - bed;
        const depth = bankDistance < 0 && difference > 1e-12 ? difference : 0;
        return { wet: depth > 0, meanLevel, bed, depth, bankDistance, flow: [0, 0] };
    }

    function surface(x: number, z: number, time: number)
    {
        return grid?.contact(x, z, time) ?? { height: terrain.lakeAt(x, z).level, normal: [0, 1, 0] as const };
    }

    const disturbances = conditions?.disturbances && conditions.disturbances !== "off" ? createDisturbances(sample) : undefined;
    return { lake, disturbances, meanLevel: lake.level, bankDistance: lake.shore, fetch, field, sample, surface, grid };
}

/** Mean water columns and instantaneous contact surfaces shared by scene layers. */
export type WaterSampler = ReturnType<typeof createWaterSampler>;
