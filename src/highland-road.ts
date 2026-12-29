import type { Condition, RoadLink } from "./roads.ts";
import type { Landmark } from "./terrain.ts";

// The road through the Nordic highlands and the six places on it where a drive starts. Like the
// forest it has x to the east and z to the south, in metres, and it is the same for every seed.
//
// It starts in the south facing the first lake, rounds that along its west shore, goes through a
// notch in the west, climbs north over two hairpins, comes down eastwards to a shallow basin and
// turns south to a camp. The first straight and the one across the basin point the same way, over
// the water, and from the west shore the lake lies in that direction too: that is where the
// skyline's landmark belongs.

type Point = readonly [x: number, z: number];

/** Half the edge of the square the highlands fill. */
export const highlandHalf = 2000;

/** The direction of the skyline's landmark, clockwise from north in radians. */
export const landmarkBearing = 40 * Math.PI / 180;

/** Room for water or a camp, as nominal circles. The road leads through the ford and the basin, and past the others. */
export const highlandPlaces = {
    lake: { x: 320, z: 720, radius: 270 },
    ford: { x: -1180, z: 0, radius: 30 },
    basin: { x: 1010, z: -1105, radius: 170 },
    camp: { x: 1371, z: -13, radius: 16 },
} as const;

/** Names for the maps, each beside the road rather than on it: the gorge, the top of the pass, the plain and the camp. */
export const highlandLandmarks: readonly Landmark[] = [
    { name: "Juvet", kind: "ford", x: highlandPlaces.ford.x - 100, z: highlandPlaces.ford.z + 100, prominent: true },
    { name: "Skardet", kind: "hill", x: -800, z: -1475, prominent: true },
    { name: "Speilsletta", kind: "plain", x: highlandPlaces.basin.x + 110, z: highlandPlaces.basin.z + 90, prominent: true },
    { name: "Leirplassen", kind: "camp", x: highlandPlaces.camp.x - 60, z: highlandPlaces.camp.z + 60, prominent: true },
];

/** The drives' keys, in road order. They are part of links to the page, so they stay as they are. */
export type StationKey = "highland-road" | "golden-peaks" | "river-gorge" | "mountain-pass" | "mirror-lake" | "midnight-camp";

/** A place on the road and the direction of travel there, as a unit vector. */
export interface RoadSpot
{
    x: number;
    z: number;
    dx: number;
    dz: number;
}

/** Where a drive starts. */
export interface Station extends RoadSpot
{
    key: StationKey;
    label: string;
    /** Metres along the whole road. */
    along: number;
    /** The middle of a dry place to stop, beside the road. */
    pullOff: { x: number; z: number };
}

/** The road as laid out. */
export interface HighlandRoad
{
    /** Each goes on where the one before it ends. */
    links: readonly RoadLink[];
    length: number;
    stations: readonly Station[];
    /** The centreline at a distance along the whole road, held at its ends. */
    at: (along: number) => RoadSpot;
}

interface Course
{
    name: string;
    condition: Condition;
    width: number;
    /** Where its straights would meet, and the radius that rounds them off there. The road's two ends have none. */
    corners: readonly (readonly [x: number, z: number, radius: number])[];
}

const courses: readonly Course[] = [
    { name: "shore", condition: "smooth", width: 5.5, corners: [[-550, 1755, 0], [-215, 1355, 300], [-60, 1090, 260], [-10, 800, 280], [-90, 470, 240], [-380, 250, 180]] },
    { name: "gorge", condition: "rutted", width: 4.8, corners: [[-680, 300, 160], [-960, 130, 220], [-1400, -130, 150], [-1570, -430, 110]] },
    { name: "pass", condition: "washboard", width: 5.2, corners: [[-1480, -640, 80], [-860, -800, 26], [-1460, -1020, 26], [-820, -1330, 260]] },
    { name: "basin", condition: "smooth", width: 5.5, corners: [[-420, -1480, 260], [60, -1330, 300], [430, -1080, 280], [720, -760, 90], [1300, -1450, 90]] },
    { name: "camp", condition: "smooth", width: 5, corners: [[1600, -1340, 120], [1650, -900, 220], [1480, -560, 200], [1520, -300, 160], [1400, -20, 0]] },
];

/** Metres along the road, and the side the pull-off is on: 1 for the right. */
const starts: readonly (readonly [key: StationKey, label: string, along: number, side: 1 | -1])[] = [
    ["highland-road", "Highland Road", 40, 1],
    ["golden-peaks", "Golden Peaks", 1000, 1],
    ["river-gorge", "River Gorge", 2480, 1],
    ["mountain-pass", "Mountain Pass", 3800, 1],
    ["mirror-lake", "Mirror Lake", 7310, 1],
    ["midnight-camp", "Midnight Camp", 8900, 1],
];

/** Whether a string names one of the drives. */
export function isStationKey(name: string): name is StationKey
{
    return starts.some(([key]) => key === name);
}

/** From the road's edge to the middle of a pull-off. */
const pullOffReach = 3.5;

/** The most an arc turns from one straight piece to the next, in radians, so the corners between them don't show. */
const sharpest = 0.08;

/** The highland road, its pieces measured as the forest's roads are. */
export function highlandRoad(): HighlandRoad
{
    const links: RoadLink[] = [];
    const pieces: (RoadSpot & { start: number; end: number; width: number })[] = [];
    let length = 0;
    for (const link of layLinks())
    {
        links.push({ ...link, start: length });
        const { path, width } = link;
        for (const [i, [x, z]] of path.entries())
        {
            const next = path[i + 1];
            if (!next) {break;}
            const piece = Math.hypot(next[0] - x, next[1] - z);
            pieces.push({ x, z, dx: (next[0] - x) / piece, dz: (next[1] - z) / piece, start: length, end: length + piece, width });
            length += piece;
        }
    }
    const pieceAt = (along: number) =>
    {
        const piece = pieces.find(({ end }) => along < end) ?? pieces.at(-1);
        if (!piece) {throw new Error("Missing highland road");}
        return piece;
    };
    const at = (along: number): RoadSpot =>
    {
        const held = Math.max(0, Math.min(length, along));
        const { x, z, dx, dz, start } = pieceAt(held);
        return { x: x + dx * (held - start), z: z + dz * (held - start), dx, dz };
    };
    const stations = starts.map(([key, label, along, side]): Station =>
    {
        const spot = at(along);
        const out = side * (pieceAt(along).width / 2 + pullOffReach);
        return { key, label, along, ...spot, pullOff: { x: spot.x - spot.dz * out, z: spot.z + spot.dx * out } };
    });
    return { links, length, stations, at };
}

/** The courses as straights and arcs. One hands over to the next halfway along the straight between them, so the heading goes on. */
function layLinks(): RoadLink[]
{
    const corners = courses.flatMap(({ corners: own }) => own);
    const links: RoadLink[] = [];
    let index = 0;
    let join: Point | undefined;
    for (const { name, condition, width, corners: own } of courses)
    {
        const path: Point[] = join ? [join] : [];
        for (const corner of own)
        {
            path.push(...arc(corners[index - 1], corner, corners[index + 1]));
            index++;
        }
        const last = path.at(-1);
        const [next] = arc(corners[index - 1], corners[index], corners[index + 1]);
        join = last && next && [(last[0] + next[0]) / 2, (last[1] + next[1]) / 2];
        if (join) {path.push(join);}
        links.push({ name, condition, width, path });
    }
    return links;
}

type Corner = Course["corners"][number];

/** The points that round off a corner, or the corner itself at an end of the road. */
function arc(before: Corner | undefined, corner: Corner | undefined, after: Corner | undefined): Point[]
{
    if (!corner) {return [];}
    const [x, z, radius] = corner;
    if (!before || !after) {return [[x, z]];}
    const from = Math.atan2(z - before[1], x - before[0]);
    const change = Math.atan2(after[1] - z, after[0] - x) - from;
    const turn = Math.atan2(Math.sin(change), Math.cos(change));
    const side = Math.sign(turn);
    const reach = radius * Math.tan(Math.abs(turn) / 2);
    const midX = x - reach * Math.cos(from) - side * radius * Math.sin(from);
    const midZ = z - reach * Math.sin(from) + side * radius * Math.cos(from);
    const steps = Math.ceil(Math.abs(turn) / sharpest);
    return Array.from({ length: steps + 1 }, (_, i): Point =>
    {
        const heading = from + turn * i / steps;
        return [midX + side * radius * Math.sin(heading), midZ - side * radius * Math.cos(heading)];
    });
}
