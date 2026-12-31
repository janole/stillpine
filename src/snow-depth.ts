// How much snow lies on open ground, from 0 bare to 1 deep enough to hide it, apart from whether it
// snows: it builds up within a few minutes, stays when the snowfall stops, and rain melts it.
// `?snowcover=0.7` holds it at a level, whatever the weather. Pure, for the Node tests.

/** Seconds from bare to covered, in thick snow and in a few flakes. */
const covering = { thick: 80, sparse: 360 } as const;
/** Seconds for a downpour and for a drizzle to melt it all. */
const melting = { downpour: 120, drizzle: 420 } as const;

/** The level that a snowfall of an intensity from 0 to 1 builds up to. */
export function laidBy(snow: number): number
{
    return snow > 0 ? 0.45 + 0.55 * Math.min(1, snow) ** 0.5 : 0;
}

/** Reads `?snowcover=`: a level from 0 to 1 to hold, or nothing to follow the weather. */
export function readSnowDepth(value: string | null): number | undefined
{
    const level = Number.parseFloat(value ?? "");
    return Number.isFinite(level) ? toSnowDepth(level) : undefined;
}

/** Limits a level to the range. */
export function toSnowDepth(level: number): number
{
    return Math.min(1, Math.max(0, level));
}

/** What falls now, each from 0 to 1. */
export interface Falling
{
    snow: number;
    rain: number;
}

/** The snow on the ground as the scene clock runs. */
export interface SnowDepth
{
    level: () => number;
    /** Holds a level, or follows the weather again from where it is. */
    hold: (level: number | undefined) => void;
    /** Builds up, melts or stays for `seconds` of this weather. */
    advance: (seconds: number, falling: Falling) => void;
    /** Skips to what this weather leads to, as for a fresh scene. */
    settle: (falling: Falling) => void;
}

/** Starts at the level this weather leads to, or at a held one. */
export function createSnowDepth(falling: Falling, held?: number): SnowDepth
{
    let level = held ?? laidBy(falling.snow);
    const pace = (sparse: number, thick: number, strength: number): number => 1 / (sparse + (thick - sparse) * Math.min(1, strength));
    return {
        level: () => level,
        hold: next =>
        {
            held = next;
            level = next ?? level;
        },
        advance: (seconds, { snow, rain }) =>
        {
            if (held !== undefined || seconds <= 0) {return;}
            // Lighter snow adds nothing to what already lies deeper, and takes nothing away.
            if (snow > 0) {level = Math.max(level, Math.min(laidBy(snow), level + seconds * pace(covering.sparse, covering.thick, snow)));}
            if (rain > 0) {level = Math.max(0, level - seconds * pace(melting.drizzle, melting.downpour, rain));}
        },
        settle: ({ snow }) => { level = held ?? laidBy(snow); },
    };
}
