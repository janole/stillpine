import { createNoise2, createRandom } from "./noise.ts";
import type { Circle, Terrain } from "./terrain.ts";

// Where the stand-in trees grow: a jittered grid thinned by a density field, kept off the road,
// the clearing, the waterline, the named viewpoints and the sightline that opens onto the lake at
// the bend. Pure and seeded; the footprints double as trunk positions for later collision and
// plant placement.

/** A tree's footprint and size. */
export interface TreeSpot
{
    x: number;
    z: number;
    /** Trunk radius at the base. */
    radius: number;
    height: number;
    kind: "pine" | "birch";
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
}

const cell = 4.2;

/** The corridor at the bend that lets the lake show through the trees. */
export function lakeSightlines(terrain: Terrain): Sightline[]
{
    const bend = terrain.roadPoint(34);
    const end = terrain.roadPoint(terrain.walk.end);
    return [
        { from: bend, to: terrain.lake, width: 2.5, spread: 0.12 },
        { from: end, to: terrain.lake, width: 3, spread: 0.2 },
    ];
}

/** Places the trees for the terrain's seed, keeping clear of `keepClear`. */
export function placeTrees(terrain: Terrain, keepClear: Circle[], sightlines: Sightline[]): TreeSpot[]
{
    const random = createRandom(terrain.seed * 7919 + 17);
    const density = createNoise2(terrain.seed + 303);
    const species = createNoise2(terrain.seed + 404);
    const { bounds } = terrain;
    const cells = Math.floor(2 * bounds.radius / cell);
    const spots: TreeSpot[] = [];
    for (let i = 0; i < cells; i++)
    {
        for (let j = 0; j < cells; j++)
        {
            // Draw every number for every cell, so one rule changing doesn't reshuffle the rest.
            const x = bounds.x - bounds.radius + (i + 0.15 + random() * 0.7) * cell;
            const z = bounds.z - bounds.radius + (j + 0.15 + random() * 0.7) * cell;
            const keep = random();
            const margin = random();
            const pick = random();
            const size = random();
            const turn = random() * 2 * Math.PI;

            if (keep > 0.5 + 0.4 * density(x / 30, z / 30)) {continue;}
            if (terrain.roadAt(x, z).distance < terrain.roadHalfWidth + 1.2 + margin * 2.5) {continue;}
            if (terrain.shore(x, z) < 1.5 + margin * 3) {continue;}
            if (inside(terrain.clearing, x, z) || keepClear.some(circle => inside(circle, x, z))) {continue;}
            if (sightlines.some(line => inCorridor(line, x, z))) {continue;}

            const birch = species(x / 25, z / 25) > 0.3 || pick < 0.12;
            spots.push(birch
                ? { x, z, radius: 0.1 + size * 0.08, height: 10 + size * 6, kind: "birch", turn }
                : { x, z, radius: 0.16 + size * 0.14, height: 15 + size * 8, kind: "pine", turn });
        }
    }
    return spots;
}

/** Whether a point lies within a circle. */
function inside(circle: Circle, x: number, z: number): boolean
{
    return Math.hypot(x - circle.x, z - circle.z) < circle.radius;
}

/** Whether a point lies in a sightline's widening corridor. */
function inCorridor(line: Sightline, x: number, z: number): boolean
{
    const ex = line.to.x - line.from.x;
    const ez = line.to.z - line.from.z;
    const length = Math.hypot(ex, ez);
    const along = ((x - line.from.x) * ex + (z - line.from.z) * ez) / length;
    if (along < 0 || along > length) {return false;}
    const across = Math.abs((x - line.from.x) * ez - (z - line.from.z) * ex) / length;
    return across < line.width + along * line.spread;
}
