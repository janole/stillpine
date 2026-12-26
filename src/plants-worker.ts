import { groundGrid } from "./ground-grid.ts";
import type { PlantRule } from "./plant-placement.ts";
import { packPlants, placePlants } from "./plant-placement.ts";
import type { Verge } from "./roadside-planting.ts";
import { plantings } from "./roadside-planting.ts";
import type { BedProfile, Terrain } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";
import type { Tile } from "./world-tile.ts";

// Started only once someone chooses the mixed plants.
let world: { terrain: Terrain; rules: Partial<Record<Verge, PlantRule>> } | undefined;
let walk: ReturnType<typeof groundGrid>["meshHeight"] | undefined;
addEventListener("message", (event: MessageEvent<{ seed: number; bed: BedProfile; dense: boolean; verge: Verge; tile: Tile }>) =>
{
    const { seed, bed, dense, verge, tile } = event.data;
    world ??= { terrain: createTerrain(seed, bed, undefined, dense), rules: {} };
    const { terrain, rules } = world;
    const rule = rules[verge] ??= plantings[verge](terrain);
    if (tile.core) {walk ??= groundGrid(terrain).meshHeight;}
    const start = performance.now();
    const batches = packPlants(placePlants(terrain, tile, rule, walk));
    postMessage({ tile, verge, batches, buildMs: performance.now() - start }, { transfer: batches.flatMap(({ roots, matrices, colours }) => [roots.buffer, matrices.buffer, colours.buffer]) });
});
