import { float, materialColor, materialRoughness, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, uniform, vec3 } from "three/tsl";
import type { MeshStandardNodeMaterial, Node } from "three/webgpu";

import { breeze } from "./breeze.ts";
import type { Board } from "./fx.ts";
import type { Wetness } from "./wetness.ts";

// The wetness as the shaders see it, and how it changes a surface. A dry page keeps its own
// materials: the wet ones replace them, compiling once, when the first rain falls. After that they
// stay, since a level of zero draws the dry surface. `?fx=wetness:off` puts the dry materials back.

/** A level of the weather on every surface: how wet they are, or how much snow lies on them. */
export interface SurfaceLevel
{
    /** The level from 0 to 1 as drawn: 0 while the technique is off. */
    level: () => number;
    /** The same for shaders. */
    node: Node<"float">;
    /** Calls `apply` now and whenever surfaces start or stop needing the materials for it. */
    watch: (apply: (on: boolean) => void) => void;
    /** Takes the current level into the next frame. */
    update: () => void;
}

/** Follows a level behind the technique that can switch it off. */
export function surfaceLevel(source: Pick<Wetness, "level">, fx: Pick<Board, "option">, technique: "wetness" | "snowCover"): SurfaceLevel
{
    const node = uniform(0);
    const watchers: ((on: boolean) => void)[] = [];
    let shown = false;
    const update = (): void =>
    {
        const on = fx.option(technique) === "on";
        node.value = on ? source.level() : 0;
        const next = on && (shown || node.value > 0);
        if (next === shown) {return;}
        shown = next;
        for (const apply of watchers) {apply(shown);}
    };
    update();
    return {
        level: () => node.value,
        node,
        update,
        watch: apply =>
        {
            watchers.push(apply);
            apply(shown);
        },
    };
}

type Rgb = readonly [number, number, number];

/** Reflectance left when soaked. Water takes the warm tones out of dry litter and bark. */
export const soakedTints = {
    ground: [0.46, 0.55, 0.57],
    gravel: [0.28, 0.3, 0.315],
    pine: [0.33, 0.45, 0.54],
    birch: [0.52, 0.55, 0.57],
    spruce: [0.4, 0.46, 0.52],
    undergrowth: [0.5, 0.6, 0.62],
    stone: [0.62, 0.55, 0.48],
} as const satisfies Record<string, Rgb>;

/** What to multiply a dry colour by. Most of the darkening comes with the first damp. */
export function soaked(wet: Node<"float">, tint: Rgb): Node<"vec3">
{
    return mix(vec3(1), vec3(...tint), smoothstep(0, 0.65, wet));
}

/** Roughness falls later than the colour, once water fills the pores. */
export function smoothed(wet: Node<"float">, dry: Node<"float">, least: number): Node<"float">
{
    return mix(dry, dry.min(least), smoothstep(0.2, 0.95, wet));
}

/** Swaps a material between its dry nodes and their wet version. `exposure` is the share of the rain that reaches it. */
export function wetMaterial({ node, watch }: SurfaceLevel, material: MeshStandardNodeMaterial, tint: Rgb, least: number, exposure: Node<"float"> = float(1)): void
{
    const { colorNode, roughnessNode } = material;
    const wet = node.mul(exposure);
    watch(on =>
    {
        material.colorNode = on ? ((colorNode ?? materialColor) as Node<"vec3">).mul(soaked(wet, tint)) : colorNode;
        material.roughnessNode = on ? smoothed(wet, (roughnessNode ?? materialRoughness) as Node<"float">, least) : roughnessNode;
        material.needsUpdate = true;
    });
}

/** Rain runs down a trunk in streaks and hardly reaches the side away from the wind. */
export function trunkExposure(): Node<"float">
{
    const pace = Math.hypot(breeze.x, breeze.z);
    const facing = normalWorld.xz.dot(vec3(-breeze.x / pace, 0, -breeze.z / pace).xz);
    const streaks = mx_noise_float(positionWorld.mul(vec3(11, 0.7, 11))).mul(0.5);
    return smoothstep(-1.5, 0.35, facing.add(streaks)).mul(0.5).add(0.5);
}
