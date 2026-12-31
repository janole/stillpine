import { barkDistance, flare, moistureField, spruceShade } from "./floor-placement.ts";
import type { Batch } from "./instances.ts";
import { pack } from "./instances.ts";
import type { Noise2 } from "./noise.ts";
import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { RoadSample, Terrain } from "./terrain.ts";
import type { Tile } from "./world-tile.ts";
import { drawnHeight, rocksNear, shelterAround, span, treesNear } from "./world-tile.ts";

// Where the ferns, bracken, heather, lingonberry, moss, shrubs and sedge of `?fx=plants:mixed` grow. A `PlantRule`
// says how many plants of a kind a place carries per square metre and how large they get, so another
// planting is another rule. Each kind has a lattice of its own over the whole world and each cell its
// own random numbers: a plant depends on neither the tile that asked for it nor the other kinds, so
// tiles agree at their seams and changing one kind leaves the rest in place. Pure, for the Node tests.

/** The kinds a rule can plant. */
export const plantKinds = ["fern", "bracken", "heather", "lingonberry", "moss", "shrub", "sedge"] as const;
export type PlantKind = typeof plantKinds[number];

/** How many shapes each kind has. */
export const plantVariants = 3;

/** How thickly a kind grows at a place, in plants per square metre, and their size, where 1 is usual. */
export interface Growth
{
    density: number;
    size: number;
    /** Stretches the distance at which the kind is gone, up to `farReach`. */
    reach?: number;
}

/** What a rule can go by. */
export interface PlantSite
{
    x: number;
    z: number;
    road: RoadSample;
    /** Metres to the waterline. */
    shore: number;
    /** As `moistureField` has it: up to one in the woods, more on peat, and the cover in open country. */
    moisture: number;
    /** The open sky left by the crowns, from zero to one. */
    light: number;
    /** Metres to the nearest trunk's bark or rock, up to a few metres. */
    trunk: number;
    /** Metres to the nearest spruce's bark, up to a few metres. */
    spruce: number;
}

/** Says how a kind grows at a place. A density above the kind's `most` is cut off there. */
export type PlantRule = (kind: PlantKind, site: PlantSite) => Growth;

interface Habit
{
    /** Cells along a tile's side; each holds one plant at most. */
    cells: number;
    /** The highest density a rule can ask for. */
    most: number;
    /** The distances at which the first and the last plant are gone, in metres. */
    reach: readonly [number, number];
    /** How far each lies back with the slope. */
    lean: number;
}

/** What sets the kinds apart whatever the rule. */
export const habits: Record<PlantKind, Habit> = {
    fern: { cells: 56, most: 2.6, reach: [18, 36], lean: 0.3 },
    bracken: { cells: 40, most: 1.3, reach: [22, 36], lean: 0.1 },
    heather: { cells: 76, most: 4.8, reach: [13, 28], lean: 0.6 },
    lingonberry: { cells: 100, most: 8, reach: [8, 19], lean: 1 },
    moss: { cells: 64, most: 3.4, reach: [10, 24], lean: 1 },
    shrub: { cells: 56, most: 2.6, reach: [16, 36], lean: 0.3 },
    sedge: { cells: 76, most: 4.8, reach: [14, 30], lean: 0.2 },
};

/** The farthest any plant is drawn, in metres, unless its rule stretches that. */
export const plantReach = 36;

/** How far a rule may stretch a kind's reach. */
export const farReach = 1.55;

/** One plant rooted at the drawn ground. */
export interface Plant
{
    kind: PlantKind;
    variant: number;
    x: number;
    y: number;
    z: number;
    turn: number;
    scale: number;
    /** Metres at which it has shrunk away. */
    limit: number;
    /** The ground's rise per metre along x and z, as far as the kind follows it. */
    slope: readonly [number, number];
    /** Two free random numbers, for its colour. */
    tone: number;
    age: number;
}

/** How much a place suits lush ferns, from zero to one: beneath spruces and in a belt along the water. The pine heath between has only single ones and small groups. */
export function fernShade({ spruce, shore }: Pick<PlantSite, "spruce" | "shore">): number
{
    return Math.max(spruceShade(spruce), smoothstep(16, 5, shore));
}

/** The noise behind the largest patches, by its salt and the metres its features measure. The ground is coloured by the same (ground-cover.ts). */
export const patchNoise = {
    bracken: { salt: 1423, size: 15 },
    heather: { salt: 1427, size: 6 },
    lingonberry: { salt: 1429, size: 4.5 },
} as const;

/** The forest's own planting: each kind in patches where it finds its moisture and light. */
export function naturalPlanting(terrain: Terrain): PlantRule
{
    const noise = (salt: number): Noise2 => createNoise2(terrain.seed + salt);
    const patches = (kind: keyof typeof patchNoise): Noise2 =>
    {
        const { salt, size } = patchNoise[kind];
        const field = noise(salt);
        return (x, z) => field(x / size, z / size);
    };
    const [ferns, brackens, heathers, berries, ragged] = [noise(1409), patches("bracken"), patches("heather"), patches("lingonberry"), noise(1433)];
    return (kind, site) =>
    {
        // Left to the floor's own bilberry and grass.
        if (kind === "shrub" || kind === "sedge") {return { density: 0, size: 1 };}
        const { x, z, road, moisture, light, shore } = site;
        const edge = ragged(x / 1.6, z / 1.6);
        const bog = smoothstep(1.1, 1.6, moisture);
        // Plants stay smaller and thinner where the road is kept clear.
        const verge = smoothstep(0.1, 1.5, road.edge);
        const bank = smoothstep(0.8, 2.5, shore);
        switch (kind)
        {
            case "fern":
            {
                // The verge gets the water that runs off the road.
                const ditch = smoothstep(5, 1, road.edge);
                const damp = smoothstep(0.42, 0.92, moisture + 0.22 * ditch);
                const patch = smoothstep(-0.14, 0.26, ferns(x / 7.5, z / 7.5) + 0.28 * edge);
                const lush = Math.max(fernShade(site), ditch) * patch;
                const group = 0.3 * smoothstep(0.3, 0.55, ferns(x / 2.6 + 0.5, z / 2.6 + 0.5));
                return { density: 2.5 * damp * Math.max(lush, group) * (1 - 0.45 * light) * (1 - bog) * verge * bank, size: (0.62 + 0.45 * patch) * (0.7 + 0.3 * verge) };
            }
            case "bracken":
            {
                const patch = smoothstep(0.06, 0.4, brackens(x, z) + 0.2 * edge);
                return { density: 1.25 * patch * (0.3 + 0.7 * light) * smoothstep(0, 0.4, moisture) * (1 - bog) * verge * bank, size: 0.7 + 0.35 * patch };
            }
            case "heather":
            {
                const dry = Math.max(smoothstep(0.8, 0.35, moisture), 0.7 * bog);
                const patch = smoothstep(0.02, 0.36, heathers(x, z) + 0.3 * edge);
                return { density: 3.4 * dry * patch * smoothstep(0.25, 0.85, light) * verge * bank, size: 0.72 + 0.4 * patch };
            }
            case "lingonberry":
            {
                const dry = smoothstep(1, 0.5, moisture);
                const patch = smoothstep(-0.1, 0.24, berries(x, z) + 0.3 * edge);
                return { density: 6.5 * dry * patch * (0.45 + 0.55 * smoothstep(0, 0.5, light)) * verge * bank, size: 0.8 + 0.35 * patch };
            }
            default:
            {
                const damp = smoothstep(0.35, 0.9, moisture);
                const foot = smoothstep(1.1, 0.15, site.trunk);
                return { density: (1.3 * damp * (1 - 0.6 * light) + 1.9 * foot) * smoothstep(-0.5, 0.3, edge) * verge * bank, size: 0.65 + 0.45 * damp };
            }
        }
    };
}

/** The plants rooted in a tile, on the walk's ground as well as on a streamed tile's. */
export function placePlants(terrain: Terrain, tile: Tile, rule: PlantRule = naturalPlanting(terrain), walk?: (x: number, z: number) => number): Plant[]
{
    const height = drawnHeight(terrain, walk);
    const moisture = moistureField(terrain);
    const shelter = shelterAround(terrain);
    // Moss climbs the foot of a rock as it does a trunk's, whose flare counts as part of it.
    // The ferns leave a margin about a rock, or none would be seen from the road.
    const standing = treesNear(terrain, tile);
    const spruces = standing.filter(tree => tree.kind === "spruce");
    const trees = [...standing, ...rocksNear(terrain, tile).map(({ x, z, radius }) => ({ x, z, radius: 1.45 * radius / flare }))];
    const plants: Plant[] = [];
    for (const [order, kind] of plantKinds.entries())
    {
        const { cells, most, reach, lean } = habits[kind];
        const pitch = span / cells;
        const left = Math.round((tile.x - terrain.core.x) / span) * cells;
        const top = Math.round((tile.z - terrain.core.z) / span) * cells;
        for (let i = 0; i < cells * cells; i++)
        {
            const column = i % cells;
            const row = Math.floor(i / cells);
            const random = createRandom(terrain.seed * 7919 + 1511 * order ^ Math.imul(left + column, 73856093) ^ Math.imul(top + row, 19349663));
            // The density this cell needs; most cells drop out before anything is looked up.
            const needed = random() / (pitch * pitch);
            if (needed >= most) {continue;}
            const x = tile.x + (column + 0.08 + 0.84 * random()) * pitch;
            const z = tile.z + (row + 0.08 + 0.84 * random()) * pitch;
            const road = terrain.roadAt(x, z);
            if (road.edge < 0.1 || road.track > 0) {continue;}
            const shore = terrain.shore(x, z);
            if (shore < 0.8) {continue;}
            const bare = smoothstep(0.15, 0.45, terrain.sand?.(x, z, shore) ?? 0);
            if (bare === 1) {continue;}
            // Looked up only by the rules that ask.
            const site: PlantSite = {
                x, z, road, shore,
                get moisture() { return moisture(x, z, shore); },
                get light() { return 1 - shelter(x, z); },
                get trunk() { return barkDistance(trees, x, z); },
                get spruce() { return barkDistance(spruces, x, z); },
            };
            const { density: wild, size, reach: stretch = 1 } = rule(kind, site);
            const density = wild * (1 - bare);
            if (needed >= density || site.trunk < 0.06) {continue;}
            const y = height(x, z);
            const dx = (height(x + 0.15, z) - y) / 0.15;
            const dz = (height(x, z + 0.15) - y) / 0.15;
            if (needed >= density * smoothstep(1.1, 0.5, Math.hypot(dx, dz))) {continue;}
            const rank = random();
            plants.push({
                kind,
                variant: Math.floor(random() * plantVariants),
                x,
                y,
                z,
                turn: random() * 2 * Math.PI,
                scale: size * (0.72 + 0.56 * random()),
                limit: (reach[0] + (reach[1] - reach[0]) * rank) * stretch,
                slope: [dx * lean, dz * lean],
                tone: random(),
                age: random(),
            });
        }
    }
    return plants;
}

/** The plants of one shape in a tile, ready for the GPU. */
export interface PlantBatch extends Required<Batch>
{
    kind: PlantKind;
    variant: number;
    /** Root x, y, z and `limit`, four numbers a plant. */
    roots: Float32Array;
}

/** Sorts a tile's plants by shape into instance buffers. */
export function packPlants(plants: readonly Plant[]): PlantBatch[]
{
    const batches: PlantBatch[] = [];
    for (const kind of plantKinds)
    {
        for (let variant = 0; variant < plantVariants; variant++)
        {
            const group = plants.filter(plant => plant.kind === kind && plant.variant === variant);
            if (!group.length) {continue;}
            const roots = Float32Array.from(group.flatMap(({ x, y, z, limit }) => [x, y, z, limit]));
            batches.push({ kind, variant, roots, ...pack(group, ({ x, y, z, turn, scale, slope: [dx, dz], tone, age }, transform, tint) =>
            {
                transform.position.set(x, y, z);
                // The ground's normal is (-dx, 1, -dz).
                transform.rotation.set(-Math.atan(dz), 0, Math.atan(dx), "XYZ");
                transform.rotateY(turn);
                transform.scale.setScalar(scale);
                const light = 0.8 + 0.4 * tone;
                // A few of each kind are past their best.
                const faded = kind === "fern" || kind === "bracken" ? smoothstep(0.75, 1, age) : 0;
                tint.setRGB(light * (1 + 0.75 * faded), light * (1 + 0.1 * faded), light * (1 - 0.2 * faded));
            }) });
        }
    }
    return batches;
}
