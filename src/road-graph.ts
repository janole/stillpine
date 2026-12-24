import type { RoadLink } from "./roads.ts";

// The road links as a graph to drive on: where they meet, and the ways between those places.
// Links share their corner points, and a side road may also start in the middle of another link's
// straight piece, which is split there. Pure.

export type Point = readonly [x: number, z: number];

/** A place where ways meet, or a dead end. */
export interface Node
{
    at: Point;
    /** The ways that leave from here. */
    ways: Way[];
}

/** A stretch of road without side roads, in one direction of travel. */
export interface Way
{
    from: Node;
    to: Node;
    path: readonly Point[];
    width: number;
    link: string;
    /** The same stretch the other way. */
    back: Way;
}

/** The nearest place on a way: how far it is, and the direction of travel there. */
export interface Spot
{
    way: Way;
    distance: number;
    dx: number;
    dz: number;
}

/** Points closer than this are the same place, in metres. */
const same = 0.05;

const apart = ([ax, az]: Point, [bx, bz]: Point): number => Math.hypot(bx - ax, bz - az);

// Every corner is held against every other, so rule out most without the root.
const meets = (a: Point, b: Point): boolean => Math.abs(b[0] - a[0]) < same && Math.abs(b[1] - a[1]) < same && apart(a, b) < same;

/** Whether a point lies in the box around a piece. */
const beside = (point: Point, a: Point, b: Point): boolean =>
    point[0] > Math.min(a[0], b[0]) - same && point[0] < Math.max(a[0], b[0]) + same &&
    point[1] > Math.min(a[1], b[1]) - same && point[1] < Math.max(a[1], b[1]) + same;

/** How far along a to b the point lies, 0 to 1, and its distance from there. */
function project([px, pz]: Point, [ax, az]: Point, [bx, bz]: Point): { t: number; distance: number }
{
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
    return { t, distance: Math.hypot(px - ax - dx * t, pz - az - dz * t) };
}

/** Adds the corners of other links that lie on this path between its own. */
function split(path: readonly Point[], others: readonly Point[]): Point[]
{
    return path.flatMap((corner, i) =>
    {
        const last = path[i - 1];
        if (!last) {return [corner];}
        const between = others.filter(other => beside(other, last, corner) && apart(other, last) > same && apart(other, corner) > same)
            .map(other => ({ other, ...project(other, last, corner) }))
            .filter(({ distance }) => distance < same)
            .sort((a, b) => a.t - b.t)
            // Two roads may start from the same place.
            .filter(({ other }, n, sorted) => !sorted.slice(0, n).some(known => meets(known.other, other)));
        return [...between.map(({ other }) => other), corner];
    });
}

/** Every way between two places where the links meet or end, in both directions. */
export function roadGraph(links: readonly RoadLink[]): Way[]
{
    const nodes: Node[] = [];
    const known = (at: Point): Node | undefined => nodes.find(node => meets(node.at, at));
    const mark = (at: Point): void => { if (!known(at)) {nodes.push({ at, ways: [] });} };
    const paths = links.map(link => split(link.path, links.flatMap(other => other === link ? [] : other.path)));
    // Ways stop where a link ends or two links share a corner.
    paths.forEach((path, i) =>
    {
        path.forEach((corner, n) =>
        {
            if (n === 0 || n === path.length - 1 || paths.some((other, j) => j !== i && other.some(point => meets(point, corner)))) {mark(corner);}
        });
    });
    const ways: Way[] = [];
    links.forEach(({ name, width }, i) =>
    {
        let run: Point[] = [];
        let from: Node | undefined;
        for (const corner of paths[i] ?? [])
        {
            run.push(corner);
            const to = known(corner);
            if (!to) {continue;}
            if (from)
            {
                const there: Way = { from, to, path: run, width, link: name, get back() {return back;} };
                const back: Way = { from: to, to: from, path: [...run].reverse(), width, link: name, back: there };
                from.ways.push(there);
                to.ways.push(back);
                ways.push(there, back);
            }
            from = to;
            run = [corner];
        }
    });
    return ways;
}

/** The nearest place on a way. Runs for every way each frame, so it allocates nothing per piece. */
export function spotOn(way: Way, [x, z]: Point): Spot
{
    let nearest = Infinity;
    let dx = 0;
    let dz = 0;
    let last: Point | undefined;
    for (const corner of way.path)
    {
        if (last)
        {
            const px = x - last[0];
            const pz = z - last[1];
            const ex = corner[0] - last[0];
            const ez = corner[1] - last[1];
            const t = Math.max(0, Math.min(1, (px * ex + pz * ez) / (ex * ex + ez * ez)));
            const off = (px - ex * t) ** 2 + (pz - ez * t) ** 2;
            if (off < nearest)
            {
                nearest = off;
                dx = ex;
                dz = ez;
            }
        }
        last = corner;
    }
    const length = Math.hypot(dx, dz) || 1;
    return { way, distance: Math.sqrt(nearest), dx: dx / length, dz: dz / length };
}

/** The point `distance` metres along a path, or its end. */
export function along(path: readonly Point[], distance: number): Point
{
    let left = distance;
    for (const [i, corner] of path.entries())
    {
        const next = path[i + 1];
        if (!next) {return corner;}
        const length = apart(corner, next);
        if (length >= left) {return [corner[0] + (next[0] - corner[0]) * left / length, corner[1] + (next[1] - corner[1]) * left / length];}
        left -= length;
    }
    throw new Error("Empty road");
}

/** The first `distance` metres of a path. */
export function beginning(path: readonly Point[], distance: number): Point[]
{
    const kept: Point[] = [];
    let left = distance;
    for (const [i, corner] of path.entries())
    {
        kept.push(corner);
        const next = path[i + 1];
        if (!next) {break;}
        const length = apart(corner, next);
        if (length >= left)
        {
            kept.push(along([corner, next], left));
            break;
        }
        left -= length;
    }
    return kept;
}
