import type { FxChoice, Technique } from "./fx.ts";

// Layers read the same board through their context. Without a preset each technique draws
// its default. `ultra` equals `high` until a technique costs more than the defaults.

// The soil bands shape the scans, so the procedural ground has nothing for them.
const scanned = { technique: "tiling", options: ["plain", "stochastic"] } as const;

/** The registered techniques, in the panel's order. */
export const techniques: readonly Technique[] = [
    {
        name: "shadows",
        label: "Sun shadows",
        options: ["off", "single", "cascades"],
        labels: { off: "off", single: "one 80 m map", cascades: "three cascades" },
        default: "cascades",
        presets: { low: "single", medium: "single" },
        live: true,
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
        name: "ground",
        label: "Forest ground",
        options: ["001", "patches"],
        labels: { "001": "soft noise", patches: "moss, berries, heather, needles" },
        default: "patches",
        // The road and the lakes dress the same material after it.
        live: false,
    },
    {
        name: "feet",
        label: "Feet of trees and stones",
        options: ["off", "settled"],
        labels: { off: "straight out of the ground", settled: "shade, litter, moss, damp grit" },
        default: "settled",
        // It dresses the same material after the road and the lakes.
        live: false,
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
        name: "plants",
        label: "Plants",
        options: ["001", "mixed"],
        labels: { "001": "grass and bilberry", mixed: "ferns, heather, deadwood" },
        default: "mixed",
        // The farthest ferns; smaller kinds end sooner, in proportion.
        band: { far: 36 },
        live: true,
    },
    {
        name: "verge",
        label: "Roadside",
        options: ["001", "bands"],
        labels: { "001": "as in the forest", bands: "ferns, shrubs, sedge in clumps" },
        default: "bands",
        needs: { technique: "plants", options: ["mixed"] },
        live: true,
    },
    {
        name: "stretch",
        label: "North road",
        options: ["001", "dense"],
        labels: { "001": "as in the forest", dense: "closed in by spruces and rocks" },
        default: "001",
        // The trees decide the ids, the colliders and the plants beneath them.
        live: false,
    },
    {
        name: "mountains",
        label: "Mountains",
        options: ["simple", "detailed"],
        labels: { simple: "fewer slopes", detailed: "every gully" },
        default: "detailed",
        presets: { low: "simple" },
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
    {
        name: "puddles",
        label: "Road puddles",
        options: ["off", "probe", "ssr", "planar"],
        labels: { probe: "sky probe", ssr: "screen space", planar: "nearest mirror" },
        default: "off",
        // For Puddles in the menu, while it rains (quality.ts). A preset alone never brings them.
        asked: { default: "planar", presets: { low: "off", medium: "probe" } },
        band: { near: 12, far: 30 },
        live: true,
    },
    {
        name: "wetness",
        label: "Wet surfaces",
        options: ["off", "on"],
        labels: { off: "always dry", on: "from rain" },
        default: "on",
        live: true,
    },
    {
        name: "snowCover",
        label: "Lying snow",
        options: ["off", "on"],
        labels: { off: "never", on: "from snowfall" },
        default: "on",
        live: true,
    },
    {
        name: "tracks",
        label: "Tracks",
        options: ["off", "snow"],
        labels: { off: "none", snow: "in lying snow" },
        default: "snow",
        live: true,
    },
    {
        name: "spray",
        label: "Wheel spray",
        options: ["off", "on"],
        labels: { off: "none", on: "dust, grit and water" },
        default: "off",
        live: true,
    },
    {
        name: "windscreen",
        label: "Rain on the 4×4's glass",
        options: ["off", "treeline", "scene"],
        labels: { off: "none, fixed wipers", treeline: "drops show a treeline", scene: "drops show the view" },
        default: "scene",
        presets: { low: "treeline" },
        live: true,
    },
    {
        name: "nearSoil",
        label: "Near soil",
        options: ["normal", "parallax", "displaced"],
        labels: { normal: "normal map", displaced: "displaced mesh" },
        default: "normal",
        // The displaced mesh ends at 12 m at most.
        band: { near: 6 },
        needs: scanned,
        live: true,
    },
    {
        name: "midSoil",
        label: "Middle soil",
        options: ["normal", "parallax"],
        labels: { normal: "normal map" },
        default: "normal",
        band: { mid: 25 },
        needs: scanned,
        live: true,
    },
    {
        name: "farSoil",
        label: "Far soil",
        options: ["flat", "normal"],
        labels: { flat: "flat colour", normal: "normal map" },
        default: "normal",
        band: { far: 60 },
        needs: scanned,
        live: true,
    },
    {
        name: "steepSoil",
        label: "Soil on steep banks",
        options: ["top", "triplanar"],
        labels: { top: "from above" },
        default: "top",
        needs: scanned,
        live: true,
    },
];

/** Loading the maps once makes both scan modes and the procedural comparison live. */
export function groundTechniques(loaded: boolean, floatTargets = true): readonly Technique[]
{
    return techniques.map(t =>
    {
        if (loaded && t.name === "tiling") {return { ...t, live: true };}
        if (!floatTargets && t.name === "puddles") {return { ...t, webgl: { ssr: "probe", planar: "probe" } };}
        return t;
    });
}

/** All presets stay procedural unless a scan treatment or an explicit preload is requested. */
export function needsScans({ options }: Pick<FxChoice, "options">): boolean
{
    return options.scans === "preload" || options.tiling === "plain" || options.tiling === "stochastic";
}
