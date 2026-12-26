import { createRandom } from "./noise.ts";

// How rain moves, as plain numbers for the shader in rain.ts. The drops fill a box that repeats
// through the world, and each has its place in it for good: moving the eye only changes which copy
// is drawn. Every fall speed fits a whole number of boxes into one `cycle`, so the clock can wrap
// without a jump and a long session loses no precision. Pure, for the Node tests.

/** The repeating box in metres: a drop leaves the picture within half its width. */
export const box = { width: 30, height: 17, lift: 2.5 } as const;
/** Drops in the box in a full downpour, and the seconds after which they are all back where they began. */
export const mostDrops = 60000;
export const cycle = 60;
/** Seconds of movement one streak shows, as a shutter would. */
export const exposure = 1 / 36;

/** Slowest and fastest fall in m/s: a fine drizzle and a heavy drop. */
const fall = { slow: 3, fast: 9 } as const;

/** How many drops an intensity draws. The finest come first, so drizzle is sparse and slow, and more rain only adds. */
export function dropCount(intensity: number): number
{
    return Math.round(mostDrops * Math.max(0, Math.min(1, intensity)) ** 1.25);
}

/** Each drop's place in the box from 0 to 1, and how many boxes it falls in a cycle. */
export function rainDrops(seed: number): Float32Array
{
    const random = createRandom(seed + 9176);
    const drops = new Float32Array(mostDrops * 4);
    for (let i = 0; i < mostDrops; i++)
    {
        // Coarser drops join as the rain grows, with some spread at every intensity.
        const size = Math.min(1, Math.max(0, Math.sqrt(i / mostDrops) + 0.35 * (random() - 0.5)));
        const speed = fall.slow + (fall.fast - fall.slow) * size;
        drops.set([random(), random(), random(), Math.round(speed * cycle / box.height)], i * 4);
    }
    return drops;
}

/** The size of a drop from 0 to 1, from the boxes it falls in a cycle. */
export const boxesPerCycle = { slow: fall.slow * cycle / box.height, fast: fall.fast * cycle / box.height } as const;

type Vec3 = readonly [number, number, number];
const still: Vec3 = [0, 0, 0];

/**
 * Follows the eye and says how fast it moves in m/s. A jump, such as a reset or a named view, is not
 * movement. While the clock stands still the last speed holds, so a paused frame keeps its streaks;
 * `known` gives the speed where none was seen yet, as in a link that opens paused at the wheel.
 */
export function eyeMotion(): (eye: Vec3, time: number, known?: Vec3) => Vec3
{
    let last: { eye: Vec3; time: number } | undefined;
    let velocity = still;
    return (eye, time, known = still) =>
    {
        const step = last ? time - last.time : 0;
        const moved = last ? Math.hypot(eye[0] - last.eye[0], eye[1] - last.eye[1], eye[2] - last.eye[2]) : Infinity;
        if (last && step > 0 && step < 0.25 && moved < 70 * step)
        {
            const { eye: from } = last;
            velocity = [(eye[0] - from[0]) / step, (eye[1] - from[1]) / step, (eye[2] - from[2]) / step];
        }
        else if (step !== 0 || moved > 0) {velocity = known;}
        last = { eye, time };
        return velocity;
    };
}
