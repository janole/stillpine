import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";
import { wrapAngle } from "./walker.ts";

// The reproducible camera: the start pose, four named views and a scripted walk. All follow from
// the terrain layout, so the same seed and time give the same frame on every build and backend.
//
// The scripted walk goes down the road from the start to the lake view at a steady walking pace,
// pauses, then pans slowly right across the lake and back up the road it came along. Walked
// `back`, it leaves the lake view facing up the road and returns to the start at the same pace,
// then holds there for the rest of the same duration.

/** The named inspection views. */
export const viewNames = ["bend", "verge", "grove", "lake"] as const;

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

/** Whether a string names one of the views. */
export function isViewName(name: string): name is ViewName
{
    return (viewNames as readonly string[]).includes(name);
}

/** The pose a walk starts from and a reset returns to: at the road's start, looking along it. */
export function startPose(terrain: Terrain): Pose
{
    const start = terrain.roadPoint(terrain.walk.start);
    return { x: start.x, z: start.z, yaw: start.yaw, pitch: routePitch };
}

/** The four named views: into the bend, down at the verge, among the trees and out at the lake. */
export function namedViews(terrain: Terrain): Record<ViewName, Pose>
{
    const bend = beside(terrain, 20, 0.4);
    const verge = beside(terrain, 12, 1.7);
    const grove = beside(terrain, 8, -10);
    const lake = beside(terrain, terrain.walk.end, 0.6);
    return {
        bend: { ...bend, yaw: towards(bend, beside(terrain, 34, 0)), pitch: -0.05 },
        verge: { ...verge, yaw: wrapAngle(terrain.roadPoint(12).yaw - 1.25), pitch: -0.85 },
        grove: { ...grove, yaw: wrapAngle(terrain.roadPoint(8).yaw + 1.2), pitch: 0.02 },
        lake: { ...lake, yaw: towards(lake, terrain.lake), pitch: -0.08 },
    };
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
