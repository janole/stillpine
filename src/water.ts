import type { Rgb } from "./daylight.ts";
import { daylight } from "./daylight.ts";

/** Live surface and optical inputs. Tint is linear RGB absorption per metre. */
export interface WaterConditions
{
    waves?: "001" | "spectrum";
    wind: number;
    /** Extinction multiplier. Larger values absorb more light. */
    clarity: number;
    tint: Rgb;
    sky: Pick<typeof daylight.sky, "horizon" | "zenith" | "glow">;
    sunVisibility: number;
}

/** Reference conditions for the original opaque lake. */
export const overcast: Readonly<WaterConditions> = {
    wind: 1,
    clarity: 1,
    tint: [0.4, 0.15, 0.12],
    sky: daylight.sky,
    sunVisibility: 0,
};

export const waterControls = ["wind", "clarity"] as const;
const limits = { wind: 1.5, clarity: 2 };

/** Read the water controls independently, ignoring malformed or out-of-range values. */
export function readWater(value: string | null): WaterConditions
{
    const water = { ...overcast };
    const pairs = (value ?? "").split(",");
    if (pairs.includes("water:001")) {return water;}
    for (const pair of pairs)
    {
        const [name, raw, extra] = pair.split(":");
        if (name === "waves" && (raw === "001" || raw === "spectrum") && extra === undefined)
        {
            water.waves = raw;
        }
        if ((name !== "wind" && name !== "clarity") || !raw?.trim() || extra !== undefined) {continue;}
        const scale = Number(raw);
        if (scale >= 0 && scale <= limits[name]) {water[name] = scale;}
    }
    return water;
}

/** Keep the comparison selected when the panel changes or resets its sliders. */
export function waterSearch(water: WaterConditions): string
{
    const pairs = waterControls.filter(name => water[name] !== overcast[name]).map(name => `${name}:${String(water[name])}`);
    if (water.waves) {pairs.unshift(`waves:${water.waves}`);}
    return pairs.join(",");
}
