import { groundGrid } from "./ground-grid.ts";
import type { PlantRule } from "./plant-placement.ts";
import { naturalPlanting, packPlants, placePlants } from "./plant-placement.ts";
import type { BedProfile, Terrain } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";
import type { Tile } from "./world-tile.ts";

// Started only once someone chooses the mixed plants.
let world: { terrain: Terrain; rule: PlantRule } | undefined;
let walk: ReturnType<typeof groundGrid>["meshHeight"] | undefined;
addEventListener("message", (event: MessageEvent<{ seed: number; bed: BedProfile; tile: Tile }>) =>
{
    const { seed, bed, tile } = event.data;
    if (!world)
    {
        const terrain = createTerrain(seed, bed);
        world = { terrain, rule: naturalPlanting(terrain) };
    }
    const { terrain, rule } = world;
    if (tile.core) {walk ??= groundGrid(terrain).meshHeight;}
    const start = performance.now();
    const batches = packPlants(placePlants(terrain, tile, rule, walk));
    postMessage({ tile, batches, buildMs: performance.now() - start }, { transfer: batches.flatMap(({ roots, matrices, colours }) => [roots.buffer, matrices.buffer, colours.buffer]) });
});
