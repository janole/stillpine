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
