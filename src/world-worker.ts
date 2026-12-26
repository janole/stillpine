import type { BedProfile, Terrain } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";
import type { Tile } from "./world-tile.ts";
import { buildTile } from "./world-tile.ts";

// One sampler per page. Only the next few nearest tiles are in flight.
let terrain: Terrain | undefined;
addEventListener("message", (event: MessageEvent<{ seed: number; bed: BedProfile; dense: boolean; gravel: boolean; tile: Tile }>) =>
{
    const { seed, bed, dense, gravel, tile } = event.data;
    terrain ??= createTerrain(seed, bed, undefined, dense);
    const data = buildTile(terrain, tile, gravel);
    const { grid, roots } = data;
    const transfer = [roots.buffer];
    if (grid) {transfer.push(grid.positions.buffer, grid.samples.heights.buffer, grid.surface.buffer, grid.lanes.buffer, grid.damp.buffer, grid.exposure.buffer, grid.normals.buffer);}
    postMessage(data, { transfer });
});
