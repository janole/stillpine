import type { RaceCourse } from "./race-course.ts";

// The ground as the race has it. Some of the roads under the course are washboard, whose ripples
// would shake the sled like a gallop, so the packed snow fills them. The hills and dips stay.
// The cameras that fly along take a line that leaves out those, too. Pure.

type Height = (x: number, z: number) => number;

/** Metres from one ripple of a washboard road to the next. An average over just that far leaves nothing of them and keeps the slope. */
const ripple = 1.6;
const samples = 4;
/** Metres from the course's middle line within which the snow is groomed. */
const reach = 5;
const cell = 8;

/** The ground with the ripples along the course filled. Elsewhere it is as it was. */
export function groomed(course: Pick<RaceCourse, "at" | "spots">, height: Height): Height
{
    const cells = new Map<string, RaceCourse["spots"][number][]>();
    for (const spot of course.spots)
    {
        const key = `${String(Math.floor(spot.x / cell))},${String(Math.floor(spot.z / cell))}`;
        const some = cells.get(key);
        if (some) {some.push(spot);}
        else {cells.set(key, [spot]);}
    }
    /** Which way the course goes beside a place, if it is near. */
    const heading = (x: number, z: number): number | undefined =>
    {
        const [i, j] = [Math.floor(x / cell), Math.floor(z / cell)];
        let near: RaceCourse["spots"][number] | undefined;
        let least: number = reach;
        for (let di = -1; di <= 1; di++)
        {
            for (let dj = -1; dj <= 1; dj++)
            {
                for (const spot of cells.get(`${String(i + di)},${String(j + dj)}`) ?? [])
                {
                    const away = Math.hypot(spot.x - x, spot.z - z);
                    if (away < least) {[near, least] = [spot, away];}
                }
            }
        }
        return near && course.at(near.distance - (x - near.x) * Math.sin(near.yaw) - (z - near.z) * Math.cos(near.yaw)).yaw;
    };
    return (x, z) =>
    {
        const yaw = heading(x, z);
        if (yaw === undefined) {return height(x, z);}
        let sum = 0;
        for (let i = 0; i <= samples; i++)
        {
            const along = (i / samples - 0.5) * ripple;
            sum += height(x - Math.sin(yaw) * along, z - Math.cos(yaw) * along) * (i % samples ? 1 : 0.5);
        }
        return sum / samples;
    };
}

/** Metres to either side that the flight line averages over, twice. */
const span = 9;

/** The height of the ground along the course as a camera flying over it takes it: hills, but no bumps. */
export function flightLine(course: Pick<RaceCourse, "at" | "from" | "to">, height: Height): (distance: number) => number
{
    const from = course.from - 2 * span;
    let line = Array.from({ length: Math.ceil(course.to - from) + 2 * span + 1 }, (_, i) =>
    {
        const { x, z } = course.at(from + i);
        return height(x, z);
    });
    for (let round = 0; round < 2; round++)
    {
        const rough = line;
        line = rough.map((_, i) =>
        {
            // Narrower towards the ends, so that it stays centred.
            const wide = Math.min(span, i, rough.length - 1 - i);
            let sum = 0;
            for (let j = i - wide; j <= i + wide; j++) {sum += rough[j] ?? 0;}
            return sum / (2 * wide + 1);
        });
    }
    return distance =>
    {
        const at = Math.max(0, Math.min(line.length - 1, distance - from));
        const i = Math.min(line.length - 2, Math.floor(at));
        const [a, b] = [line[i] ?? 0, line[i + 1] ?? 0];
        return a + (b - a) * (at - i);
    };
}
