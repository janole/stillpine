import type { Point, Way } from "./road-graph.ts";
import { along, roadGraph } from "./road-graph.ts";
import type { Terrain } from "./terrain.ts";

// The Haukitie sprint: a race course over the forest's own roads, for one sled and four dogs.
// The course is an ordered list of directed ways, so it can't change to another road where two
// meet. Their straight pieces are joined by arcs into one line that everything along the course is
// measured on: progress, paths, signs, splits and the line on the maps. The arcs stay on the road,
// so the junctions are tight, and `pace` says how slowly to take them. Pure.

/** What the driver calls at a junction. */
export type Call = "right" | "left" | "straight";

/** The course at one place. */
export interface CourseSpot
{
    /** Metres from the start line, negative behind it. */
    distance: number;
    x: number;
    z: number;
    /** Heading as the camera has it: 0 looks down -z, positive turns left. */
    yaw: number;
    /** Radians of yaw per metre, so positive turns left. */
    curvature: number;
    /** Metres climbed per metre, over the 20 m around. */
    grade: number;
    /** Clear ground to either side of the line, in metres. */
    left: number;
    right: number;
    /** The fastest the lead dogs can come through here with the sled still on the road, there and in the bends ahead, in metres a second. */
    pace: number;
}

/** A place where roads meet, passed in this order. */
export interface Junction
{
    distance: number;
    call: Call;
    at: Point;
}

/** A sign beside the course. The shapes are those of sled dog racing: a red disc before a turn, on its side, a blue square to go straight on, a yellow triangle for caution. */
export interface CourseSign
{
    kind: "turn" | "straight" | "caution" | "distance" | "lesson";
    distance: number;
    side: "left" | "right";
    x: number;
    z: number;
    /** The direction its face looks, towards the oncoming team. */
    yaw: number;
    /** What a distance board counts down to the finish. */
    left?: number;
}

/** What the signs are painted in, on the trail and on the maps. */
export const signColours = { turn: "#c5211b", straight: "#1d5cb4", caution: "#f2b10f", distance: "#f1f1ea" } as const;

/** A surveyed course. */
export interface RaceCourse
{
    /** Metres from the start to the finish. */
    length: number;
    /** The first and last metre of the line, behind the start and after the finish. */
    from: number;
    to: number;
    /** The directed ways it takes. */
    ways: readonly Way[];
    junctions: readonly Junction[];
    signs: readonly CourseSign[];
    /** Where times are taken before the finish: beside the blue square after each turn. */
    splits: readonly number[];
    /** The course at every metre from `from` to `to`. */
    spots: readonly CourseSpot[];
    /** The course at any distance, held at its ends. */
    at: (distance: number) => CourseSpot;
}

const route = [
    { link: "Länsiraja", from: [-1130, 1810], to: [-1810, 640] },
    { link: "Haukitie", from: [-1810, 640], to: [-810, 360] },
    { link: "west", from: [-810, 360], to: [-810, -300] },
    { link: "west", from: [-810, -300], to: [-650, -800] },
] as const;

/** Metres of road before the first junction and after the last. */
const approach = 250;
const homeStretch = 240;
/** From the lead dogs to the end of the runners, in metres. */
const teamLength = 8;
/** Room for the waiting sled behind the start, and to slow down after the finish. */
const waiting = 20;
const runOut = 80;
/** How far an arc may leave a corner of the road towards its inside, in metres. */
const cutting = 2.4;
/** The firm verge beside the gravel. Trunks stand further out. */
const shoulder = 0.8;
/** No course needs more room than this to either side. */
const widest = 5;
/** Metres a second on open road, and what the sled's grip and brake allow, in metres a second squared. */
const openPace = 8.5;
const grip = 3.2;
const braking = 1.2;
/** Metres between a junction and its signs. */
const signGap = 20;
/** Metres before a bend for its caution, and from the start for the board that explains the shapes. */
const cautionGap = 40;
const lessonGap = 12;
/** The last stretch gets a board. */
const finalStretch = 800;
/** Metres from the edge of the gravel to a sign. */
const signOffset = 1.4;
/** Metres before a sign that its face is turned to. The trees hide one after a turn until the team is through it. */
const readFrom = 35;
const readAfterTurn = 15;

interface Piece
{
    start: number;
    length: number;
    x: number;
    z: number;
    yaw: number;
    curvature: number;
}

const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const headingOf = ([ax, az]: Point, [bx, bz]: Point): number => Math.atan2(ax - bx, az - bz);
const lengthOf = (path: readonly Point[]): number => path.reduce((sum, [x, z], i) =>
{
    const last = path[i - 1];
    return last ? sum + Math.hypot(x - last[0], z - last[1]) : sum;
}, 0);

/** Where a piece leads after `distance` metres on it. */
function onPiece({ x, z, yaw, curvature }: Piece, distance: number): { x: number; z: number; yaw: number }
{
    const end = yaw + curvature * distance;
    if (!curvature) {return { x: x - Math.sin(yaw) * distance, z: z - Math.cos(yaw) * distance, yaw };}
    return { x: x + (Math.cos(end) - Math.cos(yaw)) / curvature, z: z - (Math.sin(end) - Math.sin(yaw)) / curvature, yaw: wrap(end) };
}

/** Straight pieces with an arc at each corner, and how far along the line the middle of each corner is. */
function roundOff(path: readonly Point[]): { pieces: Piece[]; corners: number[] }
{
    const pieces: Piece[] = [];
    const corners: number[] = [0];
    let travelled = 0;
    let taken = 0;
    const add = (x: number, z: number, yaw: number, length: number, curvature: number): void =>
    {
        if (length < 1e-6) {return;}
        pieces.push({ start: travelled, length, x, z, yaw, curvature });
        travelled += length;
    };
    for (const [i, a] of path.entries())
    {
        const b = path[i + 1];
        if (!b) {break;}
        const c = path[i + 2];
        const yaw = headingOf(a, b);
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const turn = c ? wrap(headingOf(b, c) - yaw) : 0;
        const bent = Math.abs(turn) > 1e-6;
        const cut = c && bent ? Math.min(length / 2, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2, cutting / Math.tan(Math.abs(turn) / 4)) : 0;
        add(a[0] - Math.sin(yaw) * taken, a[1] - Math.cos(yaw) * taken, yaw, length - taken - cut, 0);
        const radius = bent ? cut / Math.tan(Math.abs(turn) / 2) : 0;
        const arc = radius * Math.abs(turn);
        corners.push(travelled + arc / 2);
        if (bent) {add(b[0] + Math.sin(yaw) * cut, b[1] + Math.cos(yaw) * cut, yaw, arc, turn / arc);}
        taken = cut;
    }
    return { pieces, corners };
}

/** Finds the ways of the route in the road graph, each going on from where the last one ends. */
function resolve(terrain: Pick<Terrain, "links">): Way[]
{
    const near = (a: Point, b: Point): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.1;
    let ways = roadGraph(terrain.links);
    return route.map(({ link, from, to }) =>
    {
        const way = ways.find(known => known.link === link && near(known.from.at, from) && near(known.to.at, to));
        if (!way) {throw new Error(`The race course finds no way along ${link}.`);}
        ways = way.to.ways;
        return way;
    });
}

/** Surveys the course on a forest's roads. */
export function surveyCourse(terrain: Pick<Terrain, "links" | "roadAt" | "shore" | "height">): RaceCourse
{
    const ways = resolve(terrain);
    const [first, ...others] = ways;
    const last = others.at(-1);
    if (!first || !last) {throw new Error("The race course needs its ways.");}
    // Only the last metres of the first way belong to it. Its start is a place on the road.
    const lead = approach + waiting;
    const back = first.back.path;
    const kept: Point[] = [along(back, lead)];
    let passed = lengthOf(first.path);
    for (const [i, corner] of first.path.entries())
    {
        const before = first.path[i - 1];
        if (before) {passed -= Math.hypot(corner[0] - before[0], corner[1] - before[1]);}
        if (passed < lead - 1e-6) {kept.push(corner);}
    }
    const path = [...kept, ...others.flatMap(way => way.path.slice(1))];
    const { pieces, corners } = roundOff(path);

    const place = (distance: number): { x: number; z: number; yaw: number; curvature: number } =>
    {
        const from = distance + waiting;
        const piece = pieces.find(({ start, length }) => from < start + length) ?? pieces.at(-1);
        if (!piece) {throw new Error("The race course needs a road.");}
        return { ...onPiece(piece, from - piece.start), curvature: piece.curvature };
    };

    let corner = kept.length - 1;
    const junctions = others.map((way, i): Junction =>
    {
        const distance = (corners[corner] ?? 0) - waiting;
        const before = ways[i]?.back.path ?? [];
        const at = way.from.at;
        const turn = wrap(headingOf(at, along(way.path, signGap)) - headingOf(along(before, signGap), at));
        corner += way.path.length - 1;
        return { distance, at, call: Math.abs(turn) < 0.5 ? "straight" : turn > 0 ? "left" : "right" };
    });
    const length = (junctions.at(-1)?.distance ?? 0) + homeStretch;

    const clear = (x: number, z: number): boolean =>
    {
        const { distance, halfWidth } = terrain.roadAt(x, z);
        return distance <= halfWidth + shoulder && terrain.shore(x, z) > 1;
    };
    const room = (x: number, z: number, dx: number, dz: number): number =>
    {
        let out = 0;
        while (out < widest && clear(x + dx * (out + 0.1), z + dz * (out + 0.1))) {out += 0.1;}
        return out;
    };
    const to = length + runOut;
    const spots: CourseSpot[] = [];
    for (let i = 0; i <= Math.ceil(to + waiting); i++)
    {
        const distance = Math.min(i - waiting, to);
        const { x, z, yaw, curvature } = place(distance);
        const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)];
        const [behind, ahead] = [place(Math.max(-waiting, distance - 10)), place(distance + 10)];
        const run = distance + 10 - Math.max(-waiting, distance - 10);
        spots.push({
            distance, x, z, yaw, curvature,
            grade: (terrain.height(ahead.x, ahead.z) - terrain.height(behind.x, behind.z)) / run,
            left: room(x, z, -rx, -rz),
            right: room(x, z, rx, rz),
            pace: Math.min(openPace, Math.sqrt(grip / Math.max(1e-6, Math.abs(curvature)))),
        });
    }
    // Keep the pace of a bend until the sled is through it, and slow down in time for what comes.
    const bends = spots.map(({ pace }) => pace);
    for (const [i, spot] of spots.entries()) {spot.pace = Math.min(...bends.slice(Math.max(0, i - teamLength), i + 1));}
    for (let i = spots.length - 2; i >= 0; i--)
    {
        const [here, next] = [spots[i], spots[i + 1]];
        if (here && next) {here.pace = Math.min(here.pace, Math.sqrt(next.pace ** 2 + 2 * braking * (next.distance - here.distance)));}
    }

    const at = (distance: number): CourseSpot =>
    {
        const held = Math.max(-waiting, Math.min(to, distance));
        const i = Math.min(spots.length - 2, Math.floor(held + waiting));
        const [a, b] = [spots[i], spots[i + 1]];
        if (!a || !b) {throw new Error("The race course has no spots.");}
        const t = (held - a.distance) / (b.distance - a.distance);
        const mix = (key: "grade" | "left" | "right" | "pace"): number => a[key] + (b[key] - a[key]) * t;
        return { distance: held, ...place(held), grade: mix("grade"), left: mix("left"), right: mix("right"), pace: mix("pace") };
    };

    const sign = (kind: CourseSign["kind"], distance: number, side: CourseSign["side"], read = readFrom, left?: number): CourseSign =>
    {
        const { x, z, yaw } = at(distance);
        const { halfWidth } = terrain.roadAt(x, z);
        const out = (side === "right" ? 1 : -1) * (halfWidth + signOffset);
        const [sx, sz] = [x + Math.cos(yaw) * out, z - Math.sin(yaw) * out];
        const reader = at(distance - read);
        return { kind, distance, side, x: sx, z: sz, yaw: headingOf([sx, sz], [reader.x, reader.z]), ...left === undefined ? {} : { left } };
    };
    const [turnIn, turnOut] = junctions;
    if (!turnIn || !turnOut) {throw new Error("The race course needs its junctions.");}
    const bend = tightestBend(spots.filter(({ distance }) => distance > turnIn.distance + 2 * signGap && distance < turnOut.distance - 2 * signGap));
    const signs = [
        sign("lesson", lessonGap, "right", lessonGap),
        ...junctions.flatMap(({ distance, call }) => call === "straight" ? [sign("straight", distance - signGap, "right")] :
            [sign("turn", distance - signGap, call), sign("straight", distance + signGap, call === "right" ? "left" : "right", readAfterTurn)]),
        sign("caution", bend.distance - cautionGap, bend.side),
        sign("distance", length - finalStretch, "right", readFrom, finalStretch),
    ].sort((a, b) => a.distance - b.distance);
    const splits = junctions.filter(({ call }) => call !== "straight").map(({ distance }) => distance + signGap);
    return { length, from: -waiting, to, ways, junctions, signs, splits, spots, at };
}

/** Where the road turns most within 30 m, and the side it turns to. */
function tightestBend(spots: readonly CourseSpot[]): { distance: number; side: CourseSign["side"] }
{
    const reach = 15;
    let most = 0;
    let bend: { distance: number; side: CourseSign["side"] } = { distance: 0, side: "right" };
    for (let i = reach; i + reach < spots.length; i++)
    {
        const [before, here, after] = [spots[i - reach], spots[i], spots[i + reach]];
        if (!before || !here || !after) {continue;}
        const turn = wrap(after.yaw - before.yaw);
        if (Math.abs(turn) <= most) {continue;}
        most = Math.abs(turn);
        bend = { distance: here.distance, side: turn > 0 ? "left" : "right" };
    }
    return bend;
}
