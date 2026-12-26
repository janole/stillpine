import type { Random } from "./noise.ts";
import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Circle, Terrain } from "./terrain.ts";
import type { TreeSpot } from "./tree-placement.ts";

// The closed-in stretch of `?fx=stretch:dense`: 185 m of the north road, just past its first
// junction, between spruces whose boughs reach the ground, with mossy boulders and low ledges among
// them. The seeded forest keeps every tree and id it has; this only adds to it. Everything is laid
// out along the road in cells with random numbers of their own, once for the whole stretch, and
// handed out by the tile. `e` below is always in metres from the edge of the gravel. Pure, for the
// Node tests and the workers.

/** A rock standing in the ground, sized in multiples of its shape. */
export interface Boulder
{
    x: number;
    z: number;
    /** Its shape, by its place in `boulderSizes`. */
    shape: number;
    scale: number;
    turn: number;
    tone: number;
}

/** Half the length, the height above the ground and half the depth of each shape, in metres. The long ones are ledges. */
export const boulderSizes = [[1, 0.86, 0.84], [0.94, 0.66, 0.9], [0.8, 1.04, 0.74], [2.7, 1.1, 1.05], [2.3, 0.84, 1.15]] as const;
const ledges = [3, 4] as const;

const link = "north";
/** Metres between the junction and the first spruce, and from there to the last. */
const setback = 16;
/** The length of the stretch in metres. */
export const stretchLength = 185;
/** How far the added stand reaches from the road's middle. */
export const stretchReach = 24;
// Ids of the added trees, far above those of any tile or the walk.
const firstId = 100000;

/** A place on the road's middle `u` metres into the stretch and `side` metres to its right, with the road's heading there. */
export function stretchPoint(terrain: Terrain, u: number, side = 0): { x: number; z: number; yaw: number }
{
    const [, from, to] = terrain.links.find(({ name }) => name === link)?.path ?? [];
    if (!from || !to) {throw new Error("Missing the road of the dense stretch.");}
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [dx, dz] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const s = setback + u;
    return { x: from[0] + dx * s - dz * side, z: from[1] + dz * s + dx * side, yaw: Math.atan2(-dx, -dz) };
}

/** The places on the ground that a rock covers. */
export function boulderCircles({ x, z, shape, scale, turn }: Boulder): Circle[]
{
    const [long = 1, , deep = 1] = boulderSizes[shape] ?? [];
    const radius = scale * Math.min(long, deep) * 1.05;
    const reach = scale * long - radius;
    const count = Math.max(1, Math.ceil(2 * reach / radius));
    return Array.from({ length: reach > 0.2 * radius ? count + 1 : 1 }, (_, i) =>
    {
        const s = reach > 0.2 * radius ? reach * (2 * i / count - 1) : 0;
        return { x: x + Math.cos(turn) * s, z: z - Math.sin(turn) * s, radius };
    });
}

/** The spruces and rocks of the stretch, clear of the road and of the trees that stand there already. */
export function planStretch(terrain: Terrain, standing: readonly TreeSpot[]): { trees: TreeSpot[]; rocks: Boulder[] }
{
    const { seed } = terrain;
    const halfWidth = (terrain.links.find(({ name }) => name === link)?.width ?? 5) / 2;
    const patches = createNoise2(seed + 2203);
    const own = (kind: number, i: number, j = 0): Random => createRandom(seed * 7919 + 4099 * kind ^ Math.imul(i + 7, 73856093) ^ Math.imul(j + 3, 19349663));
    const at = (u: number, side: number, e: number) => stretchPoint(terrain, u, side * (halfWidth + e));
    // The stand opens over its first and last metres instead of ending like a hedge.
    const closed = (u: number) => smoothstep(-2, 16, u) * smoothstep(stretchLength + 2, stretchLength - 22, u);
    const dry = (x: number, z: number) => terrain.shore(x, z) > 4;
    const rocks: Boulder[] = [];
    const covered: Circle[] = [];
    const clear = (x: number, z: number, radius: number) => covered.every(rock => Math.hypot(rock.x - x, rock.z - z) > rock.radius * 0.92 + radius);

    const lay = (rock: Boulder, gap: number): void =>
    {
        const circles = boulderCircles(rock);
        const fits = circles.every(({ x, z, radius }) => dry(x, z) && terrain.roadAt(x, z).edge > gap + radius &&
            covered.every(other => Math.hypot(other.x - x, other.z - z) > 0.8 * (other.radius + radius)) &&
            standing.every(tree => Math.hypot(tree.x - x, tree.z - z) > tree.radius * 1.3 + radius + 0.1));
        if (!fits) {return;}
        rocks.push(rock);
        covered.push(...circles);
    };
    for (const side of [-1, 1])
    {
        // Ledges run along the road, a few on either side and never face to face.
        for (let u = side > 0 ? 24 : 40; u < stretchLength - 12; u += 27)
        {
            const random = own(1, u, side);
            const scale = 1.25 + 0.65 * random();
            const { x, z, yaw } = at(u + 10 * (random() - 0.5), side, 1.1 * scale + 0.6 + 0.6 * random());
            const shape = ledges[Math.floor(random() * ledges.length)] ?? 3;
            lay({ x, z, shape, scale, turn: yaw + Math.PI / 2 + 0.5 * (random() - 0.5) + (random() < 0.5 ? Math.PI : 0), tone: random() }, 0.45);
        }
        // Boulders lie in heaps, a large one with others fallen about it.
        for (let i = 0; i * 7 < stretchLength; i++)
        {
            const random = own(2, i, side);
            const u = (i + random()) * 7;
            const e = 1.3 + 2 * random();
            const pile = random() < 0.66 * closed(u) ? 1 + Math.floor(4.2 * random()) : 0;
            for (let n = 0; n < pile; n++)
            {
                const scale = n ? 0.26 + 0.42 * random() ** 1.5 : 1 + 1.05 * random();
                const away = n ? 0.9 + 1.5 * random() : 0;
                const angle = random() * 2 * Math.PI;
                const { x, z } = at(u + Math.cos(angle) * away, side, Math.max(scale + 0.5, e + Math.sin(angle) * away));
                lay({ x, z, shape: Math.floor(random() * 3), scale, turn: random() * 2 * Math.PI, tone: random() }, n ? 0.35 : 0.5);
            }
        }
    }

    const trees: TreeSpot[] = [];
    // `gap` keeps the boughs off the gravel, where a wheel or a mirror would meet them.
    const grow = (tree: Omit<TreeSpot, "id" | "kind">, id: number, gap: number, apart: number): void =>
    {
        const { x, z, radius } = tree;
        const free = dry(x, z) && terrain.roadAt(x, z).edge > gap && clear(x, z, radius + 0.12) &&
            standing.every(other => Math.hypot(other.x - x, other.z - z) > (other.young ? 0.8 : apart * 0.75)) &&
            trees.every(other => Math.hypot(other.x - x, other.z - z) > (other.young ? 0.9 : apart));
        if (free) {trees.push({ ...tree, id: "t" + (firstId + id), kind: "spruce" });}
    };
    for (const side of [-1, 1])
    {
        const half = side > 0 ? 5000 : 0;
        for (let i = 0; i * 2.5 < stretchLength; i++)
        {
            const random = own(3, i, side);
            const u = (i + 0.12 + 0.76 * random()) * 2.5;
            const size = random();
            const e = 2.45 + 2.6 * random() ** 1.3;
            const radius = 0.125 + 0.07 * size;
            const turn = random() * 2 * Math.PI;
            if (random() > closed(u)) {continue;}
            grow({ ...at(u, side, e), radius, height: 11.5 + 8 * size, turn, young: false }, half + i, 0.45 + 12 * radius, 2.1);
        }
        for (let i = 0; i * 2 < stretchLength + 8; i++)
        {
            const random = own(4, i, side);
            const u = (i + random()) * 2 - 4;
            const size = random();
            const height = 1.5 + 3.6 * size;
            const e = 0.45 + 0.25 * height + 2.2 * random();
            const turn = random() * 2 * Math.PI;
            if (random() > 0.72 * smoothstep(-6, 6, u) * smoothstep(-0.5, 0.15, patches(u / 9, side * 7))) {continue;}
            grow({ ...at(u, side, e), radius: height * 0.01375, height, turn, young: true }, half + 1000 + i, 0.3 + 0.25 * height, 1.3);
        }
        // Two more rows with boughs to the ground shut out the light, and behind them the trunks stand close.
        for (let j = 0; j < 5; j++)
        {
            for (let i = 0; i * 2.9 < stretchLength; i++)
            {
                const random = own(5 + j, i, side);
                const u = (i + 0.1 + 0.8 * random()) * 2.9;
                const e = 5.8 + (j + 0.1 + 0.8 * random()) * 3;
                const size = random();
                const turn = random() * 2 * Math.PI;
                if (random() > closed(u) * (0.97 - 0.09 * j)) {continue;}
                grow({ ...at(u, side, e), radius: 0.1 + 0.08 * size, height: 10 + 8 * size, turn, young: false, ...j > 1 && { shaded: true } }, half + 2000 + 200 * j + i, 5, 1.7);
            }
        }
    }
    return { trees, rocks };
}
