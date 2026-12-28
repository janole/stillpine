import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";

// The smallest chips live in a filterable texture. Larger fragments rise through the surface,
// especially where wheels have swept loose stone onto the shoulders and central ridge.

/** Packed brightness, x/z slope and mineral tint or relief for a seamless bed of fine gravel. */
export function gravelPixels(seed: number, size: number, alpha: "tint" | "height" = "tint"): Uint8Array
{
    const random = createRandom(seed + 401);
    const data = new Uint8ClampedArray(size * size * 4);
    for (let i = 0; i < data.length; i += 4)
    {
        data[i] = 60 + random() * 110;
        data[i + 1] = 80 + random() * 96;
        data[i + 2] = 80 + random() * 96;
        const tint = 100 + random() * 56;
        data[i + 3] = alpha === "height" ? 0 : tint;
    }
    // Scatter flattened, bevelled chips across both seams. Dark rims suggest contact with fines.
    for (let n = 0; n < size * size / 22; n++)
    {
        const x = Math.floor(random() * size);
        const z = Math.floor(random() * size);
        const radius = 1.4 + random() ** 3 * 6;
        const extent = Math.ceil(radius);
        const aspect = 1 + random() * 0.9;
        const angle = random() * Math.PI;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const tone = 65 + random() * 175;
        const tint = random() * 255;
        for (let j = -extent; j <= extent; j++)
        {
            for (let i = -extent; i <= extent; i++)
            {
                const u = (i * c + j * s) / radius;
                const v = (j * c - i * s) * aspect / radius;
                const r = Math.max(Math.abs(u), Math.abs(v), (Math.abs(u) + Math.abs(v)) * 0.76);
                if (r > 1) {continue;}
                const k = ((x + i + size) % size + (z + j + size) % size * size) * 4;
                const slope = 35 + 88 * smoothstep(0.35, 0.85, r);
                data[k] = tone * (1 - 0.72 * smoothstep(0.66, 1, r)) + 25 * (random() - 0.5);
                data[k + 1] = 128 + (u * c - v * s) * slope;
                data[k + 2] = 128 + (u * s + v * c) * slope;
                data[k + 3] = alpha === "height" ? (120 + 18 * radius) * (1 - 0.8 * r * r) : tint;
            }
        }
    }
    return new Uint8Array(data.buffer);
}

/** A loose stone's YXZ Euler rotation from its seeded turn: tipped a little, as it settled. */
export function stoneRotation(turn: number): [number, number, number]
{
    return [Math.sin(turn * 7) * 0.26, turn, Math.cos(turn * 3) * 0.22];
}

// The stones lie on the resident ground, and a long road leaves that.
function residentRoad({ core, road, roadPoint }: Terrain): Terrain["road"]
{
    const inside = (along: number): boolean =>
    {
        const { x, z } = roadPoint(along);
        return Math.max(Math.abs(x - core.x), Math.abs(z - core.z)) < core.radius - 4;
    };
    let { start, end } = road;
    while (start < end && !inside(start)) {start++;}
    while (start < end && !inside(end)) {end--;}
    return { start, end };
}

/** Seeded stones in metres, with each centre buried just below the sampled soil. */
export function placeStones(terrain: Terrain, roadHeight: (x: number, z: number) => number)
{
    const random = createRandom(terrain.seed + 402);
    const scatter = createNoise2(terrain.seed + 403);
    const stones = [];
    const { start, end } = residentRoad(terrain);
    for (let i = 0; i < (end - start) * 310; i++)
    {
        const point = terrain.roadPoint(start + random() * (end - start));
        const side = (random() - 0.5) * 6.4;
        const x = point.x + Math.cos(point.yaw) * side;
        const z = point.z - Math.sin(point.yaw) * side;
        const road = terrain.roadAt(x, z);
        const shoulder = smoothstep(-1, -0.1, road.edge);
        const density = (0.44 + 0.43 * shoulder + scatter(x * 1.8, z * 1.8) * 0.52)
            * (1 - 0.93 * road.track) * (1 - smoothstep(0, 0.88, road.edge));
        if (random() > density) {continue;}
        const radius = (0.011 + random() ** 3 * (0.026 + 0.034 * shoulder)) * (1 - road.track * 0.48);
        stones.push({
            /** Names the stone in the change log. */
            id: "s" + i,
            x, y: roadHeight(x, z) - radius * 0.12, z, radius,
            breadth: radius * (0.52 + random() * 0.46),
            rise: radius * (0.4 + random() * 0.4),
            turn: random() * Math.PI * 2,
            tone: 0.54 + random() ** 1.6 * 1.22,
        });
    }
    return stones;
}
