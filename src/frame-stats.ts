// What a run of frame intervals says about how smooth it was. The intervals are the time between
// delivered frames, so the display's refresh rate limits them from below; they are not GPU times.
// Pure, for the Node tests.

/** Frame intervals in milliseconds, unrounded. */
export interface FrameTimes
{
    frames: number;
    /** The sum of all intervals. */
    elapsedMs: number;
    averageFps: number;
    medianMs: number;
    p95Ms: number;
    worstMs: number;
    /** Shares from 0 to 1 of the intervals longer than 33.3 and 50 ms. */
    over33: number;
    over50: number;
}

/** Sums up the intervals between frames, in any order; without any, all but the counts are NaN. */
export function frameStats(intervals: readonly number[]): FrameTimes
{
    const times = [...intervals].sort((a, b) => a - b);
    const frames = times.length;
    const elapsedMs = times.reduce((sum, ms) => sum + ms, 0);
    const at = (q: number): number => times[Math.min(frames - 1, Math.floor(q * frames))] ?? Number.NaN;
    const over = (limit: number): number => times.filter(ms => ms > limit).length / frames;
    return { frames, elapsedMs, averageFps: frames * 1000 / elapsedMs, medianMs: at(0.5), p95Ms: at(0.95), worstMs: times.at(-1) ?? Number.NaN, over33: over(33.3), over50: over(50) };
}
