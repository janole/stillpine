import { placeDeadwood } from "./deadwood.ts";
import type { Boulder } from "./dense-stretch.ts";
import { boulderCircles, planStretch, stretchLength, stretchPoint, stretchReach } from "./dense-stretch.ts";
import { grassShare, moistureField, spruceShadeField } from "./floor-placement.ts";
import type { GroundPoint } from "./ground-grid.ts";
import { groundGrid } from "./ground-grid.ts";
import { bankExposure } from "./lakebed-placement.ts";
import type { Lake } from "./lakes.ts";
import { createRandom, smoothstep } from "./noise.ts";
import { shelterField } from "./shelter.ts";
import { windFetch } from "./shoaling.ts";
import type { Circle, Terrain } from "./terrain.ts";
import type { TreeSpot } from "./tree-placement.ts";
import { lakeOpenings, placeTrees, placeWalkTrees } from "./tree-placement.ts";
import { placeGranite } from "./tundra-rocks.ts";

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

/** Sediment reflects prevailing exposure, from zero in the lee to one. `bank` carries it up the dry bank for the gravel there. */
export function sedimentExposure(lake: Lake, fetch: ReturnType<typeof windFetch>, bank: boolean)
{
    return (x: number, y: number, z: number, shore: number) =>
    {
        if (bank && shore < 5 && shore > -1) {return bankExposure({ lake, fetch }, x, z, shore);}
        return y < lake.level ? Math.min(1, fetch(x, z) / lake.radius) : 0;
    };
}

/** What covers a lake's bank and shallows at a point: how exposed it is, how much of it is peat and how much sand, each from zero to one. */
export function bankCover(terrain: Terrain, lake: Lake, fetch: ReturnType<typeof windFetch>, bank: boolean)
{
    const exposed = sedimentExposure(lake, fetch, bank);
    return (x: number, y: number, z: number, shore: number): [number, number, number] =>
    {
        const open = exposed(x, y, z, shore);
        if (!terrain.sand) {return [open, 0, 0];}
        const peat = Math.max(0.85 * lake.dressing.peat, smoothstep(0.24, 0.06, open), Math.min(1, terrain.bog(x, z)));
        return [open, peat, terrain.sand(x, z, shore)];
    };
}

// Metre rows are fine enough for the sediment and quick enough not to hold up the next tiles.
const winds = new WeakMap<Lake, ReturnType<typeof windFetch>>();
function windAt(lake: Lake)
{
    const known = winds.get(lake) ?? windFetch(lake, 1);
    winds.set(lake, known);
    return known;
}

function ground(terrain: Terrain, tile: Tile, gravel: boolean)
{
    const count = side + 1;
    const heights = new Float32Array(count * count);
    const positions = new Float32Array(side * side * 3);
    const surface = new Float32Array(side * side * 4);
    const damp = new Float32Array(side * side * 2);
    const exposure = new Float32Array(side * side * 3);
    const lake = terrain.lakeAt(tile.x + span / 2, tile.z + span / 2);
    const cover = bankCover(terrain, lake, windAt(lake), gravel);
    const banks = terrain.sand ? 9 : 5;
    const lanes = new Float32Array(side * side * 3);
    const shelter = shelterAround(terrain);
    const normals = new Float32Array(positions.length);
    const moisture = moistureField(terrain);
    const shade = spruceShadeField(treesNear(terrain, tile));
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
            lanes.set([road.lane, road.along, shelter(x, z)], k * 3);
            damp.set([moisture(x, z, shore), shade(x, z)], k * 2);
            if (shore < banks) {exposure.set(cover(x, height, z, shore), k * 3);}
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
    return { samples, positions, surface, lanes, damp, exposure, normals };
}

/** The triangle of a tile's drawn grid under a point inside it. */
export function tilePoint(tile: Tile, x: number, z: number): GroundPoint
{
    const u = (x - tile.x) * 2;
    const v = (z - tile.z) * 2;
    const i = Math.max(0, Math.min(intervals - 1, Math.floor(u)));
    const j = Math.max(0, Math.min(intervals - 1, Math.floor(v)));
    const s = u - i;
    const t = v - j;
    const a = i + j * side;
    return {
        corners: [a, a + side + 1, s > t ? a + 1 : a + side],
        weights: [1 - Math.max(s, t), Math.min(s, t), Math.abs(s - t)],
    };
}

/** Height on the same diagonal as Jolt's top-left to bottom-right split. */
export function tileHeight(tile: Tile, positions: Float32Array, x: number, z: number)
{
    const u = (x - tile.x) * 2;
    const v = (z - tile.z) * 2;
    const i = Math.min(intervals - 1, Math.floor(u));
    const j = Math.min(intervals - 1, Math.floor(v));
    return onTriangles((a, b) => positions[((j + b) * side + i + a) * 3 + 1] ?? 0, u - i, v - j);
}

function onTriangles(sample: (a: number, b: number) => number, s: number, t: number)
{
    return sample(0, 0) * (1 - Math.max(s, t)) + sample(1, 1) * Math.min(s, t) +
        (s > t ? sample(1, 0) * (s - t) : sample(0, 1) * (t - s));
}

/** Height of the drawn ground anywhere: the walk's own grid, and beyond it the triangles of the tiles. Pass the walk's height if its grid is built already. */
export function drawnHeight(terrain: Terrain, walk?: ReturnType<typeof groundGrid>["meshHeight"])
{
    const { core } = terrain;
    const corners = new Map<string, number>();
    const corner = (i: number, j: number) =>
    {
        const key = i + "," + j;
        const known = corners.get(key);
        if (known !== undefined) {return known;}
        const height = Math.fround(terrain.height(i / 2, j / 2));
        corners.set(key, height);
        return height;
    };
    return (x: number, z: number) =>
    {
        if (Math.max(Math.abs(x - core.x), Math.abs(z - core.z)) < core.radius)
        {
            walk ??= groundGrid(terrain).meshHeight;
            return walk(x, z);
        }
        const i = Math.floor(2 * x);
        const j = Math.floor(2 * z);
        return onTriangles((a, b) => corner(i + a, j + b), 2 * x - i, 2 * z - j);
    };
}

/** The trees within `reach` metres of a lake's nominal circle, as the walk and the tiles have them. */
export function treesAround(terrain: Terrain, { x, z, radius }: Lake, reach: number): TreeSpot[]
{
    const near = (tree: TreeSpot) => Math.hypot(tree.x - x, tree.z - z) < radius + reach;
    const trees: TreeSpot[] = [];
    const steps = Math.ceil((radius + reach) / span) + 1;
    const middle = tileAt(terrain, x, z);
    let core = false;
    for (let i = -steps; i <= steps; i++)
    {
        for (let j = -steps; j <= steps; j++)
        {
            const tile = tileAt(terrain, middle.x + i * span, middle.z + j * span);
            const distance = Math.hypot(tile.x + span / 2 - x, tile.z + span / 2 - z);
            if (Math.abs(distance - radius) > reach + span) {continue;}
            core ||= tile.core;
            if (!tile.core) {trees.push(...tileTrees(terrain, tile));}
        }
    }
    return [...core ? placeWalkTrees(terrain) : [], ...trees].filter(near);
}

// A tile's crowns reach over its neighbours, which soon need the same stand themselves.
const shelters = new WeakMap<Terrain, ReturnType<typeof shelterField>>();

/** The crowns' shelter over any point, from the walk's stand and the tiles'. */
export function shelterAround(terrain: Terrain): (x: number, z: number) => number
{
    const known = shelters.get(terrain) ?? shelterField(span, terrain.core, (x, z) =>
    {
        const tile = tileAt(terrain, x, z);
        return tile.core ? undefined : tileTrees(terrain, tile);
    }, () => placeWalkTrees(terrain));
    shelters.set(terrain, known);
    return known;
}

function tileTrees(terrain: Terrain, tile: Tile): TreeSpot[]
{
    return [...seededTrees(terrain, tile), ...stretchIn(terrain, tile).trees];
}

const plain = { trees: [], rocks: [] };
const stretches = new WeakMap<Terrain, Map<string, ReturnType<typeof planStretch>>>();

/** What the dense stretch adds to a tile: nothing without its switch. */
function stretchIn(terrain: Terrain, tile: Tile): ReturnType<typeof planStretch>
{
    if (!terrain.dense) {return plain;}
    const known = stretches.get(terrain) ?? sharedOut(terrain);
    stretches.set(terrain, known);
    return known.get(tile.x + "," + tile.z) ?? plain;
}

function sharedOut(terrain: Terrain)
{
    const tiles = new Map<string, Tile>();
    for (let u = -span; u <= stretchLength + span; u += span / 2)
    {
        for (const side of [-1, 0, 1])
        {
            const { x, z } = stretchPoint(terrain, u, side * (stretchReach + 4));
            const tile = tileAt(terrain, x, z);
            if (!tile.core) {tiles.set(tile.x + "," + tile.z, tile);}
        }
    }
    const { trees, rocks } = planStretch(terrain, [...tiles.values()].flatMap(tile => seededTrees(terrain, tile)));
    const parts = new Map<string, ReturnType<typeof planStretch>>();
    const part = ({ x, z }: { x: number; z: number }) =>
    {
        const tile = tileAt(terrain, x, z);
        const key = tile.x + "," + tile.z;
        const found = parts.get(key) ?? { trees: [], rocks: [] };
        parts.set(key, found);
        return found;
    };
    for (const tree of trees) {part(tree).trees.push(tree);}
    for (const rock of rocks) {part(rock).rocks.push(rock);}
    return parts;
}

/** The rocks standing in a tile: granite in open country, and in the forest those of the dense stretch. */
function rocksIn(terrain: Terrain, tile: Tile): readonly Boulder[]
{
    return terrain.wooded ? stretchIn(terrain, tile).rocks : placeGranite(terrain, tile, span);
}

/** The rocks all over the resident walk, which the streamed tiles leave out. */
export function walkRocks(terrain: Terrain): Boulder[]
{
    const { x, z, radius } = terrain.core;
    return terrain.wooded ? [] : placeGranite(terrain, { x: x - radius, z: z - radius }, 2 * radius);
}

/** The ground that rocks cover in a tile and in reach of its edges. */
export function rocksNear(terrain: Terrain, tile: Tile): Circle[]
{
    if (!terrain.dense && terrain.wooded) {return [];}
    return Array.from({ length: 9 }, (_, i) => tileAt(terrain, tile.x + (i % 3 - 0.5) * span, tile.z + (Math.floor(i / 3) - 0.5) * span))
        .flatMap(beside => rocksIn(terrain, beside).flatMap(boulderCircles))
        .filter(({ x, z }) => distanceTo(tile, x, z) < 4);
}

function seededTrees(terrain: Terrain, tile: Tile): TreeSpot[]
{
    return placeTrees(terrain, [], lakeOpenings(terrain), { x: tile.x + span / 2, z: tile.z + span / 2, radius: span / 2 });
}

/** The trees in a tile and in reach of its edges. */
export function treesNear(terrain: Terrain, tile: Tile): TreeSpot[]
{
    const near = ({ x, z }: TreeSpot) => distanceTo(tile, x, z) < 4;
    const trees: TreeSpot[] = [];
    let core = false;
    for (let i = -1; i <= 1; i++)
    {
        for (let j = -1; j <= 1; j++)
        {
            const beside = tileAt(terrain, tile.x + (i + 0.5) * span, tile.z + (j + 0.5) * span);
            core ||= beside.core;
            if (!beside.core) {trees.push(...tileTrees(terrain, beside));}
        }
    }
    return [...core ? placeWalkTrees(terrain) : [], ...trees].filter(near);
}

/** The spruces' shade on the resident walk, with those that reach over its edge from the tiles around. */
export function walkShade(terrain: Terrain): (x: number, z: number) => number
{
    const { x, z, radius } = terrain.core;
    const count = 2 * radius / span + 2;
    const around = Array.from({ length: count * count }, (_, i) => tileAt(terrain, x - radius + (i % count - 0.5) * span, z - radius + (Math.floor(i / count) - 0.5) * span));
    return spruceShadeField([...placeWalkTrees(terrain), ...around.filter(({ core }) => !core).flatMap(tile => tileTrees(terrain, tile))]);
}

/** The stumps and logs all over the resident walk, clear of the places in `clear`. */
export function walkDeadwood(terrain: Terrain, trees: readonly TreeSpot[], height: (x: number, z: number) => number, clear: readonly { x: number; z: number }[])
{
    const { x, z, radius } = terrain.core;
    const count = 2 * radius / span;
    return Array.from({ length: count * count }, (_, i) =>
    {
        const tile = { x: x - radius + i % count * span, z: z - radius + Math.floor(i / count) * span, core: true };
        return placeDeadwood(terrain, tile, span, trees.filter(tree => distanceTo(tile, tree.x, tree.z) < 1), height, clear);
    }).flat();
}

/** Seed a tile independently of travel direction and worker queue order. */
export function buildTile(terrain: Terrain, tile: Tile, gravel = false)
{
    const start = performance.now();
    const grid = tile.core ? undefined : ground(terrain, tile, gravel);
    const trees = tile.core ? [] : tileTrees(terrain, tile);
    const rocks: readonly Boulder[] = tile.core ? [] : rocksIn(terrain, tile);
    // The plants are numbered by their order, so those the stretch covers keep their place and shrink to nothing.
    const seeded = trees.filter(({ kind }) => kind !== "spruce");
    const added = [...trees.filter(({ kind }) => kind === "spruce"), ...grid || !terrain.wooded ? rocksNear(terrain, tile) : []];
    const random = createRandom(terrain.seed + Math.imul(tile.x, 3571) + Math.imul(tile.z, 9001));
    // Pack plant roots for transfer. Thin the new grass into the walk's existing planting.
    const roots = [];
    const cover = moistureField(terrain);
    for (let i = 0; i < span * span * 2; i++)
    {
        const x = tile.x + random() * span;
        const z = tile.z + random() * span;
        const road = terrain.roadAt(x, z);
        const shore = terrain.shore(x, z);
        if (road.edge < 0 || shore < 1) {continue;}
        const walk = Math.hypot(road.distance, Math.max(0, -road.along, road.along - terrain.walk.end));
        if (tile.core && road.link === "bend" && random() > smoothstep(19, 30, walk)) {continue;}
        if (!terrain.wooded && random() > grassShare(cover(x, z, shore))) {continue;}
        if (seeded.some(tree => (tree.x - x) ** 2 + (tree.z - z) ** 2 < (tree.radius + 0.17) ** 2)) {continue;}
        const y = grid ? tileHeight(tile, grid.positions, x, z) : 0;
        const covered = (terrain.sand?.(x, z, shore) ?? 0) > 0.35 || added.some(circle => (circle.x - x) ** 2 + (circle.z - z) ** 2 < (circle.radius + 0.05) ** 2);
        roots.push(x, y, z, random() * Math.PI * 2, (0.6 + random() * 0.7) * (covered ? 0 : 1), 8 + random() ** 2 * 14, random() < 0.22 ? 1 : 0);
    }
    const deadwood = grid ? placeDeadwood(terrain, tile, span, [...seeded, ...added], (x, z) => tileHeight(tile, grid.positions, x, z)) : [];
    return { tile, grid, trees, rocks, deadwood, roots: new Float32Array(roots), buildMs: performance.now() - start };
}

/** The arrays transferred by the worker, with the tile's stand. */
export type TileData = ReturnType<typeof buildTile>;
