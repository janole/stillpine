import { materialColor, mix, mx_noise_float, positionGeometry, positionWorld, smoothstep, vec3, vertexColor } from "three/tsl";
import type { Node } from "three/webgpu";

import type { LayerContext } from "./layer.ts";

/** Bark colour with soil and moss creeping up from the ground, higher on some sides than on others. For shapes that stand on their own origin, stumps included. */
export function barkFoot(swatch: LayerContext["palette"]["swatch"]): Node<"vec3">
{
    const height = positionGeometry.y;
    const broad = mx_noise_float(positionWorld.mul(vec3(3.1, 1.3, 3.1)));
    const fine = mx_noise_float(positionWorld.mul(vec3(17, 9, 17)));
    const ragged = broad.mul(0.24).add(fine.mul(0.1));
    const soil = smoothstep(0.26, 0.04, height.add(ragged.mul(0.5)));
    const moss = smoothstep(0.75, 0.2, height.add(ragged.mul(1.5))).mul(0.8);
    const green = mix(swatch("moss", 0x2c381c, 0x2a3020), swatch("moss", 0x59642f, 0x4c5136), fine.add(0.5));
    // The vertex tones, dark at the roots, are multiplied in afterwards.
    const tones = (vertexColor() as unknown as Node<"vec4">).rgb.max(0.04);
    const bark = materialColor as unknown as Node<"vec3">;
    return mix(mix(bark, green.div(tones), moss), swatch("litter", 0x32251a, 0x32281e).rgb.div(tones), soil);
}
