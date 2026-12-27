import type { Material } from "three/webgpu";

import type { Condition, Conditions } from "./conditions.ts";

/** One material for each way to draw a surface, made when first asked for and kept until the light changes, so that one can be compiled while another is on show. */
export function modeMaterials<M extends Material>(conditions: Conditions, make: (mode: string, condition: Condition) => M): (mode: string) => M
{
    const made = new Map<string, M>();
    conditions.watch(() =>
    {
        for (const material of made.values()) {material.dispose();}
        made.clear();
    });
    return mode =>
    {
        const material = made.get(mode) ?? make(mode, conditions.current());
        made.set(mode, material);
        return material;
    };
}
