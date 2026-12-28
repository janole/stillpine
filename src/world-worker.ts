import type { World } from "./world.ts";
import { keepWorld } from "./world.ts";
import type { Tile } from "./world-tile.ts";
import { buildTile } from "./world-tile.ts";

// One sampler per page. Only the next few nearest tiles are in flight.
const terrainOf = keepWorld();
addEventListener("message", (event: MessageEvent<{ world: World; gravel: boolean; tile: Tile }>) =>
{
    const { world, gravel, tile } = event.data;
    const data = buildTile(terrainOf(world), tile, gravel);
    const { grid, roots } = data;
    const transfer = [roots.buffer];
    if (grid) {transfer.push(grid.positions.buffer, grid.samples.heights.buffer, grid.surface.buffer, grid.lanes.buffer, grid.damp.buffer, grid.exposure.buffer, grid.normals.buffer);}
    postMessage(data, { transfer });
});
