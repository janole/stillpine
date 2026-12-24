import { createDisturbances } from "./disturbances.ts";
import { lakeApproach } from "./route.ts";
import type { FetchMap } from "./shoaling.ts";
import { windFetch } from "./shoaling.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";
import type { WaterConditions } from "./water.ts";
import { waterGrid, waterSurface } from "./water-grid.ts";
import type { Point, WaterShape } from "./water-shape.ts";
import { shapeWater } from "./water-shape.ts";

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

/** What a worker has prepared for a sampler. */
export interface WaterData
{
    shape?: WaterShape;
    fetch?: FetchMap;
}

/** Where the finest cells of the surface lie at first: 5 m ahead of whoever stands at the lake. */
function ahead({ x, z, yaw }: Pose): Point
{
    return { x: x - 5 * Math.sin(yaw), z: z - 5 * Math.cos(yaw) };
}

/** Shared queries of one lake's moving water, with a cheap shoreline lookup. `sample` and the still surface also answer beside the other lakes. */
export function createWaterSampler(terrain: Terrain, conditions?: WaterConditions, lake = terrain.home, ready: WaterData = {})
{
    const fetch = windFetch(lake, 2, ready.fetch);
    function lay(shape: WaterShape, water: WaterConditions)
    {
        const drawn = waterSurface(shape, lake, fetch);
        return { shape, drawn, grid: waterGrid(shape, drawn, lake, water, terrain.seed) };
    }
    let laid = conditions && lay(ready.shape ?? shapeWater(terrain, lake, conditions, fetch, ahead(lakeApproach(terrain, lake))), conditions);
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
        return laid?.grid?.contact(x, z, time) ?? { height: terrain.lakeAt(x, z).level, normal: [0, 1, 0] as const };
    }

    const disturbances = conditions?.disturbances && conditions.disturbances !== "off" ? createDisturbances(sample) : undefined;
    return {
        lake, disturbances, meanLevel: lake.level, bankDistance: lake.shore, fetch, sample, surface,
        /** The surface as drawn, whether or not it moves. */
        get drawn() {return laid?.drawn;},
        get shape() {return laid?.shape;},
        get grid() {return laid?.grid;},
        /** Replaces the surface with one that is finest elsewhere. */
        reshape: (shape: WaterShape) => { laid = conditions && lay(shape, conditions); },
    };
}

/** Mean water columns and instantaneous contact surfaces shared by scene layers. */
export type WaterSampler = ReturnType<typeof createWaterSampler>;
