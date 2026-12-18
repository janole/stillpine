import type { Rgb } from "./daylight.ts";
import { daylight } from "./daylight.ts";
import type { BedProfile } from "./terrain.ts";

/** Live surface and optical inputs. Tint is linear RGB absorption per metre. */
export interface WaterConditions
{
    bed?: BedProfile;
    displacement?: "off" | "mesh";
    reflection?: "sky" | "planar";
    ripples?: "off" | "wind" | "gusts";
    shore?: "fade" | "fetch" | "shoal";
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
        const parts = pair.split(":");
        if (parts.length !== 2) {continue;}
        const [name, raw] = parts;
        if (name === "bed") {readOption(water, name, raw, ["001", "shelf"]);}
        if (name === "displacement") {readOption(water, name, raw, ["off", "mesh"]);}
        if (name === "reflection") {readOption(water, name, raw, ["sky", "planar"]);}
        if (name === "ripples") {readOption(water, name, raw, ["off", "wind", "gusts"]);}
        if (name === "shore") {readOption(water, name, raw, ["fade", "fetch", "shoal"]);}
        if (name === "waves") {readOption(water, name, raw, ["001", "spectrum"]);}
        if (name === "wind" || name === "clarity") {readScale(water, name, raw);}
    }
    return water;
}

function readOption<K extends "bed" | "displacement" | "reflection" | "ripples" | "shore" | "waves">(water: WaterConditions, name: K, raw: string | undefined, options: WaterConditions[K][])
{
    const option = options.find(value => value === raw);
    if (option) {water[name] = option;}
}

function readScale(water: WaterConditions, name: keyof typeof limits, raw?: string)
{
    const scale = Number(raw);
    if (raw?.trim() && scale >= 0 && scale <= limits[name]) {water[name] = scale;}
}

/** Keep the comparison selected when the panel changes or resets its sliders. */
export function waterSearch(water: WaterConditions): string
{
    const pairs = waterControls.filter(name => water[name] !== overcast[name]).map(name => `${name}:${String(water[name])}`);
    if (water.bed) {pairs.unshift(`bed:${water.bed}`);}
    if (water.shore) {pairs.unshift(`shore:${water.shore}`);}
    if (water.reflection) {pairs.unshift(`reflection:${water.reflection}`);}
    if (water.ripples) {pairs.unshift(`ripples:${water.ripples}`);}
    if (water.displacement) {pairs.unshift(`displacement:${water.displacement}`);}
    if (water.waves) {pairs.unshift(`waves:${water.waves}`);}
    return pairs.join(",");
}
