import { attribute, dot, mix, positionWorld, smoothstep, uniform, vec3, vec4 } from "three/tsl";
import type { Node } from "three/webgpu";

import type { lakeMap } from "./lake-map.ts";
import type { WaterConditions } from "./water.ts";

/** Depth in metres at the displaced surface, independent of water tessellation. */
export function opticalDepth(bed: ReturnType<typeof lakeMap>, level: Node<"float">)
{
    return bed.at(positionWorld.xz).r.add(positionWorld.y.sub(level)).max(0);
}

export const waterIndex = 1.333;

/** Fresnel reflectance and the losses on the path back towards the eye. */
export function viewingOptics(water: WaterConditions, cosine: Node<"float">)
{
    const fresnel = cosine.oneMinus().pow(5).mul(0.98).add(0.02);
    const clarity = uniform(water.clarity).onFrameUpdate(() => water.clarity);
    // Scattering loss from Sierra Water by rehan (MIT, 263fa89), per metre.
    const extinction = vec3(...water.tint).add(0.22);
    return { fresnel, clarity, extinction };
}

/** Combine reflected and scattered light for straight-alpha blending over the real bed. */
export function throughWater(water: WaterConditions, depth: Node<"float">, cosine: Node<"float">, reflection: Node<"vec3">, scatter: Node<"vec3">)
{
    const { fresnel, clarity, extinction } = viewingOptics(water, cosine);
    const transmittedCosine = cosine.mul(cosine).oneMinus().div(waterIndex ** 2).oneMinus().sqrt();
    const path = depth.div(transmittedCosine).mul(clarity);
    const transmission = extinction.mul(path.negate()).exp();
    const opacity = dot(transmission, vec3(1 / 3)).oneMinus().clamp();
    // Only the non-reflected fraction enters the water. Keep the mirror even
    // at zero extinction, where the bed would otherwise replace it entirely.
    const body = opacity.mul(fresnel.oneMinus());
    const alpha = body.add(fresnel);
    return vec4(scatter.mul(body).add(reflection.mul(fresnel)).div(alpha), alpha);
}

/** Metres from a surface up to the water at `level`. The `ground` counts only near a lake: elsewhere it may lie lower and stay dry. */
export function depthBelow(level: Node<"float">)
{
    const any = level.sub(positionWorld.y);
    return { any, ground: attribute("surface", "vec4").w.lessThan(4).select(any, 0) };
}

/** Darken wetted albedo and attenuate incoming skylight `below` metres under the mean level. */
export function wetBed(dry: Node<"vec3">, below: Node<"float">, water: WaterConditions)
{
    const depth = below.max(0);
    const clarity = uniform(water.clarity).onFrameUpdate(() => water.clarity);
    // Diffuse loss and underside return fit from rehan's Sierra Water (MIT, 263fa89).
    const tau = vec3(...water.tint).add(0.03).mul(depth.mul(clarity));
    const poly = tau.mul(29.6).add(2.62).mul(tau).add(5.83).mul(tau).add(1);
    const gain = poly.div(poly.sub(dry.min(0.81).mul(0.475)));
    const wet = dry.mul(0.6).mul(gain).mul(tau.negate().exp());
    return mix(dry, wet, smoothstep(0, 0.06, depth));
}
