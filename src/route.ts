import { stretchPoint } from "./dense-stretch.ts";
import type { StationKey } from "./highland-road.ts";
import type { Lake } from "./lakes.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";
import { wrapAngle } from "./walker.ts";
import type { World } from "./world.ts";

// The reproducible camera: the start pose, six named views and a scripted walk. All follow from
// the terrain layout, so the same seed and time give the same frame on every build and backend.
//
// The scripted walk goes down the road from the start to the lake view at a steady walking pace,
// pauses, then pans slowly right across the lake and back up the road it came along. Walked
// `back`, it leaves the lake view facing up the road and returns to the start at the same pace,
// then holds there for the rest of the same duration.

/** The named inspection views. */
export const viewNames = ["bend", "verge", "grove", "lake", "shore", "spruces"] as const;

/** One of the named inspection views. */
export type ViewName = typeof viewNames[number];

/** Which way the scripted walk goes: from the start to the lake, or back. */
export type RouteDirection = "down" | "back";

const walkSeconds = 40;
const easeSeconds = 2.5;
const pauseSeconds = 2;
const panSeconds = 12;
const holdSeconds = 2;
/** Length of the scripted walk in seconds. */
export const routeDuration = walkSeconds + pauseSeconds + panSeconds + holdSeconds;
// Walk a little right of the centreline, where a walker keeps to on a quiet road.
const routeSide = 0.6;
const lookAhead = 7;
const routePitch = -0.06;
// The shore view stands this far up the bank from the waterline, looking down about 25°.
const shoreStand = 1;
const shorePitch = -0.44;

// Beside the 4×4 on the road, at the door one gets out of and within reach of it.
const stationSide = 2;

/** The named views a world has: all of them in the forest, those of the first lake in the highlands. */
export function viewsIn(world: World["name"]): readonly ViewName[]
{
    return world === "forest" ? viewNames : ["lake", "shore"];
}

/** Whether a string names one of the views. */
export function isViewName(name: string): name is ViewName
{
    return (viewNames as readonly string[]).includes(name);
}

/** Where the vehicle waits for a drive: on the middle of the road at a station, the first one unless `key` names another. None in the forest. */
export function stationPose(terrain: Terrain, key?: StationKey): Pose | undefined
{
    const station = terrain.stations.find(known => known.key === key) ?? terrain.stations[0];
    if (!station) {return undefined;}
    const { x, z, yaw } = terrain.roadPoint(station.along);
    return { x, z, yaw, pitch: 0 };
}

/** The pose a walk starts from and a reset returns to, looking along the road: at its start in the forest, or beside the vehicle at a station. */
export function startPose(terrain: Terrain, key?: StationKey): Pose
{
    const station = stationPose(terrain, key);
    if (station)
    {
        const { x, z, yaw } = station;
        return { x: x + Math.cos(yaw) * stationSide, z: z - Math.sin(yaw) * stationSide, yaw, pitch: routePitch };
    }
    const start = terrain.roadPoint(terrain.walk.start);
    return { x: start.x, z: start.z, yaw: start.yaw, pitch: routePitch };
}

/** The six named views: into the bend, down at the verge, among the trees, out at the lake, down into the water, and up the north road where `?fx=stretch:dense` closes it in. In the highlands those of the forest are the start pose. */
export function namedViews(terrain: Terrain, key?: StationKey): Record<ViewName, Pose>
{
    const lake = beside(terrain, terrain.walk.end, 0.6);
    const shore = bank(terrain.roadPoint(terrain.walk.end), terrain.home);
    const byLake = {
        lake: { ...lake, yaw: towards(lake, terrain.home), pitch: -0.08 },
        shore: { ...shore, yaw: towards(shore, terrain.home), pitch: shorePitch },
    };
    if (terrain.stations.length > 0)
    {
        // Lake preparation and the planting ask for every view.
        const start = startPose(terrain, key);
        return { bend: start, verge: start, grove: start, ...byLake, spruces: start };
    }
    const bend = beside(terrain, 20, 0.4);
    const verge = beside(terrain, 12, 1.7);
    const grove = beside(terrain, 8, -10);
    return {
        bend: { ...bend, yaw: towards(bend, beside(terrain, 34, 0)), pitch: -0.05 },
        verge: { ...verge, yaw: wrapAngle(terrain.roadPoint(12).yaw - 1.25), pitch: -0.85 },
        grove: { ...grove, yaw: wrapAngle(terrain.roadPoint(8).yaw + 1.2), pitch: 0.02 },
        ...byLake,
        spruces: { ...stretchPoint(terrain, 6, 0.5), pitch: 0.02 },
    };
}

/** Where to stand and look at a lake: the `shore` view, or the bank nearest a road. */
export function lakeApproach(terrain: Terrain, lake: Lake): Pose
{
    if (lake === terrain.home) {return namedViews(terrain).shore;}
    let from = { x: lake.x + 2 * lake.radius, z: lake.z };
    let least = Infinity;
    for (const { path } of terrain.links)
    {
        for (const [x, z] of path)
        {
            const distance = Math.hypot(x - lake.x, z - lake.z);
            if (distance >= least) {continue;}
            least = distance;
            from = { x, z };
        }
    }
    const at = bank(from, lake);
    return { ...at, yaw: towards(at, lake), pitch: shorePitch };
}

/** The scripted walk's pose at a time in seconds, clamped to the route. */
export function routePose(terrain: Terrain, seconds: number, direction: RouteDirection = "down"): Pose
{
    const t = Math.min(Math.max(seconds, 0), routeDuration);
    const { start, end } = terrain.walk;
    if (direction === "back")
    {
        // Walk on the same side of the road as on the way down, so the two legs pass the same verge.
        const along = end - (end - start) * trapezoid(Math.min(t, walkSeconds));
        const here = beside(terrain, along, routeSide);
        return { ...here, yaw: towards(here, beside(terrain, along - lookAhead, routeSide)), pitch: routePitch };
    }
    const along = start + (end - start) * trapezoid(Math.min(t, walkSeconds));
    const here = beside(terrain, along, routeSide);
    const walkYaw = towards(here, beside(terrain, along + lookAhead, routeSide));
    if (t <= walkSeconds + pauseSeconds) {return { ...here, yaw: walkYaw, pitch: routePitch };}

    // The pan turns right, so it sweeps across the lake before facing back up the road.
    const back = towards(here, beside(terrain, end - 15, routeSide));
    const turn = wrapAngle(back - walkYaw);
    const sweep = turn > 0 ? turn - 2 * Math.PI : turn;
    const u = Math.min((t - walkSeconds - pauseSeconds) / panSeconds, 1);
    const eased = u * u * (3 - 2 * u);
    return { ...here, yaw: wrapAngle(walkYaw + sweep * eased), pitch: routePitch };
}

/** Fraction of the walk covered after `t` seconds: ease in, steady pace, ease out. */
function trapezoid(t: number): number
{
    const cruise = walkSeconds - easeSeconds;
    const speed = 1 / cruise;
    if (t < easeSeconds) {return speed * t * t / (2 * easeSeconds);}
    if (t > walkSeconds - easeSeconds)
    {
        const left = walkSeconds - t;
        return 1 - speed * left * left / (2 * easeSeconds);
    }
    return speed * (t - easeSeconds / 2);
}

/**
 * The point `shoreStand` metres from the outer waterline on the line from a road to the lake's
 * centre. From the end of the walk it lies down the open slope the lake view looks across, inside
 * its cleared sightline.
 */
function bank(from: { x: number; z: number }, lake: Lake): { x: number; z: number }
{
    const at = (u: number) => ({ x: from.x + (lake.x - from.x) * u, z: from.z + (lake.z - from.z) * u });
    // The road is on land and the centre under water, so bisect for the stand-off distance.
    let dry = 0;
    let wet = 1;
    for (let i = 0; i < 40; i++)
    {
        const mid = (dry + wet) / 2;
        const { x, z } = at(mid);
        if (lake.bank.distance(x, z) > shoreStand) {dry = mid;}
        else {wet = mid;}
    }
    return at(dry);
}

/** A point `side` metres right of the centreline at a distance along the road. */
function beside(terrain: Terrain, along: number, side: number): { x: number; z: number }
{
    const point = terrain.roadPoint(along);
    return { x: point.x + Math.cos(point.yaw) * side, z: point.z - Math.sin(point.yaw) * side };
}

/** The yaw that looks from one ground point to another. */
function towards(from: { x: number; z: number }, to: { x: number; z: number }): number
{
    return Math.atan2(-(to.x - from.x), -(to.z - from.z));
}
