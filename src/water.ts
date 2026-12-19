import type { Rgb } from "./daylight.ts";
import { daylight } from "./daylight.ts";
import type { BedProfile } from "./terrain.ts";

/** Live surface and optical inputs. Tint is linear RGB absorption per metre. */
export interface WaterConditions
{
    aquatic?: "off" | "sparse" | "full";
    bed?: BedProfile;
    displacement?: "off" | "mesh";
    disturbances?: "off" | "rings" | "wakes";
    fish?: "off" | "on";
    foam?: "off" | "local" | "history";
    reeds?: "off" | "cards" | "dense";
    refraction?: "off" | "screen";
    reflection?: "sky" | "planar";
    ripples?: "off" | "wind" | "gusts";
    shallows?: "opaque" | "alpha";
    preset?: "clear" | "humic";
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

// Clear absorption from rehan's Sierra Water (MIT, 263fa89). The forest
// preset adds tannin absorption, strongest at the blue end of the spectrum.
const absorption = {
    clear: [0.298, 0.058, 0.044],
    humic: [0.36, 0.78, 1.65],
} as const;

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
        if (name === "wind" || name === "clarity") {readScale(water, name, raw);}
        else {readTechnique(water, name, raw);}
    }
    applyOptics(water);
    return water;
}

function applyOptics(water: WaterConditions)
{
    if (water.fish === "on" || (water.aquatic && water.aquatic !== "off"))
    {
        water.bed ??= "shelf";
        water.shallows ??= "alpha";
    }
    if (water.refraction === "screen") {water.shallows ??= "alpha";}
    if (water.shallows === "alpha") {water.tint = absorption[water.preset ?? "humic"];}
}

function readTechnique(water: WaterConditions, name?: string, raw?: string)
{
    if (name === "aquatic") {readOption(water, name, raw, ["off", "sparse", "full"]);}
    if (name === "bed") {readOption(water, name, raw, ["001", "shelf"]);}
    if (name === "displacement") {readOption(water, name, raw, ["off", "mesh"]);}
    if (name === "disturbances") {readOption(water, name, raw, ["off", "rings", "wakes"]);}
    if (name === "fish") {readOption(water, name, raw, ["off", "on"]);}
    if (name === "foam") {readOption(water, name, raw, ["off", "local", "history"]);}
    if (name === "reeds") {readOption(water, name, raw, ["off", "cards", "dense"]);}
    if (name === "refraction") {readOption(water, name, raw, ["off", "screen"]);}
    if (name === "reflection") {readOption(water, name, raw, ["sky", "planar"]);}
    if (name === "ripples") {readOption(water, name, raw, ["off", "wind", "gusts"]);}
    if (name === "shallows") {readOption(water, name, raw, ["opaque", "alpha"]);}
    if (name === "tint") {readOption(water, "preset", raw, ["clear", "humic"]);}
    if (name === "shore") {readOption(water, name, raw, ["fade", "fetch", "shoal"]);}
    if (name === "waves") {readOption(water, name, raw, ["001", "spectrum"]);}
}

function readOption<K extends "aquatic" | "bed" | "displacement" | "disturbances" | "fish" | "foam" | "reflection" | "reeds" | "refraction" | "ripples" | "shallows" | "preset" | "shore" | "waves">(water: WaterConditions, name: K, raw: string | undefined, options: WaterConditions[K][])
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
    if (water.preset) {pairs.unshift(`tint:${water.preset}`);}
    if (water.refraction) {pairs.unshift(`refraction:${water.refraction}`);}
    if (water.shallows) {pairs.unshift(`shallows:${water.shallows}`);}
    if (water.aquatic) {pairs.unshift(`aquatic:${water.aquatic}`);}
    if (water.reeds) {pairs.unshift(`reeds:${water.reeds}`);}
    if (water.bed) {pairs.unshift(`bed:${water.bed}`);}
    if (water.shore) {pairs.unshift(`shore:${water.shore}`);}
    if (water.reflection) {pairs.unshift(`reflection:${water.reflection}`);}
    if (water.ripples) {pairs.unshift(`ripples:${water.ripples}`);}
    if (water.fish) {pairs.unshift(`fish:${water.fish}`);}
    if (water.foam) {pairs.unshift(`foam:${water.foam}`);}
    if (water.disturbances) {pairs.unshift(`disturbances:${water.disturbances}`);}
    if (water.displacement) {pairs.unshift(`displacement:${water.displacement}`);}
    if (water.waves) {pairs.unshift(`waves:${water.waves}`);}
    return pairs.join(",");
}
