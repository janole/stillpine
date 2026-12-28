import { tileSuffix } from "./edits.ts";
import { createNoise2, createRandom } from "./noise.ts";
import { namedViews } from "./route.ts";
import type { Circle, Terrain } from "./terrain.ts";

// Where the trees grow: a jittered grid thinned by a density field, kept off the road,
// the clearing, the waterline, the named viewpoints and the sightline that opens onto the lake at
// the bend. Pure and seeded; the footprints double as trunk positions for later collision and
// plant placement.

/** What a tree grows into. */
export interface Stock
{
    kind: "pine" | "birch" | "spruce";
    young: boolean;
    /** A spruce behind others, bare up to where the light reaches. */
    shaded?: boolean;
}

/** A tree's footprint and size. */
export interface TreeSpot extends Stock
{
    /** Names the tree in the change log, by its cell in the placement grid. */
    id: string;
    x: number;
    z: number;
    /** Trunk radius above the root flare. */
    radius: number;
    height: number;
    /** Rotation about the vertical axis, in radians. */
    turn: number;
}

/** A corridor kept free of trees: from `from` towards `to`, widening from `width`. */
export interface Sightline
{
    from: { x: number; z: number };
    to: { x: number; z: number };
    width: number;
    /** Extra half-width per metre away from `from`. */
    spread: number;
    /** How far the stand's edge wanders to either side, in metres. */
    ragged?: number;
}

const cell = 4.2;

/** The corridor at the bend that lets the lake show through the trees. */
export function lakeSightlines(terrain: Terrain): Sightline[]
{
    const bend = terrain.roadPoint(34);
    const end = terrain.roadPoint(terrain.walk.end);
    return [
        { from: bend, to: terrain.home, width: 2.5, spread: 0.12 },
        { from: end, to: terrain.home, width: 3, spread: 0.2 },
    ];
}

/** The corridors through the streamed stand to the lakes beyond the walk. */
export function lakeOpenings({ lakes }: Terrain): Sightline[]
{
    return lakes.flatMap(({ x, z, openings }) => openings.map(opening => ({ from: opening, to: { x, z }, width: opening.width, spread: opening.spread, ragged: 5 })));
}

/** The stand around the walk, clear of the named views and the sightlines. */
export function placeWalkTrees(terrain: Terrain): TreeSpot[]
{
    const keepClear = Object.values(namedViews(terrain)).map(({ x, z }) => ({ x, z, radius: 2.5 }));
    return placeTrees(terrain, keepClear, lakeSightlines(terrain));
}

/** Places the trees for the terrain's seed, keeping clear of `keepClear`. None in a world without woods. */
export function placeTrees(terrain: Terrain, keepClear: Circle[], sightlines: Sightline[], tile?: Circle): TreeSpot[]
{
    if (!terrain.wooded) {return [];}
    const { bounds, cells, pitch, random } = treeGrid(terrain, tile);
    const density = createNoise2(terrain.seed + 303);
    const species = createNoise2(terrain.seed + 404);
    const exclusions = [terrain.clearing, ...keepClear];
    const suffix = tile ? tileSuffix(terrain.core, { x: tile.x - tile.radius, z: tile.z - tile.radius }, 2 * tile.radius) : "";
    const spots: TreeSpot[] = [];
    for (let i = 0; i < cells; i++)
    {
        for (let j = 0; j < cells; j++)
        {
            // Draw every number for every cell, so one rule changing doesn't reshuffle the rest.
            const x = bounds.x - bounds.radius + (i + 0.15 + random() * 0.7) * pitch;
            const z = bounds.z - bounds.radius + (j + 0.15 + random() * 0.7) * pitch;
            const keep = random();
            const margin = random();
            const pick = random();
            const size = random();
            const turn = random() * 2 * Math.PI;

            if (keep > 0.5 + 0.4 * density(x / 30, z / 30)) { continue; }
            const { distance, halfWidth } = terrain.roadAt(x, z);
            if (distance < Math.max(halfWidth, terrain.roadHalfWidth) + 1.2 + margin * 2.5) { continue; }
            const shore = terrain.shore(x, z);
            if (shore < 1.5 + margin * 3) { continue; }
            if (terrain.clearCut(x, z)) { continue; }
            if (exclusions.some(circle => inside(circle, x, z))) { continue; }
            if (!onIsland(terrain, x, z) && sightlines.some(line => inCorridor(line, x, z, line.ragged && line.ragged * density(x / 9, z / 9)))) { continue; }

            // Birch favours damp low ground. Young trees fill some gaps along the
            // better-lit edges, with occasional recruits under the mature canopy.
            const damp = Math.max(0, 1 - shore / 26);
            const id = "t" + (i * cells + j) + suffix;
            const birch = species(x / 25, z / 25) + damp * 0.36 > 0.3 || pick < 0.12;
            const edge = distance < 10 || damp > 0;
            if (size < (edge ? 0.29 : 0.13))
            {
                const height = 1.6 + margin * 4;
                spots.push({ id, x, z, radius: height * 0.01375, height, kind: birch ? "birch" : "pine", turn, young: true });
                continue;
            }
            spots.push(birch
                ? { id, x, z, radius: 0.1 + size * 0.08, height: 10 + size * 6, kind: "birch", turn, young: false }
                : { id, x, z, radius: 0.16 + size * 0.14, height: 15 + size * 8, kind: "pine", turn, young: false });
        }
    }
    return spots;
}

function treeGrid(terrain: Terrain, tile?: Circle)
{
    const bounds = tile ?? terrain.core;
    const cells = Math.floor(2 * bounds.radius / cell);
    const pitch = tile ? 2 * bounds.radius / cells : cell;
    const salt = tile ? Math.imul(tile.x, 73856093) ^ Math.imul(tile.z, 19349663) : 0;
    return { bounds, cells, pitch, random: createRandom(terrain.seed * 7919 + 17 + salt) };
}

/** Whether a point lies within a circle. */
function inside(circle: Circle, x: number, z: number): boolean
{
    return Math.hypot(x - circle.x, z - circle.z) < circle.radius;
}

// An island in view keeps its trees.
function onIsland({ lakeAt }: Terrain, x: number, z: number): boolean
{
    return lakeAt(x, z).islands.some(island => island.distance(x, z) < 0);
}

/** Whether a point lies in a sightline's widening corridor, taken `wider` metres to either side. */
function inCorridor(line: Sightline, x: number, z: number, wider = 0): boolean
{
    const ex = line.to.x - line.from.x;
    const ez = line.to.z - line.from.z;
    const length = Math.hypot(ex, ez);
    const along = ((x - line.from.x) * ex + (z - line.from.z) * ez) / length;
    if (along < 0 || along > length) { return false; }
    const across = Math.abs((x - line.from.x) * ez - (z - line.from.z) * ex) / length;
    return across < line.width + along * line.spread + wider;
}
