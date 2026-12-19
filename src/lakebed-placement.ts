import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import type { TreeSpot } from "./tree-placement.ts";
import type { WaterSampler } from "./water-sampler.ts";

// Use the forest floor's jittered cells and a separate random stream so the stand never moves.
// Stones thin out in sheltered pockets. Glacial boulders collect at the break in slope.

/** Submerged stones and fallen limbs anchored to the ground triangles. */
export function placeLakebed(terrain: Terrain, trees: readonly TreeSpot[], height: Terrain["height"], fetch: WaterSampler["fetch"])
{
    const { lake, shore, waterLevel, seed } = terrain;
    const random = createRandom(seed + 810);
    const scatter = createNoise2(seed + 811);
    const stones = [];
    const span = lake.radius + 16;
    for (let i = -span; i < span; i += 0.5)
    {
        for (let j = -span; j < span; j += 0.5)
        {
            const x = lake.x + i + random() / 2;
            const z = lake.z + j + random() / 2;
            const distance = -shore(x, z);
            if (distance < 0.38 || distance > 12) {continue;}
            const edge = distance - terrain.shelfWidth(x, z);
            if (edge > 1.5) {continue;}
            const rim = smoothstep(1.8, 0, Math.abs(edge));
            const open = smoothstep(3, lake.radius, fetch(x, z));
            const patch = smoothstep(-0.45, 0.45, scatter(x * 0.7, z * 0.7));
            if (random() > (0.25 + 0.48 * open + 0.4 * rim) * patch) {continue;}
            const radius = 0.025 + random() ** 3 * (0.13 + 0.52 * rim);
            const y = height(x, z);
            if (y + radius >= waterLevel - 0.04) {continue;}
            stones.push({ x, y, z, radius, turn: random() * Math.PI * 2, tone: 0.45 + random() * 0.85 });
        }
    }

    const logs = [];
    for (const tree of trees)
    {
        const bank = shore(tree.x, tree.z);
        if (bank > 8 || tree.height < bank + 5 || random() > 0.16) {continue;}
        const heading = Math.atan2(lake.z - tree.z, lake.x - tree.x) + (random() - 0.5) * 0.5;
        const point = (d: number) =>
        {
            const x = tree.x + d * Math.cos(heading);
            const z = tree.z + d * Math.sin(heading);
            return { x, y: height(x, z), z };
        };
        const start = point(bank + 1.1 + random());
        const end = point(bank + 3 + random() * 2);
        const radius = Math.min(tree.radius * 0.8, 0.14);
        if (Math.max(start.y, end.y) + 2 * radius > waterLevel - 0.08) {continue;}
        if (-shore(end.x, end.z) > terrain.shelfWidth(end.x, end.z)) {continue;}
        logs.push({ start, end, radius });
    }
    return { stones: stones.filter(s => terrain.roadAt(s.x, s.z).edge > s.radius), logs };
}

/** Share the original shoreline erratics and their random sequence with plant placement. */
export function shoreRocks({ seed, lake, roadAt }: Terrain, water: WaterSampler)
{
    const rocks = [];
    const random = createRandom(seed + 642);
    for (let i = 0; i < 320; i++)
    {
        const angle = Math.floor(i / 10) * 2.4 + (random() - 0.5) * 0.19;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        // The sampler measures radial distance, so one query finds the bank on this bearing.
        const radius = lake.radius - water.bankDistance(lake.x + dx * lake.radius, lake.z + dz * lake.radius) + 4 * random() - 1.5;
        const x = lake.x + dx * radius;
        const z = lake.z + dz * radius;
        const size = 0.23 + random() ** 3 * 1.55;
        const y = water.sample(x, z).bed;
        const rotation = [random() * 0.4, random() * Math.PI, random() * 0.45] as const;
        rocks.push({ x, y, z, radius: size, rotation, scale: 0.35 + random() * 0.38, tone: 0.5 + random() });
    }
    // Thin after drawing all random numbers to keep the other banks unchanged.
    return rocks.filter(rock => roadAt(rock.x, rock.z).edge > rock.radius);
}

/** Carry the first metre of open water up the dry bank along the same radial profile. */
export function bankExposure({ lake }: Terrain, fetch: WaterSampler["fetch"], x: number, z: number, shore: number)
{
    if (shore > -1)
    {
        const dx = lake.x - x;
        const dz = lake.z - z;
        const scale = (shore + 1) / Math.hypot(dx, dz);
        x += dx * scale;
        z += dz * scale;
    }
    return Math.min(1, fetch(x, z) / lake.radius);
}

/** Fixed aprons around erratics, with gaps and a few independent pockets between them. */
export function shorePebbles(terrain: Terrain, water: WaterSampler, height: Terrain["height"])
{
    const random = createRandom(terrain.seed + 813);
    const { lake, waterLevel } = terrain;
    const stones: ReturnType<typeof placeLakebed>["stones"] = [];
    const rocks = shoreRocks(terrain, water);
    for (let i = 0; i < rocks.length + 160; i++)
    {
        const rock = rocks[i];
        const angle = random() * Math.PI * 2;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        const distance = rock ? rock.radius + 0.15
            : lake.radius - terrain.shore(lake.x + dx * lake.radius, lake.z + dz * lake.radius) + random() * 3 - 1.5;
        const cx = (rock?.x ?? lake.x) + dx * distance;
        const cz = (rock?.z ?? lake.z) + dz * distance;
        const open = bankExposure(terrain, water.fetch, cx, cz, terrain.shore(cx, cz));
        const count = 2 + random() * (5 + 6 * open);
        for (let n = 0; n < count; n++)
        {
            const turn = random() * Math.PI * 2;
            const spread = 0.1 + random() ** 2 * 0.85;
            const x = cx + Math.cos(turn) * spread;
            const z = cz + Math.sin(turn) * spread;
            const shore = terrain.shore(x, z);
            if (shore > 2.8 || shore < -3 || terrain.roadAt(x, z).edge < 0.65) {continue;}
            const y = height(x, z);
            const depth = waterLevel - y;
            const cover = smoothstep(2.8, 0.5, shore) * smoothstep(0.75, 0.18, depth);
            if (random() > cover || rocks.some(r => (x - r.x) ** 2 + (z - r.z) ** 2 < (0.8 * r.radius) ** 2)) {continue;}
            const radius = 0.025 + random() ** 2 * (0.035 + open * 0.04);
            if (stones.some(s => (x - s.x) ** 2 + (z - s.z) ** 2 < (0.85 * (radius + s.radius)) ** 2)) {continue;}
            stones.push({ x, y: y - 0.15 * radius, z, radius, turn: random() * Math.PI * 2, tone: 0.55 + random() * 1.05 });
        }
    }
    return stones;
}
