import { color, float, fwidth, mix, mx_noise_float, positionWorld, smoothstep } from "three/tsl";
import type { Node } from "three/webgpu";

import type { LayerContext } from "./layer.ts";

// How open country looks from too far away to tell plants and stones apart. The detailed ground
// turns into this before it ends, so nothing changes where the coarse ground takes over.

/** Colours of the land by its gravel cover, its distance from the water and how level it is, from 0 to 1. `legible` is how much shows of a pattern `size` metres across. */
export function countryPaint({ swatch }: LayerContext["palette"], legible: (size: number) => Node<"float"> = () => float(1))
{
    const tones = {
        heath: swatch("litter", 0x57492f, 0x5f4d34),
        straw: swatch("litter", 0x726342, 0x716145),
        moss: swatch("moss", 0x5a6233, 0x4c4d30),
    };
    return (gravel: Node<"float">, shore: Node<"float">, level: Node<"float">): Node<"vec3"> =>
    {
        const at = positionWorld.xz;
        const broad = mx_noise_float(at.mul(0.0061));
        const patches = mx_noise_float(at.mul(0.027).add(17)).mul(legible(37));
        const fine = mx_noise_float(at.mul(0.11).add(5)).mul(legible(9));
        // Clumps and stones, as long as they are wider than a pixel.
        const grain = mx_noise_float(at.mul(0.55)).mul(smoothstep(0.5, 0.15, fwidth(at).length().mul(0.55)));
        const growth = broad.mul(0.8).add(patches.mul(0.7)).add(fine.mul(0.35));
        const heath = mix(tones.heath, tones.straw, smoothstep(-0.1, 0.75, growth));
        const plants = mix(heath, tones.moss, smoothstep(0.1, 0.8, patches.mul(0.8).sub(broad.mul(0.9)).add(fine.mul(0.3))).mul(0.7));
        // Bare rock where the slope is too steep to hold soil, broken up by the plants.
        const steep = smoothstep(0.93, 0.8, level.add(fine.mul(0.05)));
        const land = mix(plants, color(0x5d5a55), steep.mul(0.8)).mul(fine.mul(0.14).add(grain.mul(0.22)).add(1));
        const bank = mix(color(0x4d4534), land, smoothstep(0, 1.6, shore));
        return mix(bank, color(0x857a6d), smoothstep(0.12, 0.75, gravel));
    };
}

/** The sheen of the land at that distance. */
export const countryRoughness: Node<"float"> = float(0.97);
