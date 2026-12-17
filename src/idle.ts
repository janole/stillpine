// How often to draw while nobody is looking. A hidden tab already gets no animation frames, but a
// window left visible behind another app would otherwise keep the GPU at full tilt: once the page
// loses focus or is hidden it draws at 30 fps, which keeps the grass and the lake moving smoothly
// (their slowest waves take seconds), and after a few seconds away it stops drawing altogether.
// Focus, a click or a key brings it back at once. With the panel's "30 fps while standing still",
// standing still for a second draws at the same 30 fps, back to full on the next step or look. `?idle=off` keeps drawing at full rate, for
// timings. The same pacing serves the panel's frame-rate limit (`?fps=60`). Pure, apart from `watchAttention`, for the Node tests.

/** The idle numbers, in seconds and frames per second. */
export const idleTable = {
    /** Frames a second while away: smooth enough for the breeze, a quarter of a 120 Hz display. */
    awayRate: 30,
    /** Away this long, the page stops drawing until it is looked at again. */
    haltAfter: 5,
    /** With the panel's switch on, standing still this long draws at the away rate: long enough for the head to settle. */
    restAfter: 1,
} as const;

/** How the loop draws: every display refresh, at the away rate (away, or standing still), or not at all. */
export type DrawMode = "full" | "away" | "rest" | "halt";

/**
 * The draw mode at `now` for a page that went away at `awaySince` seconds, and whose walker has
 * stood still since `stillSince`; each is undefined while it isn't so.
 */
export function drawMode(awaySince: number | undefined, now: number, stillSince?: number): DrawMode
{
    if (awaySince !== undefined) {return now - awaySince >= idleTable.haltAfter ? "halt" : "away";}
    return stillSince !== undefined && now - stillSince >= idleTable.restAfter ? "rest" : "full";
}

/**
 * Whether a frame at `now` is due, the last drawn at `last`, under an optional frame-rate limit.
 * Allows a little early, as display refreshes jitter: a limit of 60 draws every other refresh at 120 Hz.
 */
export function frameDue(mode: DrawMode, last: number | undefined, now: number, limit?: number): boolean
{
    if (mode === "halt") {return false;}
    const rate = mode === "away" || mode === "rest" ? Math.min(idleTable.awayRate, limit ?? Infinity) : limit;
    if (rate === undefined || last === undefined) {return true;}
    return now - last >= 0.9 / rate;
}

/** Calls `change(away)` as the page loses or regains attention: focus, visibility, a click or a key. */
export function watchAttention(change: (away: boolean) => void): void
{
    const back = (): void => { change(false); };
    window.addEventListener("blur", () => { change(true); });
    window.addEventListener("focus", back);
    window.addEventListener("pointerdown", back);
    window.addEventListener("keydown", back);
    // A tab shown again in a window that still lacks focus stays away.
    document.addEventListener("visibilitychange", () => { change(document.hidden || !document.hasFocus()); });
}
