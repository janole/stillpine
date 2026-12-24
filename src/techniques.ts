import type { FxChoice, Technique } from "./fx.ts";

// Layers read the same board through their context. Without a preset each technique draws
// its default. `ultra` equals `high` until a technique costs more than the defaults.

/** The registered techniques, in the panel's order. */
export const techniques: readonly Technique[] = [
    {
        name: "shadows",
        label: "Sun shadows",
        options: ["off", "single", "cascades"],
        labels: { off: "off", single: "one 80 m map", cascades: "three cascades" },
        default: "cascades",
        presets: { low: "single", medium: "single" },
        live: false,
        alias: "shadows",
    },
    {
        name: "trunks",
        label: "Trunk detail",
        options: ["simple", "detailed"],
        labels: { simple: "simple", detailed: "detailed near" },
        default: "detailed",
        presets: { low: "simple" },
        // Each tree varies the edge by up to 8 m so the switch does not run along a circle.
        band: { near: 48 },
        live: true,
    },
    {
        name: "undergrowth",
        label: "Undergrowth",
        options: ["off", "procedural"],
        default: "procedural",
        presets: { low: "off" },
        // The farthest clumps; nearer kinds end sooner, in proportion.
        band: { far: 22 },
        live: true,
    },
    {
        name: "edits",
        label: "Changes to the forest",
        options: ["off", "on"],
        labels: { off: "hidden", on: "shown" },
        default: "on",
        live: true,
    },
    {
        name: "impacts",
        label: "4×4 against young trees",
        options: ["off", "on"],
        labels: { off: "solid trunks", on: "bend and break" },
        default: "on",
        live: true,
    },
    {
        name: "felling",
        label: "Axe",
        options: ["off", "on"],
        labels: { off: "none", on: "click to swing" },
        default: "on",
        live: true,
    },
    {
        name: "chips",
        label: "Wood chips",
        options: ["off", "simple", "full"],
        labels: { off: "none", simple: "a few, for a moment", full: "stay on the ground" },
        default: "full",
        presets: { low: "simple" },
        live: true,
    },
    {
        name: "palette",
        label: "Forest palette",
        options: ["001", "duff"],
        labels: { "001": "001 · moss", duff: "duff" },
        default: "duff",
        live: true,
    },
    {
        name: "scans",
        label: "Preload scans",
        options: ["procedural", "preload"],
        labels: { procedural: "as needed", preload: "always (20 MB)" },
        default: "procedural",
        live: false,
    },
    {
        name: "tiling",
        label: "Ground tiling",
        options: ["procedural", "plain", "stochastic"],
        default: "procedural",
        live: false,
    },
];

/** Loading the maps once makes both scan modes and the procedural comparison live. */
export function groundTechniques(loaded: boolean): readonly Technique[]
{
    return loaded ? techniques.map(t => t.name === "tiling" ? { ...t, live: true } : t) : techniques;
}

/** All presets stay procedural unless a scan treatment or an explicit preload is requested. */
export function needsScans({ options }: FxChoice): boolean
{
    return options.scans === "preload" || options.tiling === "plain" || options.tiling === "stochastic";
}
