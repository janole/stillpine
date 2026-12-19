import { moistureField } from "./floor-placement.ts";
import { createRandom, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import { placeTrees } from "./tree-placement.ts";

// Ten tiles span the resident walk. Both sides share the last row of samples,
// with an extra unused row and column for Jolt's even block count.
export const span = 34;
export const intervals = span * 2;
const side = intervals + 1;
export const horizon = 170;

/** South and east edges belong to the next tile. */
export interface Tile
{
    x: number;
    z: number;
    core: boolean;
}

/** Snap relative to the walk's perimeter, including on the negative axes. */
export function tileAt({ core }: Terrain, x: number, z: number): Tile
{
    const left = core.x + span * Math.floor((x - core.x) / span);
    const top = core.z + span * Math.floor((z - core.z) / span);
    return { x: left, z: top, core: Math.max(Math.abs(left + span / 2 - core.x), Math.abs(top + span / 2 - core.z)) < core.radius };
}

/** Closest horizontal distance to a tile's square. */
export function distanceTo(tile: Tile, x: number, z: number): number
{
    return Math.hypot(Math.max(tile.x - x, x - tile.x - span, 0), Math.max(tile.z - z, z - tile.z - span, 0));
}

function ground(terrain: Terrain, tile: Tile)
{
    const count = side + 1;
    const heights = new Float32Array(count * count);
    const positions = new Float32Array(side * side * 3);
    const surface = new Float32Array(side * side * 4);
    const damp = new Float32Array(side * side);
    const normals = new Float32Array(positions.length);
    const moisture = moistureField(terrain);
    for (let j = 0; j < side; j++)
    {
        for (let i = 0; i < side; i++)
        {
            const x = tile.x + i / 2;
            const z = tile.z + j / 2;
            const { height, road, shore } = terrain.surface(x, z);
            heights[i + j * count] = height;
            const k = i + j * side;
            positions.set([x, height, z], k * 3);
            surface.set([road.edge, road.track, road.damp, shore], k * 4);
            damp[k] = moisture(x, z, shore);
        }
    }
    // Central differences on both sides of each seam, using a half-step halo.
    const at = (i: number, j: number) => i < 0 || j < 0 || i >= side || j >= side ?
        terrain.height(tile.x + i / 2, tile.z + j / 2) : heights[i + j * count] ?? 0;
    for (let j = 0; j < side; j++)
    {
        for (let i = 0; i < side; i++)
        {
            const dx = at(i - 1, j) - at(i + 1, j);
            const dz = at(i, j - 1) - at(i, j + 1);
            const length = Math.hypot(dx, 1, dz);
            normals.set([dx / length, 1 / length, dz / length], 3 * (i + j * side));
        }
    }
    const samples = { heights, count, spacing: 0.5, origin: { x: tile.x, z: tile.z } };
    return { samples, positions, surface, damp, normals };
}

/** Height on the same diagonal as Jolt's top-left to bottom-right split. */
export function tileHeight(tile: Tile, positions: Float32Array, x: number, z: number)
{
    const u = (x - tile.x) * 2;
    const v = (z - tile.z) * 2;
    const i = Math.min(intervals - 1, Math.floor(u));
    const j = Math.min(intervals - 1, Math.floor(v));
    const sample = (a: number, b: number) => positions[((j + b) * side + i + a) * 3 + 1] ?? 0;
    const s = u - i;
    const t = v - j;
    return sample(0, 0) * (1 - Math.max(s, t)) + sample(1, 1) * Math.min(s, t) +
        (s > t ? sample(1, 0) * (s - t) : sample(0, 1) * (t - s));
}

/** Seed a tile independently of travel direction and worker queue order. */
export function buildTile(terrain: Terrain, tile: Tile)
{
    const start = performance.now();
    const grid = tile.core ? undefined : ground(terrain, tile);
    const trees = tile.core ? [] : placeTrees(terrain, [], [], { x: tile.x + span / 2, z: tile.z + span / 2, radius: span / 2 });
    const random = createRandom(terrain.seed + Math.imul(tile.x, 3571) + Math.imul(tile.z, 9001));
    // Pack plant roots for transfer. Thin the new grass into the walk's existing planting.
    const roots = [];
    for (let i = 0; i < span * span * 2; i++)
    {
        const x = tile.x + random() * span;
        const z = tile.z + random() * span;
        const road = terrain.roadAt(x, z);
        if (road.edge < 0 || (tile.core && terrain.shore(x, z) < 1)) {continue;}
        const walk = Math.hypot(road.distance, Math.max(0, -road.along, road.along - terrain.walk.end));
        if (tile.core && road.link === "bend" && random() > smoothstep(19, 30, walk)) {continue;}
        if (trees.some(tree => (tree.x - x) ** 2 + (tree.z - z) ** 2 < (tree.radius + 0.17) ** 2)) {continue;}
        const y = grid ? tileHeight(tile, grid.positions, x, z) : 0;
        roots.push(x, y, z, random() * Math.PI * 2, 0.6 + random() * 0.7, 8 + random() ** 2 * 14, random() < 0.22 ? 1 : 0);
    }
    return { tile, grid, trees, roots: new Float32Array(roots), buildMs: performance.now() - start };
}

/** The arrays transferred by the worker, with the tile's stand. */
export type TileData = ReturnType<typeof buildTile>;
