// How wet the open ground is, from 0 dry to 1 soaked, apart from whether it rains: rain fills it up
// within a minute and it dries over several. The first part of the range darkens and smooths the
// ground, the rest raises the water standing on the road. `?wetness=0.7` holds it at a level,
// whatever the weather. Pure, for the Node tests.

/** Seconds for steady rain to close most of the gap to its level, at a downpour and at a drizzle. */
const soaking = { downpour: 14, drizzle: 45 } as const;
/** Seconds from soaked to dry. */
const drying = 300;

/** The level that steady rain of an intensity from 0 to 1 keeps up. */
export function soakedBy(rain: number): number
{
    return rain > 0 ? 0.35 + 0.65 * Math.min(1, rain) ** 0.6 : 0;
}

/** Reads `?wetness=`: a level from 0 to 1 to hold, or nothing to follow the rain. */
export function readWetness(value: string | null): number | undefined
{
    const level = Number.parseFloat(value ?? "");
    return Number.isFinite(level) ? toWetness(level) : undefined;
}

/** Limits a level to the range. */
export function toWetness(level: number): number
{
    return Math.min(1, Math.max(0, level));
}

/** The ground's wetness as the scene clock runs. */
export interface Wetness
{
    level: () => number;
    /** The level held against the weather, if any. */
    held: () => number | undefined;
    /** Holds a level, or follows the rain again from where it is. */
    hold: (level: number | undefined) => void;
    /** Soaks or dries for `seconds` under rain of this intensity. */
    advance: (seconds: number, rain: number) => void;
    /** Skips to what this rain leads to, as for a fresh scene. */
    settle: (rain: number) => void;
}

/** Starts at the level this rain keeps up, or at a held one. */
export function createWetness(rain: number, held?: number): Wetness
{
    let level = held ?? soakedBy(rain);
    return {
        level: () => level,
        held: () => held,
        hold: next =>
        {
            held = next;
            level = next ?? level;
        },
        advance: (seconds, falling) =>
        {
            if (held !== undefined || seconds <= 0) {return;}
            const goal = soakedBy(falling);
            if (goal > level)
            {
                const pace = soaking.drizzle + (soaking.downpour - soaking.drizzle) * Math.min(1, falling);
                level = goal - (goal - level) * Math.exp(-seconds / pace);
            }
            else {level = Math.max(goal, level - seconds / drying);}
        },
        settle: falling => { level = held ?? soakedBy(falling); },
    };
}
