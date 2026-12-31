import { DataUtils } from "three";

import { lilyPads, padPixels, rootedPlants } from "./aquatic-placement.ts";
import { packLogs, packReeds, packStands, packStones } from "./lake-instances.ts";
import { placeLakebed, shorePebbles, shoreRocks } from "./lakebed-placement.ts";
import type { Lake } from "./lakes.ts";
import { placeReeds, reedDensity } from "./reed-placement.ts";
import { lakeApproach } from "./route.ts";
import { windFetch } from "./shoaling.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { createWaterSampler } from "./water-sampler.ts";
import type { Point } from "./water-shape.ts";
import { shapeWater } from "./water-shape.ts";
import { drawnHeight, treesAround } from "./world-tile.ts";

// Everything a lake needs before the GPU sees it, in typed arrays that move between threads
// without a copy. A worker runs this while the walker is still far away (lake-worker.ts).

/** The settings and layers that decide what a lake is made of. */
export interface LakePlan
{
    water: WaterConditions;
    /** Names of the layers that draw. */
    layers: readonly string[];
}

/** Heights of the bed below the water, `perMetre` samples a metre on a square centred on the lake. */
export function bedDepths(lake: Lake, height: Terrain["height"])
{
    // Fine at a lake one can see across. A large one keeps the size of the map in bounds.
    const perMetre = lake.radius > 80 ? 2 : 4;
    const extent = lake.radius + 20;
    const size = extent * 2 * perMetre + 1;
    const data = new Uint16Array(size * size);
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            // Signed heights, so the zero crossing survives filtering at the bank.
            data[j * size + i] = DataUtils.toHalfFloat(lake.level - height(lake.x - extent + i / perMetre, lake.z - extent + j / perMetre));
        }
    }
    return { data, size, perMetre };
}

/** Places and packs one lake. */
export function buildLake(terrain: Terrain, lake: Lake, { water, layers }: LakePlan)
{
    const start = performance.now();
    // Nothing roots in the sand that people walk and wade on.
    const offSand = <T extends Point>(spots: T[]) => spots.filter(({ x, z }) => !terrain.sand || terrain.sand(x, z, terrain.shore(x, z)) < 0.3);
    const has = (layer: string) => layers.includes(layer);
    const height = has("ground") ? drawnHeight(terrain) : terrain.height;
    const sampler = createWaterSampler(terrain, has("lake") ? water : undefined, lake);
    const approach = lakeApproach(terrain, lake);
    const alpha = water.shallows === "alpha";
    const rocks = shoreRocks(terrain, sampler);

    const dressed = has("lakebed") && has("ground");
    const bed = dressed && water.bed === "shelf" ? placeLakebed(terrain, treesAround(terrain, lake, 24), height, sampler) : undefined;
    const pebbles = dressed && water.gravel === "pebbles" ? shorePebbles(terrain, sampler, height) : [];
    const obstacles = [...rocks, ...bed?.stones ?? []];

    const reeds = has("reeds") && water.reeds && water.reeds !== "off" ? offSand(placeReeds(terrain, sampler, height, approach, obstacles)) : [];
    const planted = has("aquatic") && water.aquatic && water.aquatic !== "off";
    const sparse = water.aquatic === "sparse";
    const roots = planted && (alpha || !has("lake")) ? offSand(rootedPlants(terrain, sampler, height, obstacles, sparse)) : [];
    const rafts = planted && has("lake") ? lilyPads(sampler, approach, obstacles, sparse) : undefined;
    const pads = rafts && offSand(rafts.pads);
    const foam = has("lake") && water.foam && water.foam !== "off";
    return {
        name: lake.name,
        approach,
        shape: sampler.shape,
        rocks: has("lake") ? packStones(rocks, lake.seed, water) : [],
        stones: packStones(bed?.stones ?? [], lake.seed, water),
        logs: bed && packLogs(bed.logs),
        pebbles: packStones(pebbles, lake.seed, water),
        reeds: packReeds(reeds, lake),
        reedDensity: has("lake") && water.reflection !== "planar" ? reedDensity(lake, reeds) : undefined,
        stands: packStands(roots),
        pads: rafts && pads && { centre: rafts.centre, pads, pixels: padPixels(rafts.centre, pads) },
        bed: has("lake") && alpha && water.refraction !== "screen" ? bedDepths(lake, height) : undefined,
        /** Only the foam asks for these again while the lake is drawn. */
        foam: foam ? { rocks, fetch: sampler.fetch.map() } : undefined,
        buildMs: performance.now() - start,
    };
}

/** One lake, ready to draw. */
export type LakeData = ReturnType<typeof buildLake>;

/** Prepares whole lakes, or with a `focus` the surface alone, laid out finest there. */
export function createLakeBuilder(terrain: Terrain, plan: LakePlan)
{
    let wind: { lake: Lake; fetch: ReturnType<typeof windFetch> } | undefined;
    return {
        build: (lake: Lake) => buildLake(terrain, lake, plan),
        shape: (lake: Lake, focus: Point) =>
        {
            if (wind?.lake !== lake) {wind = { lake, fetch: windFetch(lake) };}
            return shapeWater(terrain, lake, plan.water, wind.fetch, focus);
        },
    };
}

/** The buffers inside a prepared value, for handing it to another thread. */
export function buffersOf(value: unknown, found = new Set<ArrayBufferLike>())
{
    if (ArrayBuffer.isView(value)) {found.add(value.buffer);}
    else if (value && typeof value === "object") {for (const part of Object.values(value)) {buffersOf(part, found);}}
    return found;
}
