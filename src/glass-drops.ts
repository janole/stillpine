import type { Random } from "./noise.ts";
import { createRandom } from "./noise.ts";
import { passes, wiperBlade, wiperPivots } from "./wipers.ts";

// Rain on one pane of the 4×4. Every drop is simulated: it lands, grows by those that fall on it,
// and once heavy enough runs, takes up what is in its way and leaves a trail of beads that dry. A
// shader working from cells alone can neither merge drops nor push them aside, and a simulated
// texture costs a pass and blurs close to the eye; a few thousand drops cost neither. Speed slows
// the running drops and then blows them up the glass and outwards. A pane that has wipers loses
// what they pass over: some stays as a film of fine beads, the rest gathers where the blades turn.
// Lengths are metres on the pane, from its middle or in the car's own frame. Pure, for the Node tests.

/** One pane: its edges, whether wipers sweep it, how much rain it catches beside the windscreen, and where the air pushes. */
export interface Pane
{
    left: number;
    right: number;
    bottom: number;
    top: number;
    wiped: boolean;
    catches: number;
    /** How far the left edge leans in at the top. */
    lean: number;
    /** The push of the air at an x, across and up, at the speed where it carries a drop's weight on the windscreen. */
    air: (x: number) => readonly [across: number, up: number];
}

/** What happens to the pane during a step. */
export interface PaneWeather
{
    /** How hard it rains, from 0 to 1. */
    rain: number;
    /** The car's speed in m/s. */
    speed: number;
    /** The angles the blades turn between. */
    blades?: { from: number; to: number };
}

/** The numbers kept per drop, in this order. `dries` is in metres of radius a second. */
const fields = 9;
const at = { x: 0, y: 1, radius: 2, dx: 3, dy: 4, pace: 5, seed: 6, trail: 7, dries: 8 } as const;

/** Drops landing on a square metre in a second of downpour, for a parked car. */
const landing = 1100;
/** Radius from which a drop runs down a parked car's glass, and the largest it can grow to. */
const runs = 0.0036;
const largest = 0.0062;
const smallest = 0.00032;
/** The speed in m/s at which the air carries a drop's weight on the windscreen. */
const carries = 10;
const fastest = 0.55;
const drying = { still: 0.00003, trail: 0.00022, film: 0.0005 } as const;
const cell = 0.0115;

/** Seconds of rain that a glass shows when first seen: longer changes little. */
export const glassSettling = 6;

/** Drops on a pane, at most `capacity` of them, the same for a seed and the same steps. */
export function createDrops(pane: Pane, seed: number, capacity: number)
{
    const data = new Float32Array(capacity * fields);
    const columns = Math.ceil((pane.right - pane.left) / cell) + 2;
    const rows = Math.ceil((pane.top - pane.bottom) / cell) + 2;
    const area = (pane.right - pane.left) * (pane.top - pane.bottom);
    // Chains of drops per cell, rebuilt at every step.
    const first = new Int32Array(columns * rows);
    const next = new Int32Array(capacity);
    let random: Random = createRandom(seed);
    let count = 0;
    let due = 0;
    let gathered = 0;
    const get = (i: number, field: number): number => data[i * fields + field] ?? 0;
    const set = (i: number, field: number, value: number): void => { data[i * fields + field] = value; };
    const column = (x: number): number => Math.max(0, Math.min(columns - 1, Math.floor((x - pane.left) / cell) + 1));
    const row = (y: number): number => Math.max(0, Math.min(rows - 1, Math.floor((y - pane.bottom) / cell) + 1));
    const link = (i: number): void =>
    {
        const home = row(get(i, at.y)) * columns + column(get(i, at.x));
        next[i] = first[home] ?? -1;
        first[home] = i;
    };
    const inside = (x: number, y: number): boolean =>
        x > pane.left + pane.lean * (y - pane.bottom) / (pane.top - pane.bottom) && x < pane.right && y > pane.bottom && y < pane.top;
    /** Another living drop that one of this radius would touch here. */
    const touching = (x: number, y: number, radius: number, self = -1): number =>
    {
        const [atX, atY] = [column(x), row(y)];
        for (let r = Math.max(0, atY - 1); r <= Math.min(rows - 1, atY + 1); r++)
        {
            for (let c = Math.max(0, atX - 1); c <= Math.min(columns - 1, atX + 1); c++)
            {
                for (let i = first[r * columns + c] ?? -1; i >= 0; i = next[i] ?? -1)
                {
                    const other = get(i, at.radius);
                    if (i === self || other === 0) {continue;}
                    const reach = 0.85 * (radius + other);
                    if ((get(i, at.x) - x) ** 2 + (get(i, at.y) - y) ** 2 < reach * reach) {return i;}
                }
            }
        }
        return -1;
    };
    const joined = (a: number, b: number): number => Math.min(largest, Math.cbrt(a ** 3 + b ** 3));
    const land = (x: number, y: number, radius: number, dries: number, merges = true): void =>
    {
        if (!inside(x, y)) {return;}
        const met = merges ? touching(x, y, radius) : -1;
        if (met >= 0)
        {
            set(met, at.radius, joined(get(met, at.radius), radius));
            set(met, at.dries, Math.min(dries, get(met, at.dries)));
            return;
        }
        if (count === capacity) {return;}
        data.set([x, y, radius, 0, -1, 0, random(), 0.004 + 0.005 * random(), dries], count * fields);
        link(count++);
    };
    /** Drops the empty ones and chains the rest by cell. */
    const tidy = (): void =>
    {
        first.fill(-1);
        for (let i = 0; i < count;)
        {
            if (get(i, at.radius) >= smallest)
            {
                link(i++);
                continue;
            }
            count--;
            data.copyWithin(i * fields, count * fields, (count + 1) * fields);
        }
    };
    const run = (i: number, seconds: number, push: number): void =>
    {
        const [x, y, radius] = [get(i, at.x), get(i, at.y), get(i, at.radius)];
        const [across, up] = pane.air(x);
        const [forceX, forceY] = [across * push, up * push - 1];
        const force = Math.hypot(forceX, forceY);
        const seedOf = get(i, at.seed);
        // Each finds its own hold on the glass, and lets go later than it stops.
        const hold = runs * (0.88 + 0.24 * seedOf) * (get(i, at.pace) > 0.004 ? 0.86 : 1);
        const goal = Math.min(fastest, Math.max(0, (radius / hold) ** 2 * force - 1) * 0.3);
        const pace = get(i, at.pace) + (goal - get(i, at.pace)) * Math.min(1, seconds * 9);
        set(i, at.pace, pace < 0.001 && goal === 0 ? 0 : pace);
        if (pace < 0.001) {return;}
        // It wanders as the glass lets it, by a turn that changes every centimetre or two.
        const turn = 0.75 * Math.sin(seedOf * 40 + y * 210 + x * 90) * Math.sin(seedOf * 17 + y * 67);
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const [dx, dy] = [(forceX * c - forceY * s) / force, (forceX * s + forceY * c) / force];
        const ease = Math.min(1, seconds * 14);
        set(i, at.dx, get(i, at.dx) + (dx - get(i, at.dx)) * ease);
        set(i, at.dy, get(i, at.dy) + (dy - get(i, at.dy)) * ease);
        const [toX, toY] = [x + dx * pace * seconds, y + dy * pace * seconds];
        set(i, at.x, toX);
        set(i, at.y, toY);
        if (!inside(toX, toY))
        {
            set(i, at.radius, 0);
            return;
        }
        let grown = radius;
        const met = touching(toX, toY, radius, i);
        // The other one may be running, too. The larger goes on.
        if (met >= 0 && get(met, at.radius) <= radius)
        {
            grown = joined(radius, get(met, at.radius));
            set(met, at.radius, 0);
        }
        const left = get(i, at.trail) - pace * seconds;
        set(i, at.trail, left);
        if (left <= 0)
        {
            set(i, at.trail, 0.005 + 0.009 * random());
            const bead = grown * (0.2 + 0.2 * random());
            grown = Math.cbrt(grown ** 3 - bead ** 3);
            land(x - dx * grown * 1.7 + (random() - 0.5) * grown * 0.6, y - dy * grown * 1.7, bead, drying.trail, false);
        }
        set(i, at.radius, grown);
    };
    const wipe = (from: number, to: number, wet: number): void =>
    {
        for (let i = 0; i < count; i++)
        {
            const radius = get(i, at.radius);
            if (radius === 0 || !passes(get(i, at.x), get(i, at.y), from, to)) {continue;}
            gathered += radius ** 3;
            set(i, at.radius, 0);
        }
        const { from: near, to: far, foot } = wiperBlade;
        const turned = Math.abs(to - from);
        const place = (angle: number, reach: number, radius: number, dries: number): void =>
        {
            for (const pivot of wiperPivots) {land(pivot + Math.cos(angle) * reach, foot + Math.sin(angle) * reach, radius, dries);}
        };
        const often = (rate: number): number => Math.floor(rate + random());
        // The film breaks into beads, and some water squeezes out past the tip.
        for (let n = often(turned * 90 * wet); n > 0; n--)
        {
            place(from + (to - from) * random(), Math.sqrt(near ** 2 + (far ** 2 - near ** 2) * random()), 0.0004 + 0.0003 * random(), drying.film);
        }
        for (let n = often(turned * 11 * wet); n > 0; n--) {place(from + (to - from) * random(), far + 0.002 + 0.007 * random(), 0.001 + 0.0014 * random(), drying.still);}
    };
    /** Leaves what the blades pushed as a line where they turn back. */
    const turnBack = (angle: number, outwards: number): void =>
    {
        const size = Math.min(0.0032, Math.cbrt(0.3 * gathered / 30));
        gathered = 0;
        if (size < 2 * smallest) {return;}
        const { from: near, to: far, foot } = wiperBlade;
        for (const pivot of wiperPivots)
        {
            for (let i = 0; i < 15; i++)
            {
                const reach = near + (far - near) * (i + random()) / 15;
                const beyond = angle + outwards * (0.0035 + 0.003 * random()) / reach;
                land(pivot + Math.cos(beyond) * reach, foot + Math.sin(beyond) * reach, size * (0.6 + 0.6 * random()), drying.still);
            }
        }
    };
    let turning = 0;
    const advance = (seconds: number, { rain, speed, blades }: PaneWeather): void =>
    {
        const push = (speed / carries) ** 2;
        // Driving into the rain catches more of it, up to a point.
        due += seconds * landing * area * pane.catches * rain * (1 + Math.min(1.2, Math.abs(speed) / 14));
        const coarse = 0.8 + 0.4 * rain;
        for (; due >= 1; due--)
        {
            const radius = (0.0008 + 0.0026 * random() ** 2.6) * coarse;
            land(pane.left + (pane.right - pane.left) * random(), pane.bottom + (pane.top - pane.bottom) * random(), radius, drying.still);
        }
        const airing = 1 + Math.abs(speed) / 8;
        const before = count;
        for (let i = 0; i < before; i++)
        {
            const radius = get(i, at.radius);
            if (radius === 0) {continue;}
            run(i, seconds, push);
            const dries = get(i, at.dries);
            // In the rain the air is too damp for more than beads to dry.
            if (rain === 0 || dries > drying.still) {set(i, at.radius, Math.max(0, get(i, at.radius) - dries * airing * seconds));}
        }
        if (pane.wiped && blades && blades.from !== blades.to)
        {
            const way = Math.sign(blades.to - blades.from);
            if (turning !== 0 && way !== turning) {turnBack(blades.from, turning);}
            turning = way;
            wipe(blades.from, blades.to, Math.min(1, count / 500));
        }
        tidy();
    };
    const clear = (): void =>
    {
        count = 0;
        due = 0;
        gathered = 0;
        turning = 0;
        random = createRandom(seed);
        first.fill(-1);
    };
    clear();
    return {
        advance,
        clear,
        count: (): number => count,
        /** How many are running now. */
        running: (): number =>
        {
            let total = 0;
            for (let i = 0; i < count; i++) {if (get(i, at.pace) > 0) {total++;}}
            return total;
        },
        /** Puts down one drop, for the tests. */
        land: (x: number, y: number, radius: number): void => { land(x, y, radius, drying.still); },
        /** Fills x, y, radius and seed, and direction and pace, for the shader. */
        write: (places: Float32Array, motions: Float32Array): void =>
        {
            for (let i = 0; i < count; i++)
            {
                const [from, to] = [i * fields, i * 4];
                places[to] = data[from + at.x] ?? 0;
                places[to + 1] = data[from + at.y] ?? 0;
                places[to + 2] = data[from + at.radius] ?? 0;
                places[to + 3] = data[from + at.seed] ?? 0;
                motions[to] = data[from + at.dx] ?? 0;
                motions[to + 1] = data[from + at.dy] ?? 0;
                motions[to + 2] = data[from + at.pace] ?? 0;
            }
        },
    };
}

export type Drops = ReturnType<typeof createDrops>;
