import { footprintsNear } from "./footprints.ts";
import { drawnRadius, radiusAlong, shorelines } from "./lakes.ts";
import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";
import type { WaterSampler } from "./water-sampler.ts";

type Point = { x: number; z: number };
type Footprint = Point & { radius: number };
export type Species = "quillwort" | "shoreweed" | "pondweed" | "milfoil";
export type Root = Point & { kind: Species; y: number; height: number; turn: number; tone: number };
export type Pad = Footprint & { turn: number; tone: number; flower?: "white" | "yellow" };

function clear(x: number, z: number, radius: number, obstacles: readonly Footprint[])
{
    return obstacles.every(s => (x - s.x) ** 2 + (z - s.z) ** 2 > (radius + s.radius) ** 2);
}

function species(short: boolean, choice: number): Species
{
    if (short) {return choice < 0.6 ? "quillwort" : "shoreweed";}
    return choice < 0.55 ? "pondweed" : "milfoil";
}

/** Grow small colonies on sand and taller stands on the silty slope outside the lip. */
export function rootedPlants(terrain: Terrain, water: WaterSampler, height: Terrain["height"], stones: readonly Footprint[], sparse: boolean)
{
    const { lake } = water;
    const random = createRandom(lake.seed + 851);
    const patch = createNoise2(lake.seed + 852);
    const near = footprintsNear(stones);
    const roots: Root[] = [];
    const colonies = shorelines(lake).flatMap(side => Array.from({ length: Math.ceil(540 * side.outline.radius / drawnRadius) }, () => side));
    for (const { outline, water: wet } of colonies)
    {
        const angle = random() * Math.PI * 2;
        const bank = radiusAlong(outline, Math.cos(angle), Math.sin(angle));
        const radius = bank + wet * random() * 11;
        const cx = outline.x + radius * Math.cos(angle);
        const cz = outline.z + radius * Math.sin(angle);
        const short = -water.bankDistance(cx, cz) < terrain.shelfWidth(cx, cz);
        const kind = species(short, random());
        const count = short ? 62 : 14;
        for (let j = 0; j < count; j++)
        {
            const x = cx + (random() + random() - 1) * 1.25;
            const z = cz + (random() + random() - 1) * 1.25;
            const size = random();
            const tone = 0.68 + random() * 0.57;
            const turn = random() * 2 * Math.PI;
            if (sparse && j % 3 !== 0) {continue;}
            const distance = -water.bankDistance(x, z);
            if (distance < 0.45 || short !== (distance < terrain.shelfWidth(x, z))) {continue;}
            if (patch(x * 0.74, z * 0.74) < -0.15) {continue;}
            const y = height(x, z);
            const depth = water.meanLevel - y;
            if (depth < 0.16 || depth > 2.7 || !clear(x, z, 0.045, near(x, z))) {continue;}
            const length = short ? (kind === "quillwort" ? 0.19 : 0.12) * (0.54 + 0.46 * size) : depth * (0.48 + 0.43 * size);
            roots.push({ kind, x, y, z, height: Math.min(depth - 0.06, length), tone, turn });
        }
    }
    return roots.filter(p => terrain.roadAt(p.x, p.z).edge > 0);
}

/** One sheltered bay beside the approach, with gaps between the little rafts. */
export function lilyPads(water: WaterSampler, approach: Pose, stones: readonly Footprint[], sparse: boolean)
{
    const random = createRandom(water.lake.seed + 853);
    const pads: Pad[] = [];
    const sin = Math.sin(approach.yaw);
    const cos = Math.cos(approach.yaw);
    const centre = { x: approach.x - 4.3 * sin, z: approach.z - 4.3 * cos };
    for (const [side, forward] of [[-2.1, -0.7], [-1.4, 0.5], [1.9, 1.2], [2.4, 0.6]] as const)
    {
        for (let i = 0; i < 44; i++)
        {
            const x = centre.x + side * cos - forward * sin + random() + random() - 1;
            const z = centre.z - side * sin - forward * cos + random() + random() - 1;
            const radius = 0.078 + random() * 0.094;
            const tone = random();
            const turn = random() * 2 * Math.PI;
            if (sparse && i >= 9) {continue;}
            const { depth } = water.sample(x, z);
            if (depth < 0.38 || depth > 1.25 || water.fetch(x, z) > 12) {continue;}
            if (!clear(x, z, radius, stones) || !clear(x, z, radius * 0.88, pads)) {continue;}
            const flower = pads.length % 13 === 2 ? side < 0 ? "white" : "yellow" : undefined;
            pads.push({ x, z, radius, tone, turn, flower });
        }
    }
    return { centre, pads };
}

/** The square of water the rafts are stamped onto: texels and metres across. */
export const padSheet = { size: 1024, span: 10 };

/**
 * Stamps the rafts into a single local field for the displaced surface itself. Red and green
 * store premultiplied leaf pigment, blue shelters nearby water, alpha covers it.
 */
export function padPixels(centre: Point, pads: readonly Pad[])
{
    const { size, span } = padSheet;
    const pixels = new Uint8Array(size * size * 4);
    for (const pad of pads)
    {
        const cx = (0.5 + (pad.x - centre.x) / span) * size - 0.5;
        const cz = (0.5 + (pad.z - centre.z) / span) * size - 0.5;
        const radius = pad.radius * size / span;
        const extent = radius * 2.4;
        for (let j = Math.floor(cz - extent); j <= cz + extent; j++)
        {
            for (let i = Math.floor(cx - extent); i <= cx + extent; i++)
            {
                const n = (j * size + i) * 4;
                const d = Math.hypot(i - cx, j - cz) / radius;
                pixels[n + 2] = Math.max(pixels[n + 2] ?? 0, 245 * smoothstep(2.4, 0.85, d));
                const angle = Math.atan2(j - cz, i - cx) - pad.turn;
                const edge = 0.94 + 0.06 * Math.cos(angle * 2) + 0.025 * Math.sin(angle * 7);
                if (d > edge || (d > 0.16 && Math.cos(angle) > 0.985)) {continue;}
                const vein = Math.max(0, Math.cos(angle * 11 + d * 1.4)) ** 9;
                const light = (0.63 + 0.42 * d + 0.25 * vein + (d > edge - 0.07 ? 0.24 : 0)) * (0.7 + 0.6 * pad.tone);
                pixels[n] = light * (15 + 13 * pad.tone);
                pixels[n + 1] = light * 42;
                pixels[n + 3] = 255;
            }
        }
    }
    return pixels;
}
