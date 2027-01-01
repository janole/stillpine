import type { VehicleStep } from "./driving.ts";
import { vehicles } from "./vehicle.ts";

// What passed over the ground, whatever the ground is: a bounded list of marks, oldest first, each a
// stretch a tyre rolled or the print of something that came down. The list knows nothing of snow or
// soil. A surface that keeps marks owns a list, decides when contacts reach it and how fast it
// heals, and looks the marks up through trace-map.ts. Snow is the first (snow-tracks.ts); soil or
// moss would be another list with a pace of its own. Kept for the visit. Pure, for the Node tests.

/** What can leave a mark. `half` is half the width and `length` the length of a print, which a roller brings along itself; `depth` how far it sinks for its weight, from 0 to 1. */
export const traceShapes = {
    tyre: { kind: 0, half: 0, length: 0, depth: 0.75 },
    /** Where a tyre came down, started or turned back. */
    tyrePatch: { kind: 1, half: 0, length: 0.26, depth: 0.75 },
    boot: { kind: 2, half: 0.057, length: 0.31, depth: 0.75 },
} as const;
export type Roller = { [Name in keyof typeof traceShapes]: typeof traceShapes[Name]["length"] extends 0 ? Name : never }[keyof typeof traceShapes];
export type Printed = Exclude<keyof typeof traceShapes, Roller>;

/** A mark as numbers: both ends, the vectors to the right at each, half width, length, metres rolled before it or the side of a foot, kind, depth, scuff, and the healing at its birth. */
export const traceSize = 16;
/** Marks kept. They cover about two kilometres of road. */
export const mostTraces = 8192;

/** A foot coming down: the heel, the way the toes point as a yaw, and 1 for the right foot or -1 for the left. */
export interface Footfall
{
    x: number;
    z: number;
    yaw: number;
    side: 1 | -1;
}

/** Something rolling or sliding over the ground. */
export interface Rolling
{
    x: number;
    z: number;
    /** The level direction it moves in, as a unit vector. */
    dx: number;
    dz: number;
    /** Half the width of its mark. */
    half: number;
    /** From 0 to 1, how much it tears the ground up, as a spinning or locked tyre does. */
    scuff?: number;
}

// Shorter moves are left for later, so slow contacts add no slivers.
const shortest = 0.05;
// Straight stretches grow up to this, and bends are cut into pieces that turn by less than `bend`.
const longest = 1.5;
const bend = Math.cos(0.045);
// Anything further turned back or was lifted and set down.
const turned = Math.cos(1);
const farthest = 2;
/** Metres a wheel can skip over a bump and still drag through what lies there. */
const skipped = 0.6;

interface Open extends Required<Rolling>
{
    index: number;
    /** The direction at the start of the open stretch. */
    fromX: number;
    fromZ: number;
    /** Metres rolled up to its start. */
    rolled: number;
}

/** Starts an empty list of at most `most` marks. */
export function createTraces(most = mostTraces)
{
    // Twice the room, so the list slides back only now and then and stays in order.
    const marks = new Float32Array(2 * most * traceSize);
    const rolling = new Map<string, Open>();
    let count = 0;
    let healed = 0;
    let version = 0;
    /** The first mark changed since the drawing side last asked. */
    let dirty = 0;

    const room = (): number =>
    {
        if (count === 2 * most)
        {
            marks.copyWithin(0, most * traceSize);
            count = most;
            dirty = 0;
            for (const [key, open] of rolling)
            {
                open.index -= most;
                if (open.index < 0) {rolling.delete(key);}
            }
        }
        return count++;
    };
    const write = (index: number, values: readonly number[]): void =>
    {
        marks.set(values, index * traceSize);
        dirty = Math.min(dirty, index);
        version++;
    };
    const print = (shape: Printed, x: number, z: number, dx: number, dz: number, half = traceShapes[shape].half as number, side = 0, scuff = 0): void =>
    {
        const { kind, length, depth } = traceShapes[shape];
        write(room(), [x, z, x + dx * length, z + dz * length, -dz, dx, -dz, dx, half, length, side, kind, depth, scuff, healed, 0]);
    };
    const open = (key: string, shape: Roller, at: Required<Rolling>, rolled: number): Open =>
    {
        const { kind, depth } = traceShapes[shape];
        const begun = { ...at, fromX: at.dx, fromZ: at.dz, rolled, index: room() };
        write(begun.index, [at.x, at.z, at.x, at.z, -at.dz, at.dx, -at.dz, at.dx, at.half, 0, rolled, kind, depth, at.scuff, healed, 0]);
        rolling.set(key, begun);
        return begun;
    };

    return {
        most,
        marks,
        count: () => count,
        /** Changes with every mark, and with anything else that changes how they look. */
        version: () => version,
        /** How much healing there has been. A mark is gone once this has grown by 1 since its birth. */
        healed: () => healed,
        /** The first mark that changed since this was last called. */
        takeDirty: () =>
        {
            const first = dirty;
            dirty = count;
            return first;
        },
        /** Leaves the print of a boot with its heel at a place. */
        step: ({ x, z, yaw, side }: Footfall) => { print("boot", x, z, -Math.sin(yaw), -Math.cos(yaw), traceShapes.boot.half, side); },
        /** Takes the mark of whatever `key` names on to where it is now. The stretches join without a gap. */
        roll: (key: string, shape: Roller, { scuff = 0, ...at }: Rolling): void =>
        {
            const now = { ...at, scuff };
            let run = rolling.get(key);
            const moved = run ? Math.hypot(now.x - run.x, now.z - run.z) : 0;
            if (!run || moved > farthest || moved >= shortest && now.dx * run.dx + now.dz * run.dz < turned)
            {
                const { length } = traceShapes.tyrePatch;
                print("tyrePatch", now.x - now.dx * length / 2, now.z - now.dz * length / 2, now.dx, now.dz, now.half, 0, scuff);
                open(key, shape, now, 0);
                return;
            }
            // A tyre spinning on the spot digs without getting anywhere.
            const start = run.index * traceSize;
            if (moved < shortest)
            {
                const torn = marks[start + 13] ?? 0;
                if (scuff > torn + 0.05) {write(run.index, [...marks.subarray(start, start + 13), scuff, healed, 0]);}
                return;
            }
            const length = Math.hypot(run.x - (marks[start] ?? 0), run.z - (marks[start + 1] ?? 0));
            const straight = now.dx * run.fromX + now.dz * run.fromZ > bend;
            const alike = length < 0.25 || Math.abs(scuff - run.scuff) < 0.2 && Math.abs(now.half - run.half) < 0.03;
            if (length > 0 && (!straight || !alike || length + moved > longest)) {run = open(key, shape, { ...run, half: now.half, scuff }, run.rolled + length);}
            const from = run.index * traceSize;
            const [x = 0, z = 0] = marks.subarray(from);
            marks.set([now.x, now.z], from + 2);
            marks.set([-now.dz, now.dx], from + 6);
            marks[from + 9] = Math.hypot(now.x - x, now.z - z);
            marks[from + 14] = healed;
            dirty = Math.min(dirty, run.index);
            version++;
            Object.assign(run, { x: now.x, z: now.z, dx: now.dx, dz: now.dz });
        },
        /** Ends a stretch, as when a tyre leaves the ground. */
        lift: (key: string) => { rolling.delete(key); },
        /** Fills all marks by a share of their depth. */
        heal: (share: number) =>
        {
            if (!count || share <= 0) {return;}
            healed += share;
            version++;
        },
        /** Forgets every mark. */
        clear: () =>
        {
            rolling.clear();
            if (!count) {return;}
            count = healed = dirty = 0;
            version++;
        },
    };
}
export type Traces = ReturnType<typeof createTraces>;

/** Feeds a list from a vehicle's physics steps. */
export function wheelTraces(traces: Pick<Traces, "roll" | "lift">): (step: Pick<VehicleStep, "read" | "run">) => void
{
    let last: number | undefined;
    const torn = new Map<string, number>();
    const aloft = new Set<string>();
    const touched = new Map<string, { x: number; z: number }>();
    return ({ read, run }) =>
    {
        const { kind, wheels } = read();
        const half = vehicles[kind].tyreWidth / 2;
        for (const { label, tread } of wheels)
        {
            if (!tread)
            {
                aloft.add(label);
                continue;
            }
            const { x, z, ax, az, road, speed, drift } = tread;
            const left = touched.get(label);
            if (run !== last || aloft.has(label) && left && Math.hypot(x - left.x, z - left.z) > skipped)
            {
                traces.lift(label);
                torn.delete(label);
            }
            aloft.delete(label);
            touched.set(label, { x, z });
            const pace = Math.hypot(road, drift);
            const slip = Math.hypot(speed - road, drift);
            if (pace < 0.05 && slip < 0.5) {continue;}
            // A tyre's slip trembles from step to step, which would cut its mark to pieces.
            const tears = Math.min(1, Math.max(0, slip - 0.6) / 4);
            const scuff = (torn.get(label) ?? 0) * 0.85 + tears * 0.15;
            torn.set(label, scuff);
            // Along its motion, or the way the tread turns while that gets it nowhere.
            const [ahead, aside] = pace < 0.05 ? [Math.sign(speed) || 1, 0] : [road / pace, drift / pace];
            traces.roll(label, "tyre", {
                x, z,
                dx: ax * ahead - az * aside,
                dz: az * ahead + ax * aside,
                // A tyre sliding sideways marks the length of its contact.
                half: half + 0.05 * Math.abs(aside),
                scuff,
            });
        }
        last = run;
    };
}
