import { createNoise2, createRandom, smoothstep } from "./noise.ts";
import type { Circle, Terrain } from "./terrain.ts";
import type { TreeSpot } from "./tree-placement.ts";
import { tundraCover } from "./tundra.ts";

// Independent jittered samples keep gaps irregular. The same damp patches colour the ground
// and favour bilberries, while openings in the stand support more hair-grass.

/** Relative moisture from local variation and the lake, with saturated peat above one. In open country it is the cover, from scoured ridges at zero to grassy hollows at one. */
export function moistureField(terrain: Terrain)
{
    if (!terrain.wooded) {return tundraCover(terrain);}
    const noise = createNoise2(terrain.seed + 612);
    return (x: number, z: number, shore: number) =>
        smoothstep(-0.55, 0.48, noise(x * 0.28, z * 0.28) + 0.45 * noise(x, z) + 0.6 * smoothstep(12, 1, shore)) + terrain.bog(x, z) * 2;
}

/** The share of the seeded grass that grows on a cover of open country. */
export function grassShare(cover: number): number
{
    return 0.06 + 0.94 * smoothstep(0.3, 0.75, cover);
}

/** Half-extents of a floor stone at scale one, in metres. */
export const floorStoneSize = [0.074, 0.042, 0.053] as const;

/** A clump or fragment rooted at the rendered surface. */
export interface Patch
{
    /** Names the patch in the change log, by its place among the seeded samples. */
    id: string;
    kind: "grass" | "bilberry" | "stone" | "twig";
    x: number;
    y: number;
    z: number;
    turn: number;
    scale: number;
    limit: number;
    tilt: number;
}

/** Seed the walk and its surroundings, feathering the outer margin into the moss. */
export function placeFloor(terrain: Terrain, trees: readonly TreeSpot[], height: (x: number, z: number) => number, rocks: readonly Circle[] = []): Patch[]
{
    const random = createRandom(terrain.seed + 157);
    const moisture = moistureField(terrain);
    const cover = createNoise2(terrain.seed + 210);
    const patches: Patch[] = [];
    let samples = 0;
    const start = terrain.roadPoint(terrain.walk.start);
    const end = terrain.roadPoint(terrain.walk.end);
    const span = 6;
    const cells = span * 4;
    for (let left = start.x - 30; left < end.x + 30; left += span)
    {
        for (let top = end.z - 30; top < start.z + 30; top += span)
        {
            const nearby = trees.filter(t => Math.abs(t.x - left - span / 2) < span / 2 + 6 && Math.abs(t.z - top - span / 2) < span / 2 + 6);
            for (let i = 0; i < cells * cells; i++)
            {
                const id = "f" + samples++;
                const x = left + (i % cells + random()) / 4;
                const z = top + (Math.floor(i / cells) + random()) / 4;
                const roll = random();
                const pick = random();
                const turn = random() * Math.PI * 2;
                const size = random();
                const rank = random();
                const road = terrain.roadAt(x, z);
                const reach = Math.hypot(road.distance, Math.max(0, -road.along, road.along - terrain.walk.end));
                if (road.distance < 1.65 || road.track > 0 || road.edge < -0.5 || reach > 29) {continue;}
                const shore = terrain.shore(x, z);
                const density = road.growth * smoothstep(29, 17, reach) * smoothstep(0.6, 2, shore);
                if (roll >= density) {continue;}
                if (rocks.some(rock => Math.hypot(rock.x - x, rock.z - z) < rock.radius)) {continue;}

                const light = canopyLight(nearby, x, z);
                if (light === undefined) {continue;}

                const y = height(x, z);
                const dx = (height(x + 0.1, z) - y) * 10;
                const dz = (height(x, z + 0.1) - y) * 10;
                const gentle = smoothstep(0.85, 0.16, Math.hypot(dx, dz));
                const wet = moisture(x, z, shore);
                const colony = smoothstep(-0.3, 0.38, cover(x * 0.65, z * 0.65) + 0.35 * wet);
                const kind = chooseCover(pick, gentle, colony, wet, light, road.edge);
                if (!kind || kind === "twig" && !terrain.wooded) {continue;}
                if (!terrain.wooded && kind !== "stone" && size > grassShare(wet)) {continue;}

                const plant = kind === "grass" || kind === "bilberry";
                const scale = (0.55 + size * 0.78) * (plant ? 0.48 + 0.52 * road.growth : 1);
                const limit = plant ? 8 + rank ** 2 * 14 : 5 + rank * 7;
                const tilt = kind === "twig" ? Math.atan(dx * Math.cos(turn) - dz * Math.sin(turn)) : 0;
                patches.push({ id, kind, x, y, z, turn, scale, limit, tilt });
            }
        }
    }
    return patches;
}

// Approximate sky exposure with overlapping crowns. Nothing takes root inside a flare.
function canopyLight(nearby: TreeSpot[], x: number, z: number)
{
    let light = 1;
    for (const tree of nearby)
    {
        const d = (tree.x - x) ** 2 + (tree.z - z) ** 2;
        if (d < (tree.radius * 1.6 + 0.12) ** 2) {return undefined;}
        light *= 1 - smoothstep(30, 0, d) * (tree.young ? 0.32 : 0.84);
    }
    return light;
}

function chooseCover(pick: number, gentle: number, colony: number, wet: number, light: number, edge: number): Patch["kind"] | undefined
{
    const bush = gentle * colony * (0.62 - 0.3 * light) * smoothstep(0, 0.7, edge);
    const grass = (0.12 + light * 0.55) * (1 - 0.8 * colony) * (0.35 + gentle * 0.65);
    const rock = 0.025 + 0.08 * (1 - gentle) + 0.04 * (1 - wet);
    const litter = 0.024 + 0.08 * (1 - light);
    if (pick < bush) {return "bilberry";}
    if (pick < bush + grass) {return "grass";}
    if (pick < bush + grass + rock) {return "stone";}
    if (pick < bush + grass + rock + litter) {return "twig";}
    return undefined;
}
