import { footprintsNear } from "./footprints.ts";
import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Circle, Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";
import type { WaterSampler } from "./water-sampler.ts";

/** The rows and columns of the sheet the cards are cut from. */
export const kinds = ["reed", "clubrush", "horsetail", "sedge"] as const;
export const variants = 4;

/** Each root carries a small fan of neighbouring stems. */
export interface Clump
{
    kind: typeof kinds[number];
    x: number;
    y: number;
    z: number;
    height: number;
    turn: number;
    tone: number;
}

/** Patchy margins on the lee side, with a clear lane out from the end of the walk. */
export function placeReeds({ roadAt }: Terrain, water: WaterSampler, height: Terrain["height"], approach: Pose,
    stones: readonly { x: number; z: number; radius: number }[])
{
    const { lake } = water;
    const { reeds, tall } = lake.dressing;
    const random = createRandom(lake.seed + 831);
    const beds = createNoise2(lake.seed + 832);
    const plants: Clump[] = [];
    const near = footprintsNear(stones);
    const span = lake.radius + 16;
    const spread = 0.3 * (reeds - 1);
    for (let i = -span; i < span; i += 0.42)
    {
        for (let j = -span; j < span; j += 0.42)
        {
            const x = lake.x + i + random() * 0.42;
            const z = lake.z + j + random() * 0.42;
            const bank = water.bankDistance(x, z);
            if (bank > 0.25 || bank < -11) {continue;}
            const across = (x - approach.x) * Math.cos(approach.yaw) - (z - approach.z) * Math.sin(approach.yaw);
            const gap = Math.hypot(x - approach.x, z - approach.z) < 16
                ? smoothstep(2.4, 5.8, Math.abs(across) + Math.min(0, beds(x * 0.21, z * 0.21) * 4)) : 1;
            if (!gap) {continue;}
            const { depth } = water.sample(x, z);
            if (depth > (tall ? 1.5 : 0.5)) {continue;}
            // Test just offshore even for sedges on dry ground, where fetch is always zero.
            const [dx, dz] = lake.offshore(x, z);
            const inset = Math.max(0, bank + 0.65) / Math.hypot(dx, dz);
            const fetch = water.fetch(x + dx * inset, z + dz * inset);
            const shelter = smoothstep(21 * reeds, 5 * reeds, fetch);
            const patch = -beds(x * 0.09, z * 0.09) + 0.32 * beds(x * 0.6, z * 0.6);
            const edge = depth < 0.24;
            if (random() >= gap * shelter * smoothstep(-0.2 - spread, 0.24 - spread, patch) * (edge ? 0.53 : 1)) {continue;}
            if (near(x, z).some(s => (x - s.x) ** 2 + (z - s.z) ** 2 < (s.radius + 0.18) ** 2)) {continue;}
            const kind = species(bank, tall ? depth : 0, random());
            const size = { sedge: 0.48, horsetail: 0.78, reed: 1.5, clubrush: 1.58 }[kind];
            plants.push({ kind, x, y: height(x, z), z, height: size * (1 + random() * (kind === "reed" ? 1 : 0.6)),
                turn: random() * Math.PI, tone: 0.55 + random() * 0.55 });
        }
    }
    return plants.filter(p => roadAt(p.x, p.z).edge > 0.3);
}

function species(bank: number, depth: number, choice: number)
{
    if (depth < 0.24) {return bank > -0.15 || choice < 0.4 ? "sedge" : "horsetail";}
    return choice < smoothstep(0.48, 1.4, depth) * 0.72 ? "clubrush" : "reed";
}

/** How much sky the plants block, on a half-metre grid around the lake. */
export function reedDensity(lake: Circle, plants: Clump[])
{
    const size = 4 * (lake.radius + 20);
    const data = new Uint8Array(size * size);
    for (const plant of plants)
    {
        const x = Math.floor(size / 2 + 2 * (plant.x - lake.x));
        const z = Math.floor(size / 2 + 2 * (plant.z - lake.z));
        for (let i = -1; i <= 1; i++)
        {
            for (let j = -1; j <= 1; j++)
            {
                const n = (z + j) * size + x + i;
                data[n] = Math.min(205, (data[n] ?? 0) + plant.height * 28 / (1 + i * i + j * j));
            }
        }
    }
    return { data, size };
}
