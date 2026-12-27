import type { Material } from "three/webgpu";

import type { Condition } from "./conditions.ts";
import type { LayerContext } from "./layer.ts";

/** One material for each way to draw a surface, made when first asked for and kept until the light changes, so that one can be compiled while another is on show. */
export function modeMaterials<M extends Material>({ conditions, release }: Pick<LayerContext, "conditions" | "release">, make: (mode: string, condition: Condition) => M): (mode: string) => M
{
    const made = new Map<string, M>();
    conditions.watch(() =>
    {
        for (const material of made.values()) {release(() => { material.dispose(); });}
        made.clear();
    });
    return mode =>
    {
        const material = made.get(mode) ?? make(mode, conditions.current());
        made.set(mode, material);
        return material;
    };
}
