import type { Technique } from "./fx.ts";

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
        name: "palette",
        label: "Forest palette",
        options: ["001", "duff"],
        labels: { "001": "001 · moss", duff: "duff" },
        default: "duff",
        live: true,
    },
    {
        name: "scans",
        label: "Material library",
        options: ["procedural", "preload"],
        labels: { procedural: "procedural", preload: "preload scans (20 MB)" },
        default: "procedural",
        live: false,
    },
];
