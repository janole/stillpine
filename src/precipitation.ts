// What falls from the sky and how hard, apart from the light, the season and the graphics quality.
// The address (`?precipitation=rain:0.3`, `snow`) and the menu choose it. Layers read it in `watch`: the rain
// and the snow draw it, and whatever gets wet can follow the same number. Pure, for the Node tests.

/** What can fall. */
export const precipitationKinds = ["off", "rain", "snow"] as const;

export type PrecipitationKind = typeof precipitationKinds[number];

/** A kind and its intensity: 0.05 is a sparse drizzle or a few flakes, 1 a steady downpour or thick snow. The intensity outlasts `off`. */
export interface Precipitation
{
    kind: PrecipitationKind;
    intensity: number;
}

/** The intensities the address and the menu accept. */
export const intensityRange = { min: 0.05, max: 1 } as const;
export const defaultIntensity = 0.6;

/** Limits an intensity to the range, in the slider's whole percents. */
export function toIntensity(value: number): number
{
    if (!Number.isFinite(value)) {return defaultIntensity;}
    return Math.round(100 * Math.min(intensityRange.max, Math.max(intensityRange.min, value))) / 100;
}

/** Reads `rain`, `snow` or `rain:0.3`; anything unknown stays dry. */
export function readPrecipitation(value: string | null): Precipitation
{
    const [name, amount] = (value ?? "").split(":");
    const kind = precipitationKinds.find(known => known === name) ?? "off";
    return { kind, intensity: toIntensity(Number.parseFloat(amount ?? "")) };
}

/** The address value, or nothing while it is dry. */
export function writePrecipitation({ kind, intensity }: Precipitation): string | undefined
{
    if (kind === "off") {return undefined;}
    return intensity === defaultIntensity ? kind : `${kind}:${String(intensity)}`;
}

/** The share of the rain that the ground still holds while none falls between two showers. */
const betweenShowers = 0.5;

/** The precipitation in force and how to change it while the page runs. */
export interface Weather
{
    current: () => Precipitation;
    /** How hard it rains here from 0 to 1; 0 while anything else or nothing falls. */
    rain: () => number;
    /** How hard it snows here from 0 to 1; 0 while anything else or nothing falls. */
    snow: () => number;
    /** The rain that keeps the ground wet: a gap between showers does not dry it. */
    soaking: () => number;
    /** Lets only a share of what was chosen fall here, from 0 to 1. */
    vary: (share: number) => void;
    /** Calls `apply` now and after every change, in the order the layers were built. */
    watch: (apply: (precipitation: Precipitation) => void) => void;
    choose: (precipitation: Precipitation) => void;
}

/** Starts with the given precipitation. */
export function createWeather(initial: Precipitation): Weather
{
    const watchers: ((precipitation: Precipitation) => void)[] = [];
    let current = { ...initial };
    let share = 1;
    const falling = (kind: PrecipitationKind, part: number): number => current.kind === kind ? current.intensity * part : 0;
    const tell = (): void => { for (const apply of watchers) {apply({ ...current });} };
    return {
        current: () => ({ ...current }),
        rain: () => falling("rain", share),
        snow: () => falling("snow", share),
        soaking: () => falling("rain", Math.max(share, betweenShowers)),
        vary: next =>
        {
            if (next === share) {return;}
            share = next;
            tell();
        },
        watch: apply =>
        {
            watchers.push(apply);
            apply({ ...current });
        },
        choose: next =>
        {
            if (next.kind === current.kind && next.intensity === current.intensity) {return;}
            current = { ...next };
            tell();
        },
    };
}
