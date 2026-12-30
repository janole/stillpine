import { groundGrid } from "./ground-grid.ts";
import type { PlantRule } from "./plant-placement.ts";
import { packPlants, placePlants } from "./plant-placement.ts";
import type { Verge } from "./roadside-planting.ts";
import { plantingOf } from "./roadside-planting.ts";
import type { World } from "./world.ts";
import { keepWorld } from "./world.ts";
import type { Tile } from "./world-tile.ts";

// Started only once someone chooses the mixed plants.
const terrainOf = keepWorld();
const rules: Partial<Record<Verge, PlantRule>> = {};
let walk: ReturnType<typeof groundGrid>["meshHeight"] | undefined;
addEventListener("message", (event: MessageEvent<{ world: World; verge: Verge; tile: Tile }>) =>
{
    const { world, verge, tile } = event.data;
    const terrain = terrainOf(world);
    const rule = rules[verge] ??= plantingOf(terrain, verge);
    if (tile.core) {walk ??= groundGrid(terrain).meshHeight;}
    const start = performance.now();
    const batches = packPlants(placePlants(terrain, tile, rule, walk));
    postMessage({ tile, verge, batches, buildMs: performance.now() - start }, { transfer: batches.flatMap(({ roots, matrices, colours }) => [roots.buffer, matrices.buffer, colours.buffer]) });
});
