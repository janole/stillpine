// Fixed junctions keep the drive reproducible across seeds. Distances on the walking
// alignment continue through zero, so the existing route and its gravel keep their phase.
type Point = readonly [number, number];
/** How a gravel link has worn. */
export type Condition = "smooth" | "rutted" | "washboard" | "wet";

/** Road geometry and wear at the nearest point on a link. */
export interface Alignment
{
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

/** Index the original bend, two loops and their connecting tracks in 16 m cells. */
export function roadNetwork(walk: { x: number; z: number }[], start: number, fordZ: number)
{
    const lines: Line[] = [];
    const links: RoadLink[] = [];
    function add(link: string, condition: Condition, width: number, path: Point[], along = 0)
    {
        links.push({ name: link, condition, width, path });
        let last: Point | undefined;
        for (const point of path)
        {
            if (last)
            {
                const [x, z] = last;
                const dx = point[0] - x;
                const dz = point[1] - z;
                const length = Math.hypot(dx, dz);
                lines.push({ x, z, dx, dz, length, start: along, halfWidth: width / 2, condition, link });
                along += length;
            }
            last = point;
        }
    }

    const end = walk.at(-1);
    if (!end) {throw new Error("Missing bend");}
    add("bend", "smooth", 4.4, walk.map(p => [p.x, p.z]), start);
    add("straight", "smooth", 6, [[0, 800], [0, -start]], -800);
    add("north", "smooth", 5, [[end.x, end.z], [65, -298], [40, -540], [40, -800]], 110);
    add("west", "washboard", 5.6, [[0, 800], [-640, 800], [-810, 620], [-810, -640], [-650, -800], [40, -800]]);
    add("east", "rutted", 3.8, [[40, -800], [710, -800], [830, -600], [830, 650], [670, 800], [0, 800]]);
    add("cut", "rutted", 4, [[-810, -300], [-420, -300], [65, -298], [520, -420], [830, -420]]);
    add("marsh", "wet", 4.6, [[-810, 360], [-460, 360], [0, 360], [360, 360], [830, 520]]);
    add("climb", "washboard", 4.2, [[-420, -300], [-420, 40], [-460, 360]]);
    add("ford", "wet", 4, [[0, 68], [45, 54], [72, fordZ], [134, fordZ], [190, 62], [360, 120], [360, 360]]);
    add("ridge", "smooth", 5, [[360, 120], [520, -420]]);

    // Keep every segment that could win anywhere in the cell. The nearest distance
    // changes by at most half a diagonal from the centre, as does each competitor.
    const cells = new Map<number, Line[]>();
    const project = (line: Line, x: number, z: number) =>
        Math.max(0, Math.min(1, ((x - line.x) * line.dx + (z - line.z) * line.dz) / (line.length * line.length)));
    const candidates = (i: number, j: number) =>
    {
        const key = i * 4096 + j;
        const known = cells.get(key);
        if (known) {return known;}
        const x = i * 16 + 8;
        const z = j * 16 + 8;
        const distances = lines.map(line =>
        {
            const t = project(line, x, z);
            return Math.hypot(x - line.x - line.dx * t, z - line.z - line.dz * t);
        });
        const limit = Math.min(...distances) + 16 * Math.SQRT2;
        const selected = lines.filter((_, n) => (distances[n] ?? Infinity) <= limit);
        cells.set(key, selected);
        return selected;
    };

    const nearest = (x: number, z: number): Alignment =>
    {
        let best = Infinity;
        let winner: Line | undefined;
        let side = 0;
        let along = 0;
        for (const line of candidates(Math.floor(x / 16), Math.floor(z / 16)))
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
        }
        if (!winner) {throw new Error("Missing road");}
        const distance = Math.sqrt(best);
        return { distance, side: side * distance, along, halfWidth: winner.halfWidth, condition: winner.condition, link: winner.link };
    };
    return { links, nearest };
}
