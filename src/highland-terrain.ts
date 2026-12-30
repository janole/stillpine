import { highlandHalf, highlandLandmarks, highlandPlaces, highlandRoad } from "./highland-road.ts";
import { basinHeight, createLake, homeSeed } from "./lakes.ts";
import { createNoise2, fbm, smoothstep } from "./noise.ts";
import type { Alignment } from "./roads.ts";
import { roadIndex } from "./roads.ts";
import type { BedProfile, Circle, RoadPoint, RoadSample, Terrain } from "./terrain.ts";
import { groundNormal } from "./terrain.ts";

// The road sets the elevations. A shallow rise hides the lake, then the gravel drops to
// its west bank. Beyond the notch it climbs to the northern pass and descends to the flats.
function grade(along: number): number
{
    return 12 + 16 * smoothstep(40, 390, along) - 21 * smoothstep(390, 1070, along)
        + 19 * smoothstep(1250, 1870, along) - 14 * smoothstep(1870, 2620, along)
        + 116 * smoothstep(2760, 5450, along) - 112 * smoothstep(5450, 7270, along)
        + 18 * smoothstep(7770, 8500, along) - 23 * smoothstep(8500, 9550, along);
}

// Carry the grade out into the hills. Each corner of a coarse grid takes a weighted
// mean of heights down the whole road, so the two sides of a switchback share a slope.
function hillside(roadPoint: Terrain["roadPoint"], length: number)
{
    const step = 32;
    const points = Array.from({ length: Math.ceil(length / step) + 1 }, (_, i) => roadPoint(i * step));
    const heights = new Map<number, number>();
    const corner = (i: number, j: number) =>
    {
        const key = i * 4096 + j;
        const known = heights.get(key);
        if (known !== undefined) {return known;}
        let sum = 0;
        let weights = 0;
        for (const { x, y, z } of points)
        {
            const weight = 1 / (step ** 2 + (x - i * step) ** 2 + (z - j * step) ** 2) ** 2;
            sum += weight * y;
            weights += weight;
        }
        const value = sum / weights;
        heights.set(key, value);
        return value;
    };
    return (x: number, z: number) =>
    {
        const i = Math.floor(x / step);
        const j = Math.floor(z / step);
        const u = x / step - i;
        const v = z / step - j;
        const row = (k: number) => corner(i, k) * (1 - u) + corner(i + 1, k) * u;
        return row(j) * (1 - v) + row(j + 1) * v;
    };
}

// Keep the future crossings and campsite open. Use the nominal lake circle here
// because the detailed shoreline gives way to that circle beyond 100 m.
function outside({ x, z, radius }: Circle, width: number, atX: number, atZ: number)
{
    return smoothstep(radius, radius + width, Math.hypot(atX - x, atZ - z));
}

/** A low crown with two compacted strips, fading into the gravel shoulders. The stones spill `spill` metres over the graded edge, which keeps its shape. */
function gravel(road: Alignment, wear: number, interior: number, spill: number): RoadSample
{
    const { distance, halfWidth, side, condition } = road;
    const graded = distance - halfWidth;
    const edge = graded - spill;
    const track = 1 - smoothstep(0.08, 0.4, Math.abs(distance - 0.91));
    const growth = (1 - track) * smoothstep(-0.4, 0.6, edge);
    const depth = condition === "rutted" ? 0.02 + 0.03 * interior : 0.02;
    const ripple = condition === "washboard" ? 0.008 * interior * Math.sin(road.along * 4) : 0;
    const offset = (track * (ripple - depth) - 0.05 * smoothstep(0, halfWidth, distance)) * smoothstep(1, 0, graded);
    return { ...road, edge, track, lane: side, damp: track * wear, growth, offset };
}

/** The highland itinerary and its lake. The resident square covers the walk to the west bank. */
export function highlandTerrain(seed: number, bed: BedProfile): Terrain
{
    const { links, length, stations, at } = highlandRoad();
    const nearest = roadIndex(links);
    const relief = createNoise2(seed);
    const detail = createNoise2(seed + 101);
    const home = createLake({
        ...highlandPlaces.lake, name: "Sadelvatn", seed: homeSeed, level: 0, basin: 60, rise: 0.7,
        dressing: { tall: false, reeds: 0.1, stones: 0.25 },
    }, seed, bed, relief);
    const roadPoint = (along: number): RoadPoint =>
    {
        const { x, z, dx, dz } = at(along);
        return { x, z, yaw: Math.atan2(-dx, -dz), y: grade(along) };
    };
    const hills = hillside(roadPoint, length);
    const sections = new Map(links.map((link, i) => [link.name, { start: link.start ?? 0, end: links[i + 1]?.start ?? length }]));
    const roadAt = (x: number, z: number): RoadSample =>
    {
        const road = nearest(x, z);
        const spill = road.distance < 9 ? 1.5 * smoothstep(9, 6, road.distance) * smoothstep(-0.2, 0.75, detail(x / 6.5, z / 6.5) + 0.45 * detail(x / 1.6, z / 1.6)) : 0;
        if (road.distance >= 2) {return gravel(road, 0, 0, spill);}
        const section = sections.get(road.link);
        const interior = section ? smoothstep(0, 12, Math.min(road.along - section.start, section.end - road.along)) : 0;
        return gravel(road, smoothstep(-0.5, 0.5, detail(x / 4, z / 4)), interior, spill);
    };
    const surface = (x: number, z: number) =>
    {
        const road = roadAt(x, z);
        const shore = home.shore(x, z);
        if (shore < 0) {return { road, shore, height: home.level - home.bedDepth(x, z, -shore) };}
        // End the cut before the inside of the tightest turn (26 m radius).
        // Leave level shoulders wide enough to park at each start.
        if (road.distance <= 8) {return { road, shore, height: grade(road.along) + road.offset };}
        const cut = smoothstep(20, 8, road.distance);
        const { ford, basin, camp } = highlandPlaces;
        const open = outside(home, 360, x, z);
        const rough = open * smoothstep(8, 110, road.distance) *
            outside(ford, 80, x, z) * outside(basin, 110, x, z) * outside(camp, 80, x, z);
        const rolls = 28 * fbm(relief, x / 220, z / 220, 4) + 0.45 * detail(x / 9, z / 9);
        const country = hills(x, z) + rough * rolls - 3 * (1 - open) * smoothstep(8, 48, road.distance);
        const bank = basinHeight(home, shore, Math.max(home.level + 0.8, country), 0, 16);
        const height = cut * grade(road.along) + (1 - cut) * bank;
        return { road, shore, height };
    };
    const height = (x: number, z: number) => surface(x, z).height;
    return {
        seed, dense: false, wooded: false, roadHalfWidth: 2.75, links, roadPoint, roadAt,
        walk: { start: 1050, end: 1100 },
        road: { start: 0, end: length },
        stations,
        lakes: [home], home, lakeAt: () => home, lakeSight: 900, shore: home.shore, shelfWidth: home.shelfWidth,
        landmarks: highlandLandmarks,
        clearing: highlandPlaces.camp, clearCut: () => false, bog: () => 0,
        core: { x: 0, z: 816, radius: 102 },
        bounds: { x: 0, z: 0, radius: highlandHalf },
        surface, height, normal: groundNormal(height),
    };
}
