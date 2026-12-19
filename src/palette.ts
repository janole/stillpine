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
    birch: { warm: [0.32, 0.12, -0.18], green: [-0.04, 0.62, -0.16] },
    pine: { warm: [0, 0, 0], green: [-0.06, 0.14, 0] },
} as const;

type Group = keyof typeof response;

/** Bind each material once, always starting from the selected palette to avoid cumulative tint. */
export function createPalette(fx: Board, initial: ForestColour)
{
    let settings = initial;
    const bindings: Array<(duff: boolean) => void> = [];
    const duff = (): boolean => fx.option("palette") === "duff";
    function watch(apply: (active: boolean) => void): void
    {
        bindings.push(apply);
        apply(duff());
    }
    function refresh(): void
    {
        const active = duff();
        for (const apply of bindings) {apply(active);}
    }
    fx.watch("palette", refresh);

    function tint(target: Color, group: Group, original: Color, brown: Color): void
    {
        const { warm, green } = response[group];
        watch(active =>
        {
            target.copy(active ? brown : original);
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
