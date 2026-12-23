import type { Bend, Rounded } from "./bends.ts";
import { createLine, findBends, spacing } from "./bends.ts";
import type { Node, Point, Spot, Way } from "./road-graph.ts";
import { along, beginning, roadGraph, spotOn } from "./road-graph.ts";
import type { RoadLink } from "./roads.ts";

// The road in front of a vehicle: which one it is on and which way it points, the route from
// there, and the bends on it. The route runs through links that join end to end, takes the
// straightest road at a junction, and changes to another as soon as the vehicle turns towards it.
// Everything chosen is held until something else is clearly better, so what is shown doesn't
// flicker between two roads or two bends. Pure apart from what it holds.

/** How much of the road is described, in metres. */
export const viewLength = 210;
/** The nearest bends to call, in metres to where they are tightest. */
const callFrom = 420;
/** Route kept ready ahead: past the last bend to call, so that bend is complete. */
const ready = 520;
/** Metres from the road's edge at which the road is lost, and found again. */
const lost = 8;
const found = 4;
/** What pointing across a road counts for, in metres of distance from it; twice that for the opposite way. */
const across = 5;
/** How much better another road must be, in the same metres. */
const clearly = 3;
/** Metres before a junction from which the vehicle's heading picks the road, and how far along each road it is compared. */
const picking = 30;
const sight = 25;
/** How much closer to the heading another road must be, in radians. */
const lean = 0.35;
/** Metres a vehicle must roll back behind a bend for it to be called again. */
const again = 5;
/** Side roads are shown this far, in metres. */
const stubLength = 36;

/** A bend with its distances from the vehicle; `start` is negative inside it. */
export interface NextBend extends Bend
{
    at: Point;
    /** The road's direction at its tightest point. */
    heading: Point;
}

/** What lies ahead. The first bend is the one to call. */
export interface RoadAhead
{
    /** The road from beside the vehicle onwards. */
    line: Point[];
    bends: NextBend[];
    /** The beginnings of the roads the route doesn't take. */
    stubs: Point[][];
}

interface Passed extends Partial<Rounded>
{
    node: Node;
    from: Way;
    /** The way taken, or none at a dead end. */
    to?: Way;
    /** Metres along the line. */
    place: number;
}

const angleBetween = (ax: number, az: number, bx: number, bz: number): number => Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));

/** The other ways from where this one ends. */
const onward = (way: Way): Way[] => way.to.ways.filter(next => next !== way.back);

/** The straightest way on, or the wider one of two that are equally straight. */
function straightest(way: Way): Way | undefined
{
    const [x, z] = way.to.at;
    const [bx, bz] = along(way.back.path, sight);
    const bend = (next: Way): number =>
    {
        const [ax, az] = along(next.path, sight);
        return angleBetween(x - bx, z - bz, ax - x, az - z) - next.width * 0.01;
    };
    return onward(way).sort((a, b) => bend(a) - bend(b))[0];
}

/** The route from the start of a way, taking `turn` at its end if given. */
function createRoute(first: Way, turn?: Way)
{
    const line = createLine();
    const passed: Passed[] = [];
    let last = first;
    let ended = false;
    let bends: Bend[] = [];
    for (const corner of first.path) {line.add(corner);}
    const { points } = line;
    const length = (): number => (points.length - 1) * spacing;
    const at = (place: number): Point =>
    {
        const i = Math.max(0, Math.min(points.length - 1, Math.floor(place / spacing)));
        const a = points[i] ?? [0, 0];
        const b = points[i + 1] ?? a;
        const t = Math.max(0, Math.min(1, place / spacing - i));
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    return {
        at,
        length,
        passed,
        bends: () => bends,
        /** The way at this place on the line, and the one before and after it. */
        around: (place: number): Way[] =>
        {
            const i = passed.findIndex(node => node.place > place);
            const next = i < 0 ? undefined : passed[i];
            return [passed[i - 1]?.from, next?.from ?? last, next?.to].filter(way => way !== undefined);
        },
        extend: (to: number): void =>
        {
            if (ended || length() >= to) {return;}
            while (length() < to)
            {
                const next = passed.length ? straightest(last) : turn ?? straightest(last);
                if (!next)
                {
                    line.finish();
                    passed.push({ node: last.to, from: last, place: length() });
                    ended = true;
                    break;
                }
                const [, second, ...rest] = next.path;
                const rounded = second && line.add(second);
                passed.push({ node: last.to, from: last, to: next, place: rounded?.middle ?? length(), ...rounded });
                for (const corner of rest) {line.add(corner);}
                last = next;
            }
            bends = findBends(points);
        },
        /** The nearest place on the line between two others. */
        nearest: ([x, z]: Point, from: number, to: number): { place: number; distance: number } =>
        {
            let best = { place: 0, distance: Infinity };
            const end = Math.min(points.length - 2, Math.ceil(to / spacing));
            for (let i = Math.max(0, Math.floor(from / spacing)); i <= end; i++)
            {
                const [ax, az] = points[i] ?? [0, 0];
                const [bx, bz] = points[i + 1] ?? [0, 0];
                const [dx, dz] = [bx - ax, bz - az];
                const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
                const distance = Math.hypot(x - ax - dx * t, z - az - dz * t);
                if (distance < best.distance) {best = { place: (i + t) * spacing, distance };}
            }
            return best;
        },
    };
}

/** Follows the road under a vehicle from frame to frame. */
export function createRoadFollower(links: readonly RoadLink[])
{
    const ways = roadGraph(links);
    let route: ReturnType<typeof createRoute> | undefined;
    let place = 0;
    /** The apex of the bend being called. */
    let called = 0;

    const start = (at: Point, way: Way, turn?: Way): ReturnType<typeof createRoute> =>
    {
        const next = createRoute(way, turn);
        next.extend(picking);
        next.extend((next.passed[0]?.place ?? next.length()) + ready);
        // Only on its first way: a route can come past the same place again.
        place = next.nearest(at, 0, next.passed[0]?.place ?? next.length()).place;
        called = 0;
        route = next;
        return next;
    };

    /** The road the vehicle turns towards at the next junction, if it isn't the one planned. */
    const pick = (current: ReturnType<typeof createRoute>, [x, z]: Point, fx: number, fz: number): Passed | undefined =>
    {
        const next = current.passed.find(node => node.place > place);
        if (!next?.to || next.place - place > picking) {return undefined;}
        const off = (way: Way): number =>
        {
            const [ax, az] = along(way.path, sight);
            return angleBetween(fx, fz, ax - x, az - z);
        };
        const planned = off(next.to);
        const other = onward(next.from).sort((a, b) => off(a) - off(b))[0];
        return other && other !== next.to && off(other) + lean < planned ? { ...next, to: other } : undefined;
    };

    /** The road ahead of a vehicle at x, z that points along yaw (0 is -z, left is positive), or none away from the roads. */
    const follow = (x: number, z: number, yaw: number): RoadAhead | undefined =>
    {
        const at: Point = [x, z];
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const cost = ({ distance, dx, dz }: Spot): number => distance + across * (1 - dx * fx - dz * fz);
        const cheapest = (choice: readonly Way[]): Spot | undefined => choice.map(way => spotOn(way, at)).sort((a, b) => cost(a) - cost(b))[0];
        const best = cheapest(ways);
        if (!best || best.distance > best.way.width / 2 + (route ? lost : found))
        {
            route = undefined;
            return undefined;
        }
        if (route)
        {
            const near = route.nearest(at, place - 20, place + 60);
            const held = cheapest(route.around(near.place));
            // The rounded line passes up to 13 m inside a corner; further off, the vehicle was moved.
            if (near.distance > 25 || !held || cost(best) + clearly < cost(held)) {route = undefined;}
            else {place = near.place;}
        }
        route ??= start(at, best.way);
        const turn = pick(route, at, fx, fz);
        if (turn) {route = start(at, turn.from, turn.to);}
        route.extend(place + ready);
        return describe(route);
    };

    const describe = ({ at, length, passed, bends }: ReturnType<typeof createRoute>): RoadAhead =>
    {
        const next = bends().filter(({ apex }) => apex > place + (apex < called ? again : 0) && apex < place + callFrom);
        called = next[0]?.apex ?? Math.max(called, place);
        const line: Point[] = [];
        for (let d = 0; d <= viewLength && place + d <= length(); d += 2 * spacing) {line.push(at(place + d));}
        return {
            line,
            bends: next.map(bend =>
            {
                const [ax, az] = at(bend.apex - spacing);
                const [bx, bz] = at(bend.apex + spacing);
                const long = Math.hypot(bx - ax, bz - az) || 1;
                return { ...bend, start: bend.start - place, apex: bend.apex - place, at: at(bend.apex), heading: [(bx - ax) / long, (bz - az) / long] };
            }),
            stubs: passed.filter(node => node.place > place - stubLength && node.place < place + viewLength).flatMap(node =>
                node.node.ways.filter(way => way !== node.to && way !== node.from.back).map(way =>
                {
                    // Where the route turns off, its rounded line cuts the corner: start from the leg this road continues.
                    const [x, z] = node.node.at;
                    const [ax, az] = along(way.path, sight);
                    const legs = [node.begin, node.end].filter(leg => leg !== undefined);
                    const leg = legs.sort((a, b) => angleBetween(x - a[0], z - a[1], ax - x, az - z) - angleBetween(x - b[0], z - b[1], ax - x, az - z))[0];
                    return [...(leg ? [leg] : []), ...beginning(way.path, stubLength)];
                })),
        };
    };

    return { follow };
}
