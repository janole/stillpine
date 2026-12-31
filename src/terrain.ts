import type { Station } from "./highland-road.ts";
import type { Lake, LakeSpec } from "./lakes.ts";
import { basinHeight, basinReach, createLake, furtherLakes, homeSeed, levelBelow, lowGround, nearestLake } from "./lakes.ts";
import { createNoise2, fbm, smoothstep } from "./noise.ts";
import { landmarks as outerLandmarks, outerGround } from "./outer-ring.ts";
import type { Alignment, RoadLink } from "./roads.ts";
import { roadNetwork } from "./roads.ts";

// The shared, seeded terrain sampler: road centreline, ground height and normal, distance to the
// road and to the shoreline. Every layer that touches the ground asks this module, so the road,
// plants, trees, water and the walking camera agree on one surface. Pure, so Node tests can probe
// it at the bend, the road edge and the waterline.
//
// Metres throughout, y up. A heading (yaw) follows three.js's camera: 0 looks down -z, positive
// turns left, so the forward vector is (-sin yaw, -cos yaw) in x and z.
//
// The layout is fixed and the seed only varies relief, the lake outline and placement: the walk
// starts at the origin looking down -z, runs straight, bends right around a bank that hides the
// lake, passes a clearing on the outside of the bend, and opens towards the lake about 50 m in.

/** A point on the road centreline. */
export interface RoadPoint
{
    x: number;
    y: number;
    z: number;
    /** Heading along increasing distance. */
    yaw: number;
}

/** Where a ground point lies relative to the road. */
export interface RoadSample extends Alignment
{
    /** Signed distance from the broken gravel edge, positive outside. */
    edge: number;
    /** Metres across the road from the middle between the two wheel tracks. */
    lane: number;
    /** Wheel compaction and local pooling, each from zero to one. */
    track: number;
    damp: number;
    /** Plant density multiplier, zero in the wheel paths and one beyond the verge. */
    growth: number;
    /** Vertical displacement relative to the centreline grade, in metres. */
    offset: number;
}

/** A circle on the ground plane. */
export interface Circle
{
    x: number;
    z: number;
    radius: number;
}

/** A named piece of ground, for the maps. */
export interface Landmark
{
    name: string;
    kind: "hill" | "bog" | "clear-cut" | "ford" | "plain" | "camp";
    x: number;
    z: number;
    /** Whether the maps of bright lines name it too, which otherwise keep to lakes and roads. */
    prominent?: boolean;
}

/** The original ramp or the seeded littoral shelf. */
export type BedProfile = "001" | "shelf";

/** The terrain sampler shared by every layer. */
export interface Terrain
{
    /** Radial width of the nearest lake's littoral shelf, in metres. */
    shelfWidth: (x: number, z: number) => number;
    seed: number;
    /** Whether spruces and rocks close in one stretch of road. The ground is the same either way. */
    dense: boolean;
    /** Whether trees grow here, and with them deadwood, felling and a log of changes. */
    wooded: boolean;
    /** Half the drivable width of the road. */
    roadHalfWidth: number;
    /** Distance along the road where the walk starts and ends. */
    walk: { start: number; end: number };
    /** The road's length, measured from its first point. */
    road: { start: number; end: number };
    /** The places on the road where drives start, the default one first. None in the forest, where everything starts at the walk. */
    stations: readonly Station[];
    /** The share of sand from a beach, `shore` metres from the water. Left out where the lakes keep their old banks. */
    sand?: (x: number, z: number, shore: number) => number;
    /** Every lake, starting with `home`. */
    lakes: readonly Lake[];
    /** The lake at the end of the walk. */
    home: Lake;
    /** The nearest lake, which `shore`, `height` and the other samplers answer for. */
    lakeAt: (x: number, z: number) => Lake;
    /** Named places besides the lakes, for the maps. The first ones get their room first. */
    landmarks: readonly Landmark[];
    /** The clearing on the outside of the bend, kept free of trees. */
    clearing: Circle;
    /** The high resolution walk and lake, kept resident inside the streamed world. */
    core: Circle;
    /** How far from its bank a lake is drawn, in metres, where the view is open. Without it, as far as the haze lets it show. */
    lakeSight?: number;
    /** Tree-free test sites and the bog's saturation from zero to one. */
    clearCut: (x: number, z: number) => boolean;
    bog: (x: number, z: number) => number;
    /** The playable square, with scenery continuing beyond it. */
    bounds: Circle;
    /** The centreline at a distance along the road, clamped to its ends. */
    roadPoint: (along: number) => RoadPoint;
    /** Every gravel link, in the order the network lists them. */
    links: readonly RoadLink[];
    /** Nearest centreline point to a ground position. */
    roadAt: (x: number, z: number) => RoadSample;
    /** Signed horizontal distance to the shoreline: positive on land, negative in the water. */
    shore: (x: number, z: number) => number;
    /** All ground attributes in a single nearest-road search. */
    surface: (x: number, z: number) => { road: RoadSample; height: number; shore: number };
    /** Ground height; under water this is the lake bed. */
    height: (x: number, z: number) => number;
    /** Unit ground normal as [x, y, z]. */
    normal: (x: number, z: number) => [number, number, number];
}

/** Classify a wheel contact once for both the tyre model and the instruments. */
export function wheelSurface(terrain: Terrain, x: number, z: number)
{
    const { road, shore } = terrain.surface(x, z);
    if (shore < 0) {return { material: "water", name: "water", damp: 1 } as const;}
    if (road.edge <= 0) {return { material: road.condition, name: road.condition + " gravel", damp: road.damp };}
    const material = terrain.bog(x, z) > 0.5 ? "mud" : "moss";
    return { material, name: material, damp: 0 } as const;
}

/** How the centreline turns: a run of `length` metres at constant curvature (yaw per metre). */
interface Segment
{
    length: number;
    curvature: number;
}

// Straight, the 30 m right-hand bend around the bank, a short straight past the lake view, then a
// gentle left away from the shore so the road never meets the water.
const segments: Segment[] = [
    { length: 18, curvature: 0 },
    { length: 30, curvature: -1 / 24 },
    { length: 7, curvature: 0 },
    { length: 25, curvature: 1 / 22 },
    { length: 30, curvature: 0 },
];
const roadBehind = 25;
const step = 0.5;
const roadHalfWidth = 2.2;

/** The named ground inside the inner square. */
const innerLandmarks: readonly Landmark[] = [
    { name: "Kurkisuo", kind: "bog", x: 295, z: 330 },
    { name: "Länsiaukea", kind: "clear-cut", x: -455, z: -150 },
    { name: "Palokangas", kind: "clear-cut", x: 560, z: -470 },
    { name: "Kotkanmäki", kind: "hill", x: -340, z: -20 },
];

// How far from its middle the ridge and the ford shape the ground around the lake at the walk.
const homeReach = 210;

/** Builds the sampler for a seed, with `further` lakes besides the one at the end of the walk, and a `dense` stretch of road or not. */
export function createTerrain(seed: number, bed: BedProfile = "001", further: readonly LakeSpec[] = furtherLakes, dense = false): Terrain
{
    const relief = createNoise2(seed);
    const detail = createNoise2(seed + 101);
    const wear = createNoise2(seed + 303);

    const points = traceCentreline();
    const first = points[0];
    if (!first) {throw new Error("The road needs points.");}
    const roadStart = -roadBehind;
    const roadEnd = roadStart + (points.length - 1) * step;

    const roadPoint = (along: number): RoadPoint =>
    {
        const t = (Math.min(Math.max(along, roadStart), roadEnd) - roadStart) / step;
        const i = Math.min(Math.floor(t), points.length - 2);
        const a = points[i] ?? first;
        const b = points[i + 1] ?? a;
        const f = t - i;
        return { x: a.x + (b.x - a.x) * f, y: roadHeight(roadStart + t * step), z: a.z + (b.z - a.z) * f, yaw: a.yaw + (b.yaw - a.yaw) * f };
    };

    const roadAt = (x: number, z: number): RoadSample =>
    {
        const alignment = nearest(x, z);
        const { distance, side, along, halfWidth, condition } = alignment;
        const margin = distance - halfWidth;
        if (margin >= 2)
        {
            return { ...alignment, edge: margin, lane: side, track: 0, damp: 0, growth: 1, offset: 0 };
        }

        const edge = margin - (1 - smoothstep(1, 2, margin)) *
            (0.53 * wear(side, along / 4) + 0.26 * wear(x * 1.8, z * 1.8) + 0.1 * wear(x * 5, z * 5));
        // Both wheels wander together. Softer pockets deepen the ruts and hold more moisture.
        const axle = 0.14 * wear(7.5, along / 6);
        const wheel = Math.abs(side - axle) - 0.82;
        const width = 0.38 + 0.1 * wear(side, along / 2);
        const track = (1 - smoothstep(0.055, width, Math.abs(wheel))) * (1 - smoothstep(1.5, 2, distance));
        const pocket = smoothstep(-0.15, 0.55, wear(x * 1.3, z * 0.8) + 0.35 * wear(x * 4, z * 4));
        const damp = condition === "wet" ? 0.62 + 0.38 * pocket : track * pocket;
        const crown = 0.052 * smoothstep(0, halfWidth, distance);
        const shoulder = smoothstep(0.9, 2.4, distance) * (0.036 * wear(x * 2, z * 2) - 0.028 * pocket);
        const rut = condition === "rutted" ? 0.15 : 0.033;
        const ripple = condition === "washboard" ? 0.045 * Math.sin(along * Math.PI * 1.25) : 0;
        const offset = (shoulder - crown - rut * track - 0.024 * damp + ripple) * (1 - smoothstep(0.15, 1.35, edge));
        const growth = (1 - track) * (0.045 + 0.955 * smoothstep(-0.75, 0.45, edge));
        return { ...alignment, edge, lane: side - axle, track, damp, growth, offset };
    };

    // The lake sits ahead and to the right of the end of the walk, below the road.
    const lakeView = roadPoint(50);
    const forwardX = -Math.sin(lakeView.yaw);
    const forwardZ = -Math.cos(lakeView.yaw);
    const home = createLake({
        name: "Hopealampi",
        x: lakeView.x + forwardX * 76 - forwardZ * 36,
        z: lakeView.z + forwardZ * 76 + forwardX * 36,
        radius: 48,
        level: roadHeight(50) - 4.5,
        seed: homeSeed,
        ford: true,
        dressing: { beaches: 1 },
    }, seed, bed, relief);

    const fordZ = home.z + 47.25;
    const { links, nearest } = roadNetwork(points, roadStart, fordZ);
    const beyond = outerGround(relief, detail);
    const bog = (x: number, z: number) => beyond.bog(x, z) ||
        smoothstep(1, 0.45, Math.hypot((x - 295) / 58, (z - 360) / 42) + detail(x / 11, z / 11) * 0.1);
    const clearCut = (x: number, z: number) => bog(x, z) > 0.08 ||
        Math.hypot(x + 420, z + 108) < 87 || Math.hypot(x - 560, z + 420) < 100 || beyond.clearCut(x, z);

    const bend = roadPoint(26);
    const clearing: Circle = { x: bend.x - Math.cos(bend.yaw) * 14, z: bend.z + Math.sin(bend.yaw) * 14, radius: 8 };

    const landHeight = (x: number, z: number, road: RoadSample): number =>
    {
        // A broad grade under all the links avoids steps on a junction's bisector.
        // Leave the original crowned bed and bank at the walk.
        const outer = smoothstep(40, 100, Math.max(Math.abs(x - 15), Math.abs(z + 26) * 0.6));
        const hill = 38 * smoothstep(-149, -67, z) * smoothstep(112, 52, Math.abs(x + 420)) * smoothstep(170, 35, z);
        const grade = beyond.grade(6 + 8 * relief(x / 210, z / 210) + hill, x, z);
        const country = grade + road.offset + smoothstep(3, 9, road.distance) *
            (1.7 * relief(x / 34, z / 34) + 0.28 * detail(x / 7, z / 7) - 0.65 * bog(x, z));
        if (outer === 1) {return country;}
        // Away from the cut use a continuous north-south grade. Projecting each
        // hillside onto whichever road is nearest would introduce cliffs between links.
        const regional = roadHeight(Math.max(roadStart, Math.min(roadEnd, -z)));
        const cut = smoothstep(22, 16, road.distance) * smoothstep(28, 12, z) * smoothstep(55, 42, x);
        const base = regional + (roadHeight(Math.min(roadEnd, road.along)) - regional) * cut;
        // Relief grows away from the road, so the road sits on a crowned bed with soft shoulders.
        const away = smoothstep(roadHalfWidth + 0.2, roadHalfWidth + 5, road.distance);
        const reach = smoothstep(3, 28, road.distance);
        const toClearing = Math.hypot(x - clearing.x, z - clearing.z);
        const open = 1 - 0.85 * (1 - smoothstep(clearing.radius * 0.6, clearing.radius * 1.5, toClearing));
        const rolling = fbm(relief, x / 42, z / 42, 4) * 3.2 * reach * open;
        const bumps = detail(x / 7, z / 7) * 0.35 * open;
        // The bank on the inside of the bend that hides the lake from the start.
        const bank = 4.2 * smoothstep(roadHalfWidth + 2, 12, road.side) * smoothstep(23, 16, road.side)
            * smoothstep(-15, -3, road.along) * smoothstep(30, 18, road.along) * smoothstep(17, 7, z) * smoothstep(35, 29, x);
        // The outside of the bend climbs slowly, as if the road were cut into a slope.
        const uphill = 1.6 * smoothstep(4, 30, -road.side) * cut;
        const local = base + road.offset + away * (rolling + bumps + bank + uphill);
        return local + (country - local) * outer;
    };

    const lakes = [home, ...further.map(spec =>
        createLake({ ...spec, level: spec.level ?? levelBelow(spec, (x, z) => landHeight(x, z, roadAt(x, z))) }, seed, bed, relief))];
    checkSpacing(lakes, home);
    const lakeAt = (x: number, z: number) => nearestLake(home, lakes, x, z);

    // The ridge, the ford and the slope below the walk belong to this lake alone.
    const homeHeight = (x: number, z: number, landAt: number, toShore: number, road: RoadSample): number =>
    {
        const { level } = home;
        const above = Math.max(landAt - level, 0.6);
        // Let the near slope fall away beyond the shoulder. Across the water the same
        // ground carries the stand up a ridge, closing the gaps below the crowns.
        const near = smoothstep(4, 12, road.distance) * smoothstep(home.x, home.x - 30, x);
        const t = 1 - Math.min(toShore / (20 + 16 * near), 1);
        const ridge = smoothstep(home.x, home.x + 42, x) * smoothstep(0, 38, toShore);
        const ridgeEnd = smoothstep(homeReach, 105, Math.hypot(x - home.x, z - home.z));
        const land = above * (1 - t * t) + ridge * ridgeEnd * smoothstep(55, -10, z) * (15 + 8 * relief(x / 39, z / 53));
        // A gravel causeway grazes the southern shelf. Grade its approaches into
        // the bank on both sides, meeting the same zero depth as the lake.
        const ford = smoothstep(80, 32, Math.abs(x - home.x)) * smoothstep(65, 10, Math.abs(z - fordZ)) * smoothstep(-28, 0, z);
        return level + land + (0.14 * toShore - land) * ford;
    };

    const groundHeight = (x: number, z: number, road: RoadSample, lake: Lake, toShore: number): number =>
    {
        if (toShore < 0) {return lake.level - lake.bedDepth(x, z, -toShore);}
        const land = landHeight(x, z, road);
        if (lake === home) {return homeHeight(x, z, land, toShore, road);}
        let distance = toShore;
        let low = lowGround(lake, x, z);
        // Close above a lake a road is cut into the slope, so that it doesn't lean towards the water or dip at an opening.
        if (road.distance < 15 && toShore < lake.basin)
        {
            const beside = lake.shore(road.x, road.z);
            const cut = smoothstep(57, 50, beside);
            distance += (beside - toShore) * smoothstep(7, 3, road.distance) * cut;
            low *= 1 - smoothstep(15, 3, road.distance) * cut;
        }
        return basinHeight(lake, distance, land, road.offset, low);
    };

    const surface = (x: number, z: number) =>
    {
        const road = roadAt(x, z);
        const lake = lakeAt(x, z);
        const shore = lake.shore(x, z);
        return { road, shore, height: groundHeight(x, z, road, lake, shore) };
    };
    const height = (x: number, z: number): number => surface(x, z).height;

    return {
        seed,
        dense,
        wooded: true,
        shelfWidth: (x, z) => lakeAt(x, z).shelfWidth(x, z),
        roadHalfWidth,
        walk: { start: 0, end: 50 },
        road: { start: roadStart, end: roadEnd },
        stations: [],
        lakes,
        home,
        lakeAt,
        clearing,
        landmarks: [{ name: "Ford", kind: "ford", x: home.x, z: home.z + 60 }, ...innerLandmarks, ...outerLandmarks],
        core: { x: 40, z: -40, radius: 170 },
        bounds: { x: 0, z: 0, radius: 2048 },
        clearCut,
        bog,
        roadPoint,
        links,
        roadAt,
        shore: (x, z) => lakeAt(x, z).shore(x, z),
        surface,
        height,
        normal: groundNormal(height),
    };
}

/** The ground would step where the nearest lake changes if two of them shaped it there. */
function checkSpacing(lakes: readonly Lake[], home: Lake): void
{
    const reach = (lake: Lake) => lake === home ? homeReach : basinReach(lake);
    for (const [i, a] of lakes.entries())
    {
        for (const b of lakes.slice(i + 1))
        {
            // Halfway between the two banks lies the change.
            const half = (Math.hypot(a.x - b.x, a.z - b.z) - a.radius - b.radius) / 2;
            if (half < Math.max(reach(a) - a.radius, reach(b) - b.radius)) {throw new Error(`${a.name} and ${b.name} are too close together.`);}
        }
    }
}

/** A gentle grade down towards the lake with one shallow rise and dip. */
function roadHeight(along: number): number
{
    return -0.035 * along + 0.45 * Math.sin(along * 0.11);
}

/** Integrates the segments into points every `step` metres, starting `roadBehind` behind the origin. */
function traceCentreline(): { x: number; z: number; yaw: number }[]
{
    const points = [];
    for (let along = -roadBehind; along < 0; along += step) {points.push({ x: 0, z: -along, yaw: 0 });}
    let x = 0;
    let z = 0;
    let yaw = 0;
    points.push({ x, z, yaw });
    for (const segment of segments)
    {
        for (let travelled = 0; travelled < segment.length - 1e-9; travelled += step)
        {
            // Midpoint heading over each step, exact enough for arcs at half-metre spacing.
            const mid = yaw + segment.curvature * step / 2;
            x += -Math.sin(mid) * step;
            z += -Math.cos(mid) * step;
            yaw += segment.curvature * step;
            points.push({ x, z, yaw });
        }
    }
    return points;
}

/** Unit normals from the same ground heights on either side of a tile edge. */
export function groundNormal(height: Terrain["height"]): Terrain["normal"]
{
    return (x: number, z: number): [number, number, number] =>
    {
        const e = 0.06;
        const dx = (height(x + e, z) - height(x - e, z)) / (2 * e);
        const dz = (height(x, z + e) - height(x, z - e)) / (2 * e);
        const length = Math.hypot(dx, 1, dz);
        return [-dx / length, 1 / length, -dz / length];
    };
}
