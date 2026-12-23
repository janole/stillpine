import { cameraPosition, color, float, mix, modelWorldMatrix, mx_noise_float, normalWorld, positionWorld, reflect, smoothstep, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";
import { MeshPhysicalNodeMaterial } from "three/webgpu";

import type { Daylight } from "./daylight.ts";

// Paint, left out by `?off=paint`: a worn clear coat that mirrors a procedural treeline. The scene has no
// environment map, and a treeline in the shader needs no texture, no extra pass and no second code path.

/** Sky above ragged crowns, dark forest under them and road below, along the mirrored view. */
function surroundings(ray: Node<"vec3">, soften: Node<"float">, light: Daylight["sky"])
{
    const heading = ray.xz.div(ray.xz.length().max(0.001));
    const forward = modelWorldMatrix.mul(vec4(0, 0, -1, 0)).xz;
    // Trees stand back where the road opens the forest ahead and behind.
    const clearing = smoothstep(0.7, 1, heading.dot(forward).abs());
    // Sampling along the road as well lets the crowns drift past while driving.
    const trees = mx_noise_float(vec3(heading.mul(5), positionWorld.x.add(positionWorld.z).mul(0.09)));
    const crowns = mix(float(0.52), float(0.2), clearing).add(trees.mul(0.17));
    const sky = mix(color(...light.horizon), color(...light.zenith), smoothstep(0.1, 0.9, ray.y));
    const forest = mix(color(0.2, 0.19, 0.16), color(0.045, 0.058, 0.04), smoothstep(-0.3, 0.02, ray.y));
    return mix(forest, sky, smoothstep(crowns.sub(soften), crowns.add(soften), ray.y));
}

/** Clear-coated material and the light it mirrors. `painted` masks the enamel, `dust` (0 to about 0.6) dulls and blurs its reflections, `light` is the sky above and `highlight` scales the sun's. */
export function clearCoat(painted: Node<"float">, dust: Node<"float">, light: Daylight["sky"], highlight = 1)
{
    const material = new MeshPhysicalNodeMaterial();
    const worn = dust.mul(1.7).min(1);
    const coat = painted.mul(worn.mul(0.85).oneMinus());
    material.clearcoatNode = highlight === 1 ? coat : coat.mul(highlight);
    if (highlight !== 1) {material.specularIntensityNode = mix(float(1), float(highlight), painted);}
    // Only the sun's highlight depends on this. A smoother coat burns the bonnet's fold to a white stripe.
    material.clearcoatRoughnessNode = mix(float(0.52), float(0.7), worn);
    const view = cameraPosition.sub(positionWorld).normalize();
    // A rough coat never reaches a mirror's full strength at the edge.
    const fresnel = normalWorld.dot(view).clamp(0, 1).oneMinus().pow(5).mul(0.36).add(0.045);
    const ray = reflect(view.negate(), normalWorld);
    const mirrored = surroundings(ray, mix(float(0.18), float(0.4), worn), light).mul(fresnel).mul(coat);
    // The even part of the plain paint's sky sheen, which keeps the same spruce in the shade.
    const sheen = color(...light.zenith).mul(coat).mul(0.015);
    return { material, gleam: mirrored.add(sheen) };
}
