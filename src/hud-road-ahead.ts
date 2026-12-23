import type { Grade } from "./bends.ts";
import type { HudPart } from "./hud-part.ts";
import type { Pen } from "./hud-pen.ts";
import type { Look } from "./looks.ts";
import { createRoadFollower, viewLength } from "./road-ahead.ts";
import type { Point } from "./road-graph.ts";

// The next stretch of road at the top centre of the chase view: its shape as a line that turns with
// the vehicle, the side roads, and the next bend's corner number (1 tight, 6 nearly straight),
// direction and distance. Away from the roads it fades out. Which road, and which bend, is worked
// out in road-ahead.ts.

/** The next bend; without a distance the vehicle is in it. */
export interface Call
{
    grade: Grade;
    right: boolean;
    metres?: number;
}

/** What the part shows, with places in HUD units. */
interface Reading
{
    call?: Call;
    line: Point[];
    /** How many points of the line lead up to the bend being called. */
    near: number;
    stubs: Point[][];
    grades: (readonly [grade: Grade, x: number, y: number])[];
}

/** Where the vehicle stands, and HUD units per metre. */
const here = { x: -78, y: 138 };
const scale = 128 / viewLength;
/** Where lines may go: beside the call, and inside the part's box. */
const frame = { left: -205, top: 8, right: 6, bottom: 200 };
/** How far the call stands to the side of the line. */
const beside = 74;
/** The arrow's total turn by grade, in radians. */
const arrowTurn: Record<Grade, number> = { 1: 2.5, 2: 2.1, 3: 1.7, 4: 1.35, 5: 1, 6: 0.7 };

/** The distance to print, in tens of metres: it holds its last figure until the distance is clearly past it. */
export function steadyMetres(shown: number | undefined, metres: number): number
{
    if (shown !== undefined && Math.abs(metres - shown) <= 6) {return shown;}
    return Math.max(10, Math.round(metres / 10) * 10);
}

const inFrame = ([x, y]: Point): boolean => x > frame.left && x < frame.right && y > frame.top && y < frame.bottom;

/** The points up to where they leave the frame. */
function framed(points: Point[]): Point[]
{
    const out = points.findIndex(point => !inFrame(point));
    return out < 0 ? points : points.slice(0, out);
}

const trace = (points: readonly Point[]) => (path: CanvasRenderingContext2D): void =>
{
    points.forEach(([x, y], i) =>
    {
        if (i) {path.lineTo(x, y);}
        else {path.moveTo(x, y);}
    });
};

function shape(pen: Pen, { line, near, stubs, grades }: Reading, look: Look): void
{
    const sign = look.bend === "sign";
    for (const stub of stubs) {pen.line(trace(stub), "ink", 2.5, { alpha: 0.55, glow: 0 });}
    if (line.length > 1) {pen.line(trace(line), "ink", sign ? 6 : 4);}
    if (near > 1) {pen.line(trace(line.slice(0, near)), "main", sign ? 7 : 5);}
    pen.fill(path => { path.arc(here.x, here.y, 7.5, 0, 2 * Math.PI); }, "ink");
    pen.fill(path => { path.arc(here.x, here.y, 5.5, 0, 2 * Math.PI); }, "warn");
    for (const [grade, x, y] of grades) {pen.text(String(grade), x, y + 7, 19, "ink", { strong: false });}
}

/** An arrow that turns further the tighter the bend, around x. */
const arrow = ({ grade, right }: Call, x: number) => (path: CanvasRenderingContext2D): void =>
{
    const side = right ? 1 : -1;
    const turn = side * arrowTurn[grade] / 9;
    let px = x - side * 14;
    let py = 84;
    let angle = -Math.PI / 2;
    path.moveTo(px, py);
    for (let i = 0; i < 12; i++)
    {
        px += 5 * Math.cos(angle);
        py += 5 * Math.sin(angle);
        path.lineTo(px, py);
        if (i > 2 && i < 11) {angle += turn;}
    }
    for (const barb of [2.5, -2.5])
    {
        path.moveTo(px, py);
        path.lineTo(px + 14 * Math.cos(angle + barb), py + 14 * Math.sin(angle + barb));
    }
};

function announce(pen: Pen, call: Call | undefined, x: number, look: Look): void
{
    if (!call)
    {
        pen.text("Straight on", x, 84, 24, "ink");
        return;
    }
    const side = call.right ? 28 : -28;
    if (look.bend === "sign")
    {
        pen.fill(path => { path.roundRect(x - 64, 24, 128, 74, 7); }, "plate");
        pen.fill(path => { path.roundRect(x - 60, 28, 120, 66, 4); }, "main");
        pen.line(arrow(call, x + side), "plate", 5, { glow: 0 });
        pen.text(String(call.grade), x - side, 82, 60, "plate", { edge: false });
    }
    else
    {
        pen.line(arrow(call, x + side), "main", 5);
        pen.text(String(call.grade), x - side, 84, 66, "ink", { glow: true });
    }
    pen.text(call.metres === undefined ? (call.right ? "Right now" : "Left now") : `${String(call.metres)} m`, x, 122, 24, "ink");
}

/** The road ahead and its next bend. */
export const roadAheadPart: HudPart = {
    name: "road-ahead",
    side: "centre",
    create: ({ terrain }) =>
    {
        const follower = createRoadFollower(terrain.links);
        let reading: Reading = { line: [], near: 0, stubs: [], grades: [] };
        return {
            origin: ({ width }) => [width / 2, 12],
            box: [-235, -25, 235, 305],
            read: ({ vehicle, minimal }) =>
            {
                if (!vehicle?.occupied || vehicle.camera !== "chase") {return undefined;}
                const { x, z, yaw } = vehicle;
                const ahead = follower.follow(x, z, yaw);
                if (!ahead) {return undefined;}
                const [bend, ...later] = ahead.bends;
                const { call: last } = reading;
                const same = bend && last?.grade === bend.grade && last.right === bend.right;
                const call = bend && {
                    grade: bend.grade,
                    right: bend.right,
                    ...(bend.start > 0 ? { metres: steadyMetres(same ? last.metres : undefined, bend.start) } : {}),
                };
                if (minimal)
                {
                    reading = { call, line: [], near: 0, stubs: [], grades: [] };
                    return JSON.stringify(call ?? "straight");
                }
                const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
                // Turned so the vehicle points up, in tenths of a unit so tiny changes don't redraw it.
                const tenth = (value: number): number => Math.round(value * 10) / 10;
                const spot = ([px, pz]: Point): Point =>
                {
                    const dx = (px - x) * scale;
                    const dz = (pz - z) * scale;
                    return [tenth(here.x + dx * c - dz * s), tenth(here.y + dx * s + dz * c)];
                };
                const line = framed(ahead.line.map(spot));
                reading = {
                    call,
                    line,
                    near: bend ? Math.max(2, Math.round(Math.min(bend.apex, viewLength) / 4) + 1) : 0,
                    stubs: ahead.stubs.map(stub => framed(stub.map(spot))).filter(stub => stub.length > 1),
                    grades: later.filter(({ apex }) => apex < (line.length - 1) * 4 - 8).map(({ grade, right, at, heading: [hx, hz] }) =>
                    {
                        const [px, py] = spot(at);
                        // On the outside of the bend.
                        const out = right ? 17 : -17;
                        return [grade, tenth(px + out * (hz * c + hx * s)), tenth(py + out * (hz * s - hx * c))] as const;
                    }),
                };
                return JSON.stringify(reading);
            },
            draw: (pen, { look, minimal }) =>
            {
                pen.shade(0, 70, 235, 0.52);
                if (!minimal) {shape(pen, reading, look);}
                announce(pen, reading.call, minimal ? 0 : beside, look);
            },
        };
    },
};
