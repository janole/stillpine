import type { RoadLink } from "./roads.ts";

// Where a map looks and how the world lands on its canvas. North is −z, so with no turn the
// picture's right is +x and its bottom +z. Pure, for the Node tests.

/** A window onto the map, in metres and canvas pixels. */
export interface MapView
{
    /** The world position drawn at the anchor. */
    x: number;
    z: number;
    /** Pixels per metre. */
    scale: number;
    /** Rotation of the world on the canvas. A vehicle's yaw puts its heading up. */
    turn: number;
    /** The anchor on the canvas. */
    left: number;
    top: number;
}

/** Canvas position of a world position. */
export function toCanvas(view: MapView, x: number, z: number): [number, number]
{
    const c = Math.cos(view.turn) * view.scale;
    const s = Math.sin(view.turn) * view.scale;
    const dx = x - view.x;
    const dz = z - view.z;
    return [view.left + dx * c - dz * s, view.top + dx * s + dz * c];
}

/** World position under a canvas position. */
export function toWorld(view: MapView, left: number, top: number): [number, number]
{
    const c = Math.cos(view.turn) / view.scale;
    const s = Math.sin(view.turn) / view.scale;
    const dx = left - view.left;
    const dy = top - view.top;
    return [view.x + dx * c + dy * s, view.z - dx * s + dy * c];
}

/** The largest round distance whose bar fits in `room` pixels. */
export function scaleBar(scale: number, room: number): number
{
    const metres = room / scale;
    const power = 10 ** Math.floor(Math.log10(metres));
    return ([5, 2, 1].find(step => step * power <= metres) ?? 1) * power;
}

/** Evenly spaced label positions along a link, with the road's direction there. */
export function labelSpots(path: RoadLink["path"], spacing: number): { x: number; z: number; angle: number }[]
{
    const lengths = path.slice(1).map(([x, z], i) => Math.hypot(x - (path[i]?.[0] ?? x), z - (path[i]?.[1] ?? z)));
    const total = lengths.reduce((sum, length) => sum + length, 0);
    const count = Math.max(1, Math.round(total / spacing));
    const spots = [];
    let i = 0;
    let passed = 0;
    for (let n = 0; n < count; n++)
    {
        const target = (n + 0.5) * total / count;
        while (i < lengths.length - 1 && passed + (lengths[i] ?? 0) < target)
        {
            passed += lengths[i] ?? 0;
            i++;
        }
        const from = path[i];
        const to = path[i + 1];
        if (!from || !to) {continue;}
        const t = (target - passed) / (lengths[i] ?? 1);
        const dx = to[0] - from[0];
        const dz = to[1] - from[1];
        spots.push({ x: from[0] + dx * t, z: from[1] + dz * t, angle: Math.atan2(dz, dx) });
    }
    return spots;
}
