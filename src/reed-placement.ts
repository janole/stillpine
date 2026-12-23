import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";
import type { WaterSampler } from "./water-sampler.ts";

/** Each root carries a small fan of neighbouring stems. */
export interface Clump
{
    kind: "reed" | "sedge" | "horsetail" | "clubrush";
    x: number;
    y: number;
    z: number;
    height: number;
    turn: number;
    tone: number;
}

/** Patchy margins on the lee side, with a clear lane out from the end of the walk. */
export function placeReeds({ seed, roadAt }: Terrain, water: WaterSampler, height: Terrain["height"], approach: Pose,
    stones: readonly { x: number; z: number; radius: number }[])
{
    const { lake } = water;
    const random = createRandom(seed + 831);
    const beds = createNoise2(seed + 832);
    const plants: Clump[] = [];
    const span = lake.radius + 16;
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
            if (depth > 1.5) {continue;}
            // Test just offshore even for sedges on dry ground, where fetch is always zero.
            const inset = Math.max(0, bank + 0.65) / Math.hypot(x - lake.x, z - lake.z);
            const fetch = water.fetch(x + (lake.x - x) * inset, z + (lake.z - z) * inset);
            const shelter = smoothstep(21, 5, fetch);
            const patch = -beds(x * 0.09, z * 0.09) + 0.32 * beds(x * 0.6, z * 0.6);
            const edge = depth < 0.24;
            if (random() >= gap * shelter * smoothstep(-0.2, 0.24, patch) * (edge ? 0.53 : 1)) {continue;}
            if (stones.some(s => (x - s.x) ** 2 + (z - s.z) ** 2 < (s.radius + 0.18) ** 2)) {continue;}
            const kind = species(bank, depth, random());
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
