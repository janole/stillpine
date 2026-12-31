import { shoreRocks } from "./lakebed-placement.ts";
import type { Lake } from "./lakes.ts";
import { radiusAlong } from "./lakes.ts";
import { createRandom, smoothstep } from "./noise.ts";
import { lakeApproach } from "./route.ts";
import type { Terrain } from "./terrain.ts";
import { treesAround } from "./world-tile.ts";

// Where people have brought sand to a lake: short stretches of its bank that are flat and open, with
// few trees and large stones and a road not far off. Every stretch of the bank is weighed and the best
// taken, so a seed always gives the same beaches. They change nothing about the ground's shape or the
// trees, only what covers it and what grows there. Pure, for the Node tests.

/** A sandy stretch of a lake's outer bank. */
export interface Beach
{
    lake: Lake;
    /** Its middle, on the waterline. */
    x: number;
    z: number;
    /** Bearing of the middle from the lake's, in radians, and half the angle it takes up. */
    bearing: number;
    half: number;
    /** Metres along the waterline, and up the bank at its deepest. */
    length: number;
    reach: number;
}

/** How far the sand runs out under water, in metres. */
const wade = 6;
/** Metres over which its share falls from one to nothing. The shader frays the edge within that. */
const fade = 4;
/** Between two beaches of a lake. */
const apart = 60;

/** The beaches of a lake, the best place first. */
export function placeBeaches(terrain: Terrain, lake: Lake): Beach[]
{
    if (!lake.dressing.beaches) {return [];}
    const random = createRandom(lake.seed + 871);
    const { bank, level } = lake;
    const count = Math.ceil(2 * Math.PI * bank.radius);
    const step = 2 * Math.PI / count;
    const rocks = shoreRocks(terrain, { lake, sample: (x, z) => ({ bed: terrain.height(x, z) }) }).filter(({ radius }) => radius > 0.4);
    const trees = treesAround(terrain, lake, 24).filter(({ x, z }) => terrain.shore(x, z) < 5.5);
    const approach = lakeApproach(terrain, lake);
    const spots = Array.from({ length: count }, (_, i) =>
    {
        const [dx, dz] = [Math.cos(i * step), Math.sin(i * step)];
        const radius = radiusAlong(bank, dx, dz);
        return { x: bank.x + dx * radius, z: bank.z + dz * radius, dx, dz, cost: 0 };
    });
    for (const spot of spots)
    {
        const { x, z, dx, dz } = spot;
        const near = (at: { x: number; z: number }, reach: number) => Math.hypot(at.x - x - 2 * dx, at.z - z - 2 * dz) < reach;
        const road = terrain.roadAt(x + 3 * dx, z + 3 * dz);
        spot.cost = 4 * Math.max(0, terrain.height(x + 4 * dx, z + 4 * dz) - level - 0.3)
            + 0.5 * trees.filter(tree => near(tree, 3)).reduce((sum, { young }) => sum + (young ? 0.6 : 1), 0)
            + 0.6 * rocks.filter(rock => near(rock, 3)).reduce((sum, { radius }) => sum + radius ** 2, 0)
            + 0.015 * Math.min(100, road.distance)
            // The causeway and the lilies at the end of the walk stay as they are.
            + (road.edge < 6 || near(approach, 9) ? 100 : 0);
    }

    const beaches: Beach[] = [];
    while (beaches.length < lake.dressing.beaches)
    {
        const length = 13 + 10 * random();
        const reach = 3.4 + 1.4 * random();
        let best: Beach | undefined;
        let least = 50;
        for (let i = 0; i < count; i++)
        {
            const at = (k: number) => spots[(k % count + count) % count] ?? { x: 0, z: 0, cost: 0 };
            const middle = at(i);
            if (beaches.some(({ x, z }) => Math.hypot(x - middle.x, z - middle.z) < apart)) {continue;}
            // The bank winds, so the angle follows from its length.
            let [walked, k, cost] = [0, 0, middle.cost];
            while (walked < length && k < count / 4)
            {
                k++;
                for (const side of [-1, 1])
                {
                    const [a, b] = [at(i + side * (k - 1)), at(i + side * k)];
                    walked += Math.hypot(a.x - b.x, a.z - b.z);
                    cost += b.cost;
                }
            }
            cost /= 2 * k + 1;
            if (cost >= least) {continue;}
            least = cost;
            best = { lake, x: middle.x, z: middle.z, bearing: i * step, half: k * step, length: walked, reach };
        }
        if (!best) {break;}
        beaches.push(best);
    }
    return beaches;
}

/** The share of sand at a point `shore` metres from the water: one well inside a beach, one half along its edge, nothing beyond. */
export function sandOf({ lake, bearing, half, length, reach }: Beach, x: number, z: number, shore: number): number
{
    // An island may lie on the same bearing.
    if (lake.islands.length) {shore = lake.bank.distance(x, z);}
    const turn = Math.atan2(z - lake.z, x - lake.x) - bearing;
    const along = Math.atan2(Math.sin(turn), Math.cos(turn)) / half * length / 2;
    const side = Math.abs(along) / (length / 2);
    // Deepest in the middle.
    const depth = reach * (1 - 0.7 * smoothstep(0.35, 1.1, side));
    return Math.max(0, Math.min(1, 0.5 + Math.min(length / 2 - Math.abs(along), depth - shore, wade + shore) / fade));
}

/** The sand anywhere in the world, from zero to one. Each lake's beaches are chosen when first asked for. */
export function beachField(terrain: Terrain): (x: number, z: number, shore: number) => number
{
    const known = new Map<Lake, Beach[]>();
    return (x, z, shore) =>
    {
        if (shore > 8 || shore < -wade - fade) {return 0;}
        const lake = terrain.lakeAt(x, z);
        let beaches = known.get(lake);
        if (!beaches)
        {
            beaches = placeBeaches(terrain, lake);
            known.set(lake, beaches);
        }
        let most = 0;
        for (const beach of beaches) {most = Math.max(most, sandOf(beach, x, z, shore));}
        return most;
    };
}
