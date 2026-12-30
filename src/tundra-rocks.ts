import type { Boulder } from "./dense-stretch.ts";
import { boulderCircles, boulderSizes } from "./dense-stretch.ts";
import { highlandPlaces } from "./highland-road.ts";
import { createRandom, smoothstep } from "./noise.ts";
import type { Circle, Terrain } from "./terrain.ts";
import { tundraCover } from "./tundra.ts";

// The granite of open country: ledges and broken blocks where the wind has bared the ridges, and
// single boulders elsewhere. The shapes are those of the forest's dense stretch. A cell's rocks follow
// from the seed alone, and each belongs to the tile its middle lies in. Pure, for the workers.

/** Metres along a cell; each has at most one outcrop or a boulder with what broke off it. */
const cell = 17;
/** Which way the ledges run, as the ice left them. */
const strike = 0.7;
/** Room between a rock and the gravel, and around the places kept for parking or later building. */
const roadside = 1.1;
const parking = 7;

const outcrops = new WeakMap<Terrain, Map<string, readonly Boulder[]>>();

/** The granite whose middle lies in a square of `size` metres. South and east edges belong to the next one. */
export function placeGranite(terrain: Terrain, square: { x: number; z: number }, size: number): Boulder[]
{
    const known = outcrops.get(terrain) ?? new Map<string, readonly Boulder[]>();
    outcrops.set(terrain, known);
    const rocks: Boulder[] = [];
    for (let i = Math.floor(square.x / cell) - 1; i * cell < square.x + size + cell; i++)
    {
        for (let j = Math.floor(square.z / cell) - 1; j * cell < square.z + size + cell; j++)
        {
            const key = i + "," + j;
            const laid = known.get(key) ?? outcrop(terrain, i, j);
            known.set(key, laid);
            rocks.push(...laid.filter(({ x, z }) => x >= square.x && z >= square.z && x < square.x + size && z < square.z + size));
        }
    }
    return rocks;
}

function outcrop(terrain: Terrain, i: number, j: number): Boulder[]
{
    const random = createRandom(terrain.seed * 7919 + 5501 ^ Math.imul(i, 73856093) ^ Math.imul(j, 19349663));
    const needed = random();
    const x = (i + random()) * cell;
    const z = (j + random()) * cell;
    const shore = terrain.shore(x, z);
    const bare = shore > 4 ? smoothstep(0.42, 0.08, tundraCover(terrain)(x, z, shore)) : 0;
    if (needed > 0.07 + 0.75 * bare) {return [];}
    const rocks: Boulder[] = [];
    const covered: Circle[] = [];
    const lay = (rock: Boulder): void =>
    {
        const circles = boulderCircles(rock);
        const free = circles.every(circle => isFree(terrain, circle) &&
            covered.every(other => Math.hypot(other.x - circle.x, other.z - circle.z) > 0.85 * (other.radius + circle.radius)));
        if (!free || !isBedded(terrain, rock)) {return;}
        rocks.push(rock);
        covered.push(...circles);
    };
    // Ledges break out where the soil is gone. Elsewhere the ice dropped a boulder.
    const ledge = random() < 0.75 * bare;
    const shape = ledge ? 3 + Math.floor(random() * 2) : Math.floor(random() * 3);
    const scale = ledge ? 0.55 + 0.85 * random() : 0.5 + 1.1 * random() ** 2;
    const half = random() < 0.5 ? Math.PI : 0;
    lay({ x, z, shape, scale, turn: ledge ? strike + 0.5 * (random() - 0.5) + half : random() * 2 * Math.PI, tone: random() });
    const pieces = Math.floor((1.5 + 8 * bare) * random());
    for (let n = 0; n < pieces; n++)
    {
        const angle = random() * 2 * Math.PI;
        const away = scale * (ledge ? 1.7 : 1) + 4.5 * random() ** 1.4;
        lay({
            x: x + Math.cos(angle) * away, z: z + Math.sin(angle) * away,
            shape: Math.floor(random() * 3), scale: 0.13 + 0.45 * random() ** 2.2, turn: random() * 2 * Math.PI, tone: random(),
        });
    }
    return rocks;
}

/** Off the gravel and the water, away from the starts and off the ground kept for the ford, the basin and the camp. */
function isFree(terrain: Terrain, { x, z, radius }: Circle): boolean
{
    const { ford, basin, camp } = highlandPlaces;
    return terrain.shore(x, z) > 4 + radius && terrain.roadAt(x, z).edge > roadside + radius &&
        [ford, basin, camp].every(place => Math.hypot(place.x - x, place.z - z) > place.radius + radius + 4) &&
        terrain.stations.every(({ x: atX, z: atZ, pullOff }) =>
            Math.min(Math.hypot(atX - x, atZ - z), Math.hypot(pullOff.x - x, pullOff.z - z)) > parking + radius);
}

/** Whether a rock reaches the ground all along, as it stands upright on any slope. */
function isBedded(terrain: Terrain, { x, z, shape, scale, turn }: Boulder): boolean
{
    const [long, tall] = boulderSizes[shape] ?? [1, 1];
    const y = terrain.height(x, z);
    return [-1, 1].every(end => Math.abs(terrain.height(x + Math.cos(turn) * end * scale * long, z - Math.sin(turn) * end * scale * long) - y) < 0.55 * tall * scale);
}
