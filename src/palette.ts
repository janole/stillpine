import { uniform } from "three/tsl";
import { Color } from "three/webgpu";

import type { Board } from "./fx.ts";
import type { ForestColour } from "./settings.ts";

// Linear RGB gains at full strength. Keep pine shade cool and give the small leaves
// more of the lift than the moss. The litter responds only to warmth.
const response = {
    litter: { warm: [0.46, 0.10, -0.24], green: [0, 0, 0] },
    moss: { warm: [0.12, 0.04, -0.12], green: [-0.06, 0.18, -0.08] },
    grass: { warm: [0.16, 0.05, -0.12], green: [-0.06, 0.38, -0.12] },
    bilberry: { warm: [0.24, 0.09, -0.16], green: [-0.08, 0.76, -0.16] },
    fern: { warm: [0.18, 0.07, -0.14], green: [-0.08, 0.5, -0.14] },
    bracken: { warm: [0.24, 0.08, -0.16], green: [-0.06, 0.46, -0.14] },
    heather: { warm: [0.16, 0.05, -0.1], green: [-0.04, 0.24, -0.08] },
    lingonberry: { warm: [0.14, 0.06, -0.12], green: [-0.06, 0.44, -0.12] },
    birch: { warm: [0.32, 0.12, -0.18], green: [-0.04, 0.62, -0.16] },
    reeds: { warm: [0.20, 0.06, -0.12], green: [-0.04, 0.32, -0.08] },
    aquatic: { warm: [0.12, 0.04, -0.10], green: [-0.04, 0.24, -0.06] },
    pine: { warm: [0, 0, 0], green: [-0.06, 0.14, 0] },
    spruce: { warm: [0, 0, 0], green: [-0.05, 0.12, 0] },
} as const;

type Group = keyof typeof response;
type Season = NonNullable<ForestColour["season"]>;
type Gain = readonly [number, number, number];

// Linear multipliers on either base palette, before the walker's adjustments.
const gains: Record<Season, Record<Group, Gain>> = {
    spring: {
        fern: [1.3, 1.6, 0.8], bracken: [1.35, 1.5, 0.8],
        heather: [0.9, 1.05, 0.85], lingonberry: [1.1, 1.3, 0.9],
        birch: [1.65, 1.95, 0.95], pine: [1.04, 1.14, 1.02], spruce: [1.04, 1.14, 1.02],
        bilberry: [1.45, 1.65, 0.86], grass: [1.18, 1.55, 0.82],
        moss: [1.05, 1.32, 0.98], litter: [0.91, 0.96, 0.98],
        reeds: [1.08, 1.32, 0.9], aquatic: [1.08, 1.18, 0.92],
    },
    summer: {
        fern: [0.82, 1.4, 0.82], bracken: [0.86, 1.36, 0.8],
        heather: [1.25, 1.02, 1.3], lingonberry: [0.86, 1.35, 0.86],
        birch: [0.76, 1.45, 0.82], pine: [0.94, 1.23, 0.88], spruce: [0.94, 1.23, 0.88],
        bilberry: [0.8, 1.72, 0.83], grass: [0.82, 1.46, 0.8],
        moss: [0.9, 1.3, 0.85], litter: [1.04, 1.08, 0.97],
        reeds: [0.8, 1.4, 0.85], aquatic: [0.88, 1.24, 0.9],
    },
    autumn: {
        fern: [2.5, 1.25, 0.5], bracken: [3.3, 1.02, 0.4],
        heather: [1.7, 0.86, 0.9], lingonberry: [1.3, 0.95, 0.75],
        birch: [4.8, 1.34, 0.38], pine: [1.12, 0.97, 0.9], spruce: [1.12, 0.97, 0.9],
        bilberry: [3.4, 0.57, 0.55], grass: [1.92, 0.94, 0.62],
        moss: [1.32, 0.98, 0.78], litter: [1.28, 1.02, 0.84],
        reeds: [1.72, 0.93, 0.62], aquatic: [1.62, 0.82, 0.64],
    },
    winter: {
        fern: [1.7, 0.66, 0.8], bracken: [2.1, 0.68, 0.72],
        heather: [1.05, 0.72, 0.95], lingonberry: [1.12, 0.74, 0.9],
        birch: [1.18, 0.66, 1.16], pine: [0.88, 0.86, 1.04], spruce: [0.88, 0.86, 1.04],
        bilberry: [1.18, 0.57, 1.12], grass: [1.3, 0.88, 1.48],
        moss: [0.92, 0.79, 1.06], litter: [0.76, 0.82, 1.04],
        reeds: [1.04, 0.86, 1.06], aquatic: [1.08, 0.62, 1.04],
    },
};

type Binding = (duff: boolean, season: ForestColour["season"]) => void;

/** Bind each material once, always starting from the selected palette to avoid cumulative tint. */
export function createPalette(fx: Board, initial: ForestColour)
{
    let settings = initial;
    const bindings: Binding[] = [];
    const duff = (): boolean => fx.option("palette") === "duff";
    function watch(apply: Binding)
    {
        bindings.push(apply);
        apply(duff(), settings.season);
        return () => {bindings.splice(bindings.indexOf(apply), 1);};
    }
    function refresh(): void
    {
        const active = duff();
        for (const apply of bindings) {apply(active, settings.season);}
    }
    fx.watch("palette", refresh);

    function tint(target: Color, group: Group, original: Color, brown: Color): void
    {
        const { warm, green } = response[group];
        watch((active, season) =>
        {
            target.copy(active ? brown : original);
            if (season)
            {
                const [r, g, b] = gains[season][group];
                target.r *= r;
                target.g *= g;
                target.b *= b;
            }
            const w = settings.warmth / 100;
            const g = settings.greens / 100;
            target.r *= 1 + w * warm[0] + g * green[0];
            target.g *= 1 + w * warm[1] + g * green[1];
            target.b *= 1 + w * warm[2] + g * green[2];
        });
    }

    return {
        watch,
        tint,
        swatch: (group: Group, original: number, brown = original) =>
        {
            const colour = new Color();
            tint(colour, group, new Color(original), new Color(brown));
            return uniform(colour);
        },
        set(next: ForestColour)
        {
            settings = next;
            refresh();
        },
    };
}
