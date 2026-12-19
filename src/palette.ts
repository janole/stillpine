import { uniform } from "three/tsl";
import { Color } from "three/webgpu";

import type { Board } from "./fx.ts";

// Keep the same shaders, textures and instanced geometry while holding C.

/** Apply the current palette on construction and on every live switch. */
export function watchPalette(fx: Board, apply: (duff: boolean) => void): void
{
    const update = () => { apply(fx.option("palette") === "duff"); };
    update();
    fx.watch("palette", update);
}

/** A terrain swatch, specified in sRGB and blended in linear light. */
export function swatch(fx: Board, original: number, duff: number)
{
    const colour = new Color();
    watchPalette(fx, active => colour.setHex(active ? duff : original));
    return uniform(colour);
}
