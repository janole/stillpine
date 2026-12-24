import type { Noise2 } from "./noise.ts";
import { smoothstep } from "./noise.ts";
import type { Condition, RoadLink } from "./roads.ts";

// The country around the first two kilometres: a border road all the way round, tied to the inner
// loops by ten cross roads, with another hill, an esker, two bogs and three clear-cuts on the way.
// Everything here lies outside the inner square except the first stretch of each cross road.

type Point = readonly [number, number];

/** Half the edge of the inner square, whose ground nothing here changes. */
export const innerHalf = 1024;

/** A named piece of ground, for the maps. */
export interface Landmark
{
    name: string;
    kind: "hill" | "bog" | "clear-cut";
    x: number;
    z: number;
}

interface Oval extends Landmark
{
    /** Half-axes along x and z. */
    halfX: number;
    halfZ: number;
}

const bogs: readonly Oval[] = [
    { name: "Mustasuo", kind: "bog", x: 1010, z: 1320, halfX: 260, halfZ: 170 },
    { name: "Hallasuo", kind: "bog", x: -1480, z: 990, halfX: 170, halfZ: 110 },
];
const clearCuts: readonly Oval[] = [
    { name: "Louhenaukea", kind: "clear-cut", x: 1020, z: -1230, halfX: 170, halfZ: 170 },
    { name: "Tuuliaukea", kind: "clear-cut", x: -950, z: 1290, halfX: 130, halfZ: 130 },
    { name: "Koillisaukea", kind: "clear-cut", x: 1560, z: -1260, halfX: 150, halfZ: 150 },
];
// Steeper on the side the road climbs from, so its foot stays level enough for a pond.
const hill = { name: "Korkeavaara", kind: "hill", x: -1420, z: -1290, east: 270, west: 350, halfZ: 340, height: 60 } as const;
const esker = { name: "Pitkäharju", kind: "hill", x: -330, z: 1390, halfX: 420, halfZ: 110, height: 24 } as const;

/** Every named place out here besides the lakes. */
export const landmarks: readonly Landmark[] = [hill, esker, ...bogs, ...clearCuts];

interface Course
{
    name: string;
    condition: Condition;
    width: number;
    /** The points a smooth curve passes through. */
    through: readonly Point[];
}

const crossRoads: readonly Course[] = [
    { name: "Siikatie", condition: "smooth", width: 5, through: [[40, -800], [70, -960], [-30, -1130], [-15, -1290], [-10, -1400], [70, -1560], [40, -1800]] },
    { name: "Vaaratie", condition: "washboard", width: 4.2, through: [[-650, -800], [-800, -930], [-930, -1170], [-1050, -1335], [-1190, -1290], [-1330, -1330], [-1440, -1240], [-1600, -1180], [-1810, -1000]] },
    { name: "Kelotie", condition: "rutted", width: 4, through: [[-810, -300], [-1050, -340], [-1270, -200], [-1520, -240], [-1830, -200]] },
    { name: "Haukitie", condition: "smooth", width: 5, through: [[-810, 360], [-1020, 400], [-1200, 320], [-1390, 312], [-1505, 400], [-1500, 520], [-1600, 640], [-1810, 640]] },
    { name: "Aukeantie", condition: "rutted", width: 4, through: [[-640, 800], [-760, 960], [-900, 1110], [-960, 1330], [-1090, 1560], [-1130, 1810]] },
    { name: "Harjunalus", condition: "smooth", width: 5.5, through: [[0, 800], [0, 1080], [-70, 1240], [-120, 1390], [-40, 1560], [0, 1800]] },
    { name: "Mustasuontie", condition: "wet", width: 4.6, through: [[670, 800], [740, 1010], [860, 1190], [935, 1262], [1040, 1255], [1160, 1360], [1230, 1560], [1200, 1810]] },
    { name: "Selkätie", condition: "smooth", width: 5.5, through: [[830, 520], [1010, 500], [1130, 380], [1215, 260], [1236, 110], [1262, -10], [1370, -88], [1500, -85], [1640, -140], [1820, -120]] },
    { name: "Itätie", condition: "washboard", width: 5, through: [[830, -420], [1080, -470], [1330, -400], [1580, -470], [1820, -440]] },
    { name: "Louhentie", condition: "rutted", width: 4, through: [[710, -800], [830, -960], [960, -1130], [1000, -1330], [930, -1560], [960, -1800]] },
];

// Each of these goes on into another, together all the way round.
const borderRoads: readonly Course[] = [
    { name: "Pohjoisraja", condition: "smooth", width: 5.5, through: [[40, -1800], [-300, -1760], [-640, -1820], [-980, -1760], [-1300, -1810], [-1600, -1740], [-1790, -1520], [-1770, -1250], [-1810, -1000]] },
    // The second and fourth points keep the long straight between them free of the curves at its ends.
    { name: "Koillisraja", condition: "smooth", width: 6, through: [[40, -1800], [80, -1800], [960, -1800], [1400, -1800], [1440, -1800], [1690, -1700], [1800, -1450], [1712, -1190], [1820, -800], [1820, -440]] },
    { name: "Länsiraja", condition: "washboard", width: 5, through: [[-1810, -1000], [-1780, -620], [-1830, -200], [-1790, 220], [-1810, 640], [-1760, 940], [-1820, 1230], [-1720, 1580], [-1440, 1780], [-1130, 1810]] },
    { name: "Eteläraja", condition: "rutted", width: 4.6, through: [[-1130, 1810], [-760, 1740], [-380, 1800], [0, 1800], [400, 1750], [800, 1830], [1200, 1810], [1500, 1770], [1710, 1610]] },
    { name: "Itäraja", condition: "smooth", width: 5.5, through: [[1820, -440], [1820, -120], [1770, 200], [1820, 560], [1760, 900], [1820, 1230], [1800, 1440], [1710, 1610]] },
];

/** The new roads as short straight pieces, with every point where another road joins as a corner. */
export function outerRoads(): RoadLink[]
{
    const same = (a?: Point, b?: Point) => !!a && !!b && a[0] === b[0] && a[1] === b[1];
    // The point beyond an end, where the border goes on under another name.
    const beyond = (road: Course, end?: Point): Point | undefined =>
    {
        const next = borderRoads.find(other => other !== road && (same(other.through[0], end) || same(other.through.at(-1), end)));
        return same(next?.through[0], end) ? next?.through[1] : next?.through.at(-2);
    };
    const link = ({ name, condition, width, through }: Course, before?: Point, after?: Point): RoadLink =>
        ({ name, condition, width, path: curve(through, before, after) });
    return [...crossRoads.map(road => link(road)), ...borderRoads.map(road => link(road, beyond(road, road.through[0]), beyond(road, road.through.at(-1))))];
}

// Pieces are short enough in the bends that the corners between them don't show.
const longest = 25;
const sharpest = 0.09;

/** A centripetal Catmull-Rom curve through the points, as straight pieces that are shorter where it turns. */
function curve(through: readonly Point[], before?: Point, after?: Point): Point[]
{
    const path: Point[] = through.slice(0, 1);
    for (let i = 0; i + 1 < through.length; i++)
    {
        const b = through[i];
        const c = through[i + 1];
        if (!b || !c) {continue;}
        const a = through[i - 1] ?? before ?? [2 * b[0] - c[0], 2 * b[1] - c[1]];
        const d = through[i + 2] ?? after ?? [2 * c[0] - b[0], 2 * c[1] - b[1]];
        const at = spline(a, b, c, d);
        const steps = 200;
        let last = b;
        let heading: number | undefined;
        for (let step = 1; step < steps; step++)
        {
            const point = at(step / steps);
            const ahead = at((step + 1) / steps);
            const direction = Math.atan2(ahead[1] - point[1], ahead[0] - point[0]);
            heading ??= direction;
            const turned = Math.abs(Math.atan2(Math.sin(direction - heading), Math.cos(direction - heading)));
            const length = Math.hypot(point[0] - last[0], point[1] - last[1]);
            if (length < longest && (turned < sharpest || length < 4)) {continue;}
            // Leave no stub before the next given point.
            if (Math.hypot(point[0] - c[0], point[1] - c[1]) < 4) {break;}
            path.push(point);
            last = point;
            heading = direction;
        }
        path.push(c);
    }
    return path;
}

function spline(a: Point, b: Point, c: Point, d: Point): (t: number) => Point
{
    const knot = (p: Point, q: Point) => Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1]));
    const [ab, bc, cd] = [knot(a, b), knot(b, c), knot(c, d)];
    const tangents = ([0, 1] as const).map(k =>
        [
            bc * ((b[k] - a[k]) / ab - (c[k] - a[k]) / (ab + bc) + (c[k] - b[k]) / bc),
            bc * ((c[k] - b[k]) / bc - (d[k] - b[k]) / (bc + cd) + (d[k] - c[k]) / cd),
        ]);
    const on = (t: number, k: 0 | 1): number =>
    {
        const [leave = 0, arrive = 0] = tangents[k] ?? [];
        const s = 1 - t;
        return b[k] * s * s * (1 + 2 * t) + leave * t * s * s + c[k] * t * t * (3 - 2 * t) - arrive * t * t * s;
    };
    return t => [on(t, 0), on(t, 1)];
}

/** What the outer country does to the ground, all of it zero in the inner square. */
export function outerGround(relief: Noise2, detail: Noise2)
{
    const inner = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < innerHalf;
    // One on an oval outline. Asked for every sample of the ground, so without the slower hypot.
    const out = (x: number, z: number, midX: number, midZ: number, halfX: number, halfZ: number) =>
        Math.sqrt(((x - midX) / halfX) ** 2 + ((z - midZ) / halfZ) ** 2);
    // The same with an edge that wanders, which nothing asks for far from it.
    const within = ({ x: midX, z: midZ, halfX, halfZ }: Oval, x: number, z: number) =>
    {
        const from = out(x, z, midX, midZ, halfX, halfZ);
        return from > 1.3 ? from : from + 0.12 * relief(x / 60, z / 60) + 0.05 * detail(x / 17, z / 17);
    };
    // A bog fills a hollow, so its ground is level right up to the trees around it.
    const levels = bogs.map(({ x, z }) => 4.5 + 8 * relief(x / 210, z / 210));
    return {
        /** Saturation from zero to one. */
        bog: (x: number, z: number): number => inner(x, z) ? 0 :
            bogs.reduce((most, oval) => Math.max(most, smoothstep(1.02, 0.8, within(oval, x, z))), 0),
        clearCut: (x: number, z: number): boolean => !inner(x, z) && clearCuts.some(oval => within(oval, x, z) < 1),
        /** Raises the hills over the rolling `grade` and levels the bogs. */
        grade: (grade: number, x: number, z: number): number =>
        {
            if (inner(x, z)) {return grade;}
            const up = out(x, z, hill.x, hill.z, x > hill.x ? hill.east : hill.west, hill.halfZ);
            const along = out(x, z, esker.x, esker.z, esker.halfX, esker.halfZ);
            let height = grade + hill.height * smoothstep(1, 0, up);
            if (along < 1) {height += esker.height * smoothstep(1, 0.1, along) * (1 + 0.25 * relief(x / 90, 0.5));}
            for (const [i, { x: midX, z: midZ, halfX, halfZ }] of bogs.entries())
            {
                const level = smoothstep(1.5, 0.95, out(x, z, midX, midZ, halfX, halfZ));
                height += ((levels[i] ?? height) - height) * level;
            }
            return height;
        },
    };
}
