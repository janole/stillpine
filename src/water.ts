import type { Daylight, Rgb } from "./daylight.ts";
import { daylights } from "./daylight.ts";
import type { BedProfile } from "./terrain.ts";

/** Live surface and optical inputs. Tint is linear RGB absorption per metre. */
export interface WaterConditions
{
    /** Start from the original overcast lake (`water:001`) rather than the recommended one. */
    original?: boolean;
    aquatic?: "off" | "sparse" | "full";
    stones?: "001" | "normals" | "worn" | "granite";
    bed?: BedProfile;
    gravel?: "off" | "material" | "pebbles" | "shores";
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
    sky: Pick<Daylight["sky"], "horizon" | "zenith" | "glow">;
    sunVisibility: number;
}

/** Reference conditions for the original opaque lake. */
export const overcast: Readonly<WaterConditions> = {
    wind: 1,
    clarity: 1,
    tint: [0.4, 0.15, 0.12],
    sky: daylights.overcast.sky,
    sunVisibility: 0,
};

// Clear absorption from rehan's Sierra Water (MIT, 263fa89). The forest
// preset adds tannin absorption, strongest at the blue end of the spectrum.
const absorption = {
    clear: [0.298, 0.058, 0.044],
    humic: [0.36, 0.78, 1.65],
} as const;

export const waterControls = ["wind", "clarity"] as const;
/** The most each control can be set to. */
export const waterLimits = { wind: 1.5, clarity: 2 };

/** Each technique and its options, in the order the address and the panel list them. `preset` is `tint:` in the address. */
export const waterTechniques = {
    waves: ["001", "spectrum"],
    displacement: ["off", "mesh"],
    ripples: ["off", "wind", "gusts"],
    shore: ["fade", "fetch", "shoal"],
    reflection: ["sky", "planar"],
    shallows: ["opaque", "alpha"],
    refraction: ["off", "screen"],
    preset: ["clear", "humic"],
    bed: ["001", "shelf"],
    stones: ["001", "normals", "worn", "granite"],
    gravel: ["off", "material", "pebbles", "shores"],
    reeds: ["off", "cards", "dense"],
    aquatic: ["off", "sparse", "full"],
    fish: ["off", "on"],
    disturbances: ["off", "rings", "wakes"],
    foam: ["off", "local", "history"],
} as const;

export type WaterTechnique = keyof typeof waterTechniques;
export const waterTechniqueNames = Object.keys(waterTechniques) as WaterTechnique[];
const addressName = (name: WaterTechnique) => name === "preset" ? "tint" : name;

/**
 * The recommended lake: foam stays off pending visual review.
 * Disturbances stay unset, so fish rings still reach the surface without the prescribed test drops.
 */
export const recommended: Readonly<Partial<Record<WaterTechnique, string>>> = {
    waves: "spectrum",
    displacement: "mesh",
    ripples: "gusts",
    shore: "shoal",
    reflection: "planar",
    shallows: "alpha",
    refraction: "screen",
    preset: "humic",
    bed: "shelf",
    stones: "granite",
    gravel: "shores",
    reeds: "dense",
    aquatic: "full",
    fish: "on",
    foam: "off",
};

/** Read the water controls independently, ignoring malformed or out-of-range values. `water:001` starts from the original lake instead of the recommended one. */
export function readWater(value: string | null, sky = overcast.sky): WaterConditions
{
    const pairs = (value ?? "").split(",");
    const original = pairs.includes("water:001");
    const water: WaterConditions = original ? { ...overcast, sky, original } : { ...overcast, sky, ...recommended } as WaterConditions;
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

/** The conditions a technique starts from before the address changes it. */
function baseOf(water: WaterConditions): Readonly<Partial<Record<WaterTechnique, string>>>
{
    return water.original ? {} : recommended;
}

function applyOptics(water: WaterConditions)
{
    if (water.fish === "on" || (water.aquatic && water.aquatic !== "off"))
    {
        water.bed ??= "shelf";
        water.shallows ??= "alpha";
    }
    if (water.refraction === "screen") {water.shallows ??= "alpha";}
    water.tint = water.shallows === "alpha" ? absorption[water.preset ?? "humic"] : overcast.tint;
}

function readTechnique(water: WaterConditions, name?: string, raw?: string)
{
    const technique = waterTechniqueNames.find(known => addressName(known) === name);
    if (!technique) {return;}
    const option = (waterTechniques[technique] as readonly string[]).find(value => value === raw);
    if (option) {(water as unknown as Record<string, string>)[technique] = option;}
}

function readScale(water: WaterConditions, name: keyof typeof waterLimits, raw?: string)
{
    const scale = Number(raw);
    if (raw?.trim() && scale >= 0 && scale <= waterLimits[name]) {water[name] = scale;}
}

/** Keep the comparison selected when the menu changes or resets its sliders, writing only what differs from its starting lake. */
export function waterSearch(water: WaterConditions): string
{
    const base = baseOf(water);
    const pairs: string[] = water.original ? ["water:001"] : [];
    for (const name of waterTechniqueNames)
    {
        const option = water[name];
        if (option !== undefined && option !== base[name]) {pairs.push(`${addressName(name)}:${option}`);}
    }
    for (const name of waterControls)
    {
        if (water[name] !== overcast[name]) {pairs.push(`${name}:${String(water[name])}`);}
    }
    return pairs.join(",");
}

/** Put a technique back to its starting option, or set one, keeping the derived optics consistent. */
export function setWaterTechnique(water: WaterConditions, name: WaterTechnique, option: string | undefined)
{
    Object.assign(water, { [name]: option });
    applyOptics(water);
}
