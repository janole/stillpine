import type { Point } from "./road-graph.ts";

// Corner numbers for a line of road, as a rally co-driver calls them: 1 is tightest, 6 nearly
// straight. The links are straight pieces that meet at sharp angles, so their corners are first
// rounded as a driver would take them; unrounded, every one would be a 1. Pure.

export type Grade = 1 | 2 | 3 | 4 | 5 | 6;

/** One bend, with its places in metres along the line. */
export interface Bend
{
    start: number;
    /** Where it is tightest. */
    apex: number;
    right: boolean;
    grade: Grade;
}

/** Metres between two points of a rounded line. */
export const spacing = 2;
/** The most of a straight piece that a rounded corner takes at each end, in metres. */
const cut = 26;
const cornerSteps = 8;
/** Points on either side that the curvature is measured over. */
const reach = 4;
/** Gentler than this radius in metres is straight. */
const straight = 170;
/** A bend turns by at least this much in all, in radians. */
const leastTurn = 0.2;
/** The largest radius in metres of grades 1 to 5. */
const radii = [20, 30, 45, 75, 120];

/** The corner number of a radius in metres. */
export function gradeOf(radius: number): Grade
{
    const index = radii.findIndex(limit => radius < limit);
    return (index < 0 ? 6 : index + 1) as Grade;
}

/** A corner's place on the rounded line: where the rounding begins, its middle in metres along the line, and where it ends. */
export interface Rounded
{
    begin: Point;
    middle: number;
    end: Point;
}

/** A rounded line with evenly spaced points that grows at its far end. What is there never moves, so neither do its bends. */
export function createLine()
{
    const points: Point[] = [];
    let corner: Point | undefined;
    let before: Point | undefined;
    let last: Point | undefined;
    let travelled = 0;
    const reachTo = (to: Point): void =>
    {
        if (last)
        {
            const length = Math.hypot(to[0] - last[0], to[1] - last[1]);
            for (let next = points.length * spacing; next < travelled + length; next += spacing)
            {
                const t = (next - travelled) / length;
                points.push([last[0] + (to[0] - last[0]) * t, last[1] + (to[1] - last[1]) * t]);
            }
            travelled += length;
        }
        else {points.push(to);}
        last = to;
    };
    return {
        points,
        /** Adds a corner. The line reaches past the corner before it, whose rounding is returned. */
        add: (next: Point): Rounded | undefined =>
        {
            const [a, c] = [before, corner];
            if (c && next[0] === c[0] && next[1] === c[1]) {return undefined;}
            before = corner;
            corner = next;
            if (!c || !a)
            {
                if (!c) {reachTo(next);}
                return undefined;
            }
            const la = Math.hypot(a[0] - c[0], a[1] - c[1]);
            const lb = Math.hypot(next[0] - c[0], next[1] - c[1]);
            const taken = Math.min(cut, la / 2, lb / 2);
            const begin: Point = [c[0] + (a[0] - c[0]) * taken / la, c[1] + (a[1] - c[1]) * taken / la];
            const end: Point = [c[0] + (next[0] - c[0]) * taken / lb, c[1] + (next[1] - c[1]) * taken / lb];
            let middle = 0;
            for (let i = 0; i <= cornerSteps; i++)
            {
                const t = i / cornerSteps;
                const u = 1 - t;
                reachTo([u * u * begin[0] + 2 * u * t * c[0] + t * t * end[0], u * u * begin[1] + 2 * u * t * c[1] + t * t * end[1]]);
                if (i === cornerSteps / 2) {middle = travelled;}
            }
            return { begin, middle, end };
        },
        /** Ends the line at its last corner. */
        finish: (): void => { if (corner) {reachTo(corner);} },
    };
}

/** The bends along evenly spaced points, in order. */
export function findBends(points: readonly Point[]): Bend[]
{
    const at = (i: number): Point => points[Math.max(0, Math.min(points.length - 1, i))] ?? [0, 0];
    // Right turns are positive, with z pointing back.
    const headings = points.map((_, i) => Math.atan2(at(i + 2)[0] - at(i - 2)[0], at(i - 2)[1] - at(i + 2)[1]));
    const curves = headings.map((_, i) =>
    {
        const turn = (headings[Math.min(headings.length - 1, i + reach)] ?? 0) - (headings[Math.max(0, i - reach)] ?? 0);
        return Math.atan2(Math.sin(turn), Math.cos(turn)) / (2 * reach * spacing);
    });
    const bends: Bend[] = [];
    for (let i = 0; i < curves.length; i++)
    {
        const side = Math.sign(curves[i] ?? 0);
        const start = i;
        let apex = i;
        let turn = 0;
        let peak = 0;
        for (; i < curves.length; i++)
        {
            const curve = (curves[i] ?? 0) * side;
            if (curve < 1 / straight) {break;}
            turn += curve * spacing;
            if (curve > peak)
            {
                peak = curve;
                apex = i;
            }
        }
        if (turn >= leastTurn) {bends.push({ start: start * spacing, apex: apex * spacing, right: side > 0, grade: gradeOf(1 / peak) });}
        // A bend that turns straight into its opposite starts at this very point.
        if (i > start) {i--;}
    }
    return bends;
}
