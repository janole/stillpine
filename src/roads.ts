import { outerRoads } from "./outer-ring.ts";

// The forest's gravel roads, and the lookup that finds the nearest road in any set of links.
//
// Fixed junctions keep the drive reproducible across seeds. Distances on the walking
// alignment continue through zero, so the existing route and its gravel keep their phase.
type Point = readonly [number, number];
/** How a gravel link has worn. */
export type Condition = "smooth" | "rutted" | "washboard" | "wet";

/** Road geometry and wear at the nearest point on a link. */
export interface Alignment
{
    /** The nearest point of the centreline. */
    x: number;
    z: number;
    distance: number;
    side: number;
    along: number;
    halfWidth: number;
    condition: Condition;
    link: string;
}

/** A link as laid out, in metres. */
export interface RoadLink
{
    name: string;
    condition: Condition;
    width: number;
    path: readonly Point[];
    /** The distance along at the first point, 0 if left out. Roads that go on from another can continue its count. */
    start?: number;
}

interface Line
{
    x: number;
    z: number;
    dx: number;
    dz: number;
    length: number;
    start: number;
    halfWidth: number;
    condition: Condition;
    link: string;
}

/** Lay out the original bend, two loops, their connecting tracks and the roads beyond, and index them. */
export function roadNetwork(walk: { x: number; z: number }[], start: number, fordZ: number)
{
    const end = walk.at(-1);
    if (!end) {throw new Error("Missing bend");}
    const links: readonly RoadLink[] = [
        { name: "bend", condition: "smooth", width: 4.4, path: walk.map(p => [p.x, p.z]), start },
        { name: "straight", condition: "smooth", width: 6, path: [[0, 800], [0, -start]], start: -800 },
        { name: "north", condition: "smooth", width: 5, path: [[end.x, end.z], [65, -298], [40, -540], [40, -800]], start: 110 },
        { name: "west", condition: "washboard", width: 5.6, path: [[0, 800], [-640, 800], [-810, 620], [-810, -640], [-650, -800], [40, -800]] },
        { name: "east", condition: "rutted", width: 3.8, path: [[40, -800], [710, -800], [830, -600], [830, 650], [670, 800], [0, 800]] },
        { name: "cut", condition: "rutted", width: 4, path: [[-810, -300], [-420, -300], [65, -298], [520, -420], [830, -420]] },
        { name: "marsh", condition: "wet", width: 4.6, path: [[-810, 360], [-460, 360], [0, 360], [360, 360], [830, 520]] },
        { name: "climb", condition: "washboard", width: 4.2, path: [[-420, -300], [-420, 40], [-460, 360]] },
        { name: "ford", condition: "wet", width: 4, path: [[0, 68], [45, 54], [72, fordZ], [134, fordZ], [190, 62], [360, 120], [360, 360]] },
        { name: "ridge", condition: "smooth", width: 5, path: [[360, 120], [520, -420]] },
        ...outerRoads(),
    ];
    return { links, nearest: roadIndex(links) };
}

/** The lookup of the nearest point on any of these links. Where two are equally near, the earlier link wins. */
export function roadIndex(links: readonly RoadLink[]): (x: number, z: number) => Alignment
{
    const lines: Line[] = [];
    for (const { name: link, condition, width, path, start: along = 0 } of links)
    {
        let start = along;
        let last: Point | undefined;
        for (const point of path)
        {
            if (last)
            {
                const [x, z] = last;
                const dx = point[0] - x;
                const dz = point[1] - z;
                const length = Math.hypot(dx, dz);
                lines.push({ x, z, dx, dz, length, start, halfWidth: width / 2, condition, link });
                start += length;
            }
            last = point;
        }
    }

    // Keep every segment that could win anywhere in the cell. The nearest distance
    // changes by at most half a diagonal from the centre, as does each competitor.
    // A few wide cells sort out most of the network once for all the small ones in them.
    const project = (line: Line, x: number, z: number) =>
        Math.max(0, Math.min(1, ((x - line.x) * line.dx + (z - line.z) * line.dz) / (line.length * line.length)));
    const sorted = (size: number, from: (x: number, z: number) => readonly Line[]) =>
    {
        const cells = new Map<number, readonly Line[]>();
        return (x: number, z: number): readonly Line[] =>
        {
            const i = Math.floor(x / size);
            const j = Math.floor(z / size);
            const key = i * 4096 + j;
            const known = cells.get(key);
            if (known) {return known;}
            const midX = (i + 0.5) * size;
            const midZ = (j + 0.5) * size;
            const choice = from(midX, midZ);
            const distances = choice.map(line =>
            {
                const t = project(line, midX, midZ);
                return Math.hypot(midX - line.x - line.dx * t, midZ - line.z - line.dz * t);
            });
            const limit = distances.reduce((least, distance) => Math.min(least, distance), Infinity) + size * Math.SQRT2;
            const selected = choice.filter((_, n) => (distances[n] ?? Infinity) <= limit);
            cells.set(key, selected);
            return selected;
        };
    };
    const candidates = sorted(16, sorted(256, () => lines));

    return (x, z) =>
    {
        let best = Infinity;
        let winner: Line | undefined;
        let side = 0;
        let along = 0;
        let atX = 0;
        let atZ = 0;
        for (const line of candidates(x, z))
        {
            const t = project(line, x, z);
            const dx = x - line.x - line.dx * t;
            const dz = z - line.z - line.dz * t;
            const d2 = dx * dx + dz * dz;
            if (d2 >= best) {continue;}
            best = d2;
            winner = line;
            side = Math.sign(dz * line.dx - dx * line.dz);
            along = line.start + t * line.length;
            atX = x - dx;
            atZ = z - dz;
        }
        if (!winner) {throw new Error("Missing road");}
        const distance = Math.sqrt(best);
        return { x: atX, z: atZ, distance, side: side * distance, along, halfWidth: winner.halfWidth, condition: winner.condition, link: winner.link };
    };
}
