import type { GridMiddle, GridSamples } from "./distance-grid.ts";
import { distanceGrid } from "./distance-grid.ts";
import type { World } from "./world.ts";
import { keepWorld } from "./world.ts";

// Samples the coarse landscape off the page. It keeps what it sent, since the next step takes most of it over.

/** Asks for the landscape around a middle. */
export interface VistaRequest
{
    world: World;
    middle: GridMiddle;
}

const terrainOf = keepWorld();
let grid: ReturnType<typeof distanceGrid> | undefined;
let last: GridSamples | undefined;

addEventListener("message", ({ data: { world, middle } }: MessageEvent<VistaRequest>) =>
{
    const terrain = terrainOf(world);
    grid ??= distanceGrid(terrain);
    last = grid.sample(middle, last);
    postMessage(last);
});
