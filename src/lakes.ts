import type { Noise2 } from "./noise.ts";
import { createNoise2, fbm, smoothstep } from "./noise.ts";
import type { BedProfile, Circle } from "./terrain.ts";

// The world's lakes. Each has its own place, size, outline, water level, lakebed and name, and may
// hold islands. The terrain asks the nearest one, and ground far from it skips the outline's noise. Lakes
// must lie far enough apart that the land is untouched where the nearest changes.
//
// Shore distances are measured along the ray from the lake's middle (an island's, near one), so one
// query on the nominal circle finds the bank on that bearing.

/** What describes a lake. */
export interface LakeSpec extends Circle
{
    /** What the maps call it. */
    name: string;
    /** Varies the outline, added to the world's seed. */
    seed: number;
    /** Height of the water, or `below` the lowest ground around it if left out. */
    level?: number;
    /** Metres below that ground, just enough to hold the water if left out. A deeper lake shows more of itself from a road. */
    below?: number;
    /** The page's own profile if left out. */
    bed?: BedProfile;
    /** Nominal island outlines in world metres, inside the bank. */
    islands?: readonly Circle[];
    /** Keeps the southern bank round for a road that wades across it. */
    ford?: boolean;
    /** Where the stand opens onto the water. */
    opening?: Opening;
}

/** A gap in the trees towards the lake's middle: where it starts, half its width there and how much that grows per metre. */
export interface Opening
{
    x: number;
    z: number;
    width: number;
    spread: number;
}

/** A closed outline that wobbles around a circle. */
export interface Outline extends Circle
{
    /** Signed horizontal distance: positive outside, negative inside. */
    distance: (x: number, z: number) => number;
}

/** A lake in the terrain. Its circle is the nominal outline. */
export interface Lake extends Circle
{
    name: string;
    /** Places the stones and plants. The world's own seed for the lake at the walk. */
    seed: number;
    /** Height of the water surface. */
    level: number;
    opening?: Opening;
    /** The outer shoreline, as if there were no islands. */
    bank: Outline;
    islands: readonly Outline[];
    /** Signed horizontal distance to the nearest shoreline: positive on land, negative in the water. Without the outline's bays beyond 100 m. */
    shore: (x: number, z: number) => number;
    /** Points towards open water from the nearest shoreline: the lake's middle, or away from an island's. Not a unit vector. */
    offshore: (x: number, z: number) => [number, number];
    /** Radial width of the littoral shelf, in metres. */
    shelfWidth: (x: number, z: number) => number;
    /** Depth of the bed at `distance` metres from the shore. */
    bedDepth: (x: number, z: number, distance: number) => number;
}

/** The lakes besides the one at the end of the walk. */
export const furtherLakes: readonly LakeSpec[] = [
    // Straight ahead at the foot of the hill road, beyond its junction with the marsh road.
    { name: "Kuikkajärvi", x: -455, z: 478, radius: 60, seed: 947, below: 2.4, opening: { x: -460, z: 360, width: 6, spread: 0.3 } },
];

/** The farthest the bank wanders from its circle, and how far the basin reaches beyond the bank. */
const wander = 14;
const basin = 60;
// Beyond this distance nothing asks for more than the nominal circle, which spares distant tiles the noise.
const roughly = 100;
/** Outline seed of the lake at the end of the walk. */
export const homeSeed = 202;
/** The size the outline's bays and the counts along the bank were chosen for. */
export const drawnRadius = 48;

/** The outer bank and those of the islands, with the sign of the way to the water along a radius. */
export function shorelines({ bank, islands }: Lake)
{
    return [{ outline: bank, water: -1 }, ...islands.map(outline => ({ outline, water: 1 }))];
}

/** The outline's radius along a unit direction from its middle. */
export function radiusAlong({ x, z, radius, distance }: Outline, dx: number, dz: number): number
{
    return radius - distance(x + dx * radius, z + dz * radius);
}

/** How far from a lake's middle its basin shapes the ground. */
export function basinReach({ radius }: Circle): number
{
    return radius + wander + basin;
}

/** Builds a lake for the world's seed. `relief` varies its deepest parts. */
export function createLake(spec: LakeSpec & { level: number }, seed: number, bed: BedProfile, relief: Noise2): Lake
{
    const { name, x: midX, z: midZ, radius, level } = spec;
    const outline = createNoise2(seed + spec.seed);
    // A pond gets shallower bays and a large lake more of them.
    const depth = Math.min(1, radius / drawnRadius);
    const count = Math.max(1, radius / drawnRadius);
    const profile = spec.bed ?? bed;

    const toBank = (x: number, z: number): number =>
    {
        const angle = Math.atan2(z - midZ, x - midX);
        // Noise around a circle in the angle's sine and cosine, so the outline closes on itself.
        const wobble = fbm(outline, 3 + Math.cos(angle) * 1.6 * count, 3 + Math.sin(angle) * 1.6 * count, 3) * 9;
        const inlets = fbm(outline, Math.cos(angle) * 7 * count, Math.sin(angle) * 7 * count, 3) * 5;
        const free = spec.ford ? smoothstep(0.82, 0.68, Math.sin(angle)) : 1;
        return Math.hypot(x - midX, z - midZ) - radius - (wobble + inlets) * depth * free;
    };

    const islands = (spec.islands ?? []).map((island, i): Outline => ({
        x: island.x, z: island.z, radius: island.radius,
        distance: (x, z) =>
        {
            const angle = Math.atan2(z - island.z, x - island.x);
            const out = Math.hypot(x - island.x, z - island.z);
            const wobble = fbm(outline, 40 + 12 * i + Math.cos(angle) * 1.6, 40 + Math.sin(angle) * 1.6, 3) * 0.4;
            // Every bearing meets in the middle, so the wobble ends before it. The waterline lies farther out.
            return out - island.radius * (1 + wobble * smoothstep(0, 0.5 * island.radius, out));
        },
    }));
    const shore = (x: number, z: number): number =>
    {
        const nominal = Math.hypot(x - midX, z - midZ) - radius;
        if (nominal > roughly) {return nominal;}
        return islands.reduce((distance, island) => Math.max(distance, -island.distance(x, z)), toBank(x, z));
    };

    const offshore = (x: number, z: number): [number, number] =>
    {
        const bank = islands.length ? toBank(x, z) : 0;
        const island = islands.find(({ distance }) => -distance(x, z) > bank);
        return island ? [x - island.x, z - island.z] : [midX - x, midZ - z];
    };

    // Sample along a circle so each radial profile has one shelf width, even deep in the basin.
    const shelfWidth = (x: number, z: number): number =>
    {
        const angle = Math.atan2(z - midZ, x - midX);
        return 4 + 6 * smoothstep(-0.55, 0.55, outline(17 + 4 * Math.cos(angle), 4 * Math.sin(angle)));
    };

    const bedDepth = (x: number, z: number, distance: number): number =>
    {
        // Keep the original waterline and first submerged steps. Ease out onto the shelf.
        if (profile === "001" || distance <= 0.75) {return Math.min(3, distance * 0.4);}
        const width = shelfWidth(x, z);
        const t = Math.min(1, (distance - 0.75) / (width - 0.75));
        const shallow = 0.3 + 0.8 * t * (2 - t);
        const deep = 8 + 2 * relief(x / 23, z / 23);
        return shallow + (deep - shallow) * smoothstep(width, width + 11, distance);
    };

    return {
        name, x: midX, z: midZ, radius, level, opening: spec.opening, seed: seed + Math.imul(spec.seed - homeSeed, 7919),
        bank: { x: midX, z: midZ, radius, distance: toBank }, islands, shore, offshore, shelfWidth, bedDepth,
    };
}

/** A water level below all the ground around a lake, out to the corners of its square of water. */
export function levelBelow({ x, z, radius, below = 0.6 }: LakeSpec, land: (x: number, z: number) => number): number
{
    const half = radius + 24;
    const steps = Math.ceil(half / 8);
    let lowest = Infinity;
    for (let i = -steps; i <= steps; i++)
    {
        for (let j = -steps; j <= steps; j++)
        {
            const dx = i * half / steps;
            const dz = j * half / steps;
            if (Math.hypot(dx, dz) < radius - wander) {continue;}
            lowest = Math.min(lowest, land(x + dx, z + dz));
        }
    }
    return lowest - below;
}

/** How far a point lies inside a lake's opening, from zero in the stand beside it to one. */
export function openness({ x: midX, z: midZ, opening }: Lake, x: number, z: number): number
{
    if (!opening) {return 0;}
    const ex = midX - opening.x;
    const ez = midZ - opening.z;
    const length = Math.hypot(ex, ez);
    const along = ((x - opening.x) * ex + (z - opening.z) * ez) / length;
    // The far bank lies behind the middle.
    if (along > length) {return 0;}
    const across = Math.abs((x - opening.x) * ez - (z - opening.z) * ex) / length;
    const half = opening.width + Math.max(0, along) * opening.spread;
    return smoothstep(half + 15, half, across);
}

/**
 * The ground `shore` metres from a lake at `level`: a low bank that eases into the `land` around it,
 * later where the view is `open`, so that no rise hides the water. A road keeps its `profile` of ruts
 * and crown on top.
 */
export function basinHeight(level: number, shore: number, land: number, profile: number, open = 0): number
{
    if (shore >= basin) {return land;}
    const bank = 1.2 * (1 - Math.exp(-shore / 6));
    return level + bank + (land - profile - level - bank) * smoothstep(15 * open, basin, shore) + profile;
}

/** The lake whose nominal bank is nearest. */
export function nearestLake<T extends Circle>(first: T, lakes: readonly T[], x: number, z: number): T
{
    let nearest = first;
    let least = Infinity;
    for (const lake of lakes)
    {
        const distance = Math.sqrt((x - lake.x) ** 2 + (z - lake.z) ** 2) - lake.radius;
        if (distance < least)
        {
            least = distance;
            nearest = lake;
        }
    }
    return nearest;
}

/**
 * The height the mist settles at, seen from (x, z): a lake's own level near it, and between lakes a
 * mean weighted by closeness, so it glides from one level to the next.
 */
export function mistLevel(lakes: readonly Lake[], x: number, z: number): number
{
    const own = 60;
    let sum = 0;
    let total = 0;
    for (const lake of lakes)
    {
        const distance = Math.hypot(x - lake.x, z - lake.z) - lake.radius - own;
        if (distance <= 0) {return lake.level;}
        const weight = 1 / distance ** 2;
        sum += lake.level * weight;
        total += weight;
    }
    return sum / total;
}
