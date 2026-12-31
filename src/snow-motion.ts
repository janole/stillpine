import { createRandom } from "./noise.ts";

// How snowflakes move, as plain numbers for the shader in snow.ts. As with the rain, the flakes fill
// a box that repeats through the world and keep their place in it for good. Whatever repeats does so
// a whole number of times in one `cycle`, so the clock can wrap without a jump. Pure, for the Node tests.

/** The repeating box in metres, its middle `lift` above the eye. */
export const snowBox = { width: 30, height: 15, lift: 1.5 } as const;
/** Flakes in the box in the heaviest snowfall, and the seconds after which they are all back where they began. */
export const mostFlakes = 120000;
export const snowCycle = 600;
/** Every flake follows the breeze at a whole number of these parts of its speed. */
export const driftParts = 8;

/** Slowest and fastest fall in m/s: a single crystal and a heavy clump. */
const fall = { slow: 0.6, fast: 1.5 } as const;
const drift = { least: 5, most: 10 } as const;
/** Seconds of one flutter from side to side. */
const flutter = { quick: 2.2, slow: 5 } as const;

/** How many flakes an intensity draws. The finest come first, so more snow only adds. */
export function flakeCount(intensity: number): number
{
    return Math.round(mostFlakes * Math.max(0, Math.min(1, intensity)));
}

/**
 * Two groups of four numbers per flake. `places`: its place in the box from 0 to 1, and how many
 * boxes it falls in a cycle. `looks`: its size from 0 to 1, the parts of the breeze it follows, a
 * number of its own from 0 to 1, and how often it flutters in a cycle.
 */
export function snowFlakes(seed: number): { places: Float32Array; looks: Float32Array }
{
    const random = createRandom(seed + 4421);
    const places = new Float32Array(mostFlakes * 4);
    const looks = new Float32Array(mostFlakes * 4);
    const between = (from: number, to: number, share: number): number => from + (to - from) * share;
    for (let i = 0; i < mostFlakes; i++)
    {
        // Clumps are rare at every intensity, and rarer in light snow.
        const size = Math.min(1, random() ** 1.6 * (0.55 + 0.6 * i / mostFlakes));
        const speed = between(fall.slow, fall.fast, Math.min(1, 0.65 * size + 0.35 * random()));
        places.set([random(), random(), random(), Math.round(speed * snowCycle / snowBox.height)], i * 4);
        looks.set([size, Math.round(between(drift.least, drift.most, random())), random(), Math.round(snowCycle / between(flutter.quick, flutter.slow, random()))], i * 4);
    }
    return { places, looks };
}
