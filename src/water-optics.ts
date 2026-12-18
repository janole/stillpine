import { attribute, dot, float, mix, positionWorld, smoothstep, texture, uniform, vec2, vec3, vec4 } from "three/tsl";
import type { BufferGeometry, InstancedMesh, MeshStandardNodeMaterial, Node } from "three/webgpu";
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat } from "three/webgpu";

import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";

// Sample signed heights so the zero crossing survives filtering at the bank.
const samplesPerMetre = 4;

/** Heights below mean level on a quarter-metre grid centred on the lake. */
export function bedMap({ lake, waterLevel }: Terrain, height: Terrain["height"])
{
    const extent = lake.radius + 20;
    const size = extent * 2 * samplesPerMetre + 1;
    const data = new Uint16Array(size * size);
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            const bed = height(lake.x - extent + i / samplesPerMetre, lake.z - extent + j / samplesPerMetre);
            data[j * size + i] = DataUtils.toHalfFloat(waterLevel - bed);
        }
    }
    const map = new DataTexture(data, size, size, RedFormat, HalfFloatType);
    map.magFilter = map.minFilter = LinearFilter;
    map.needsUpdate = true;
    return map;
}

/** Depth in metres at the displaced surface, independent of water tessellation. */
export function opticalDepth(terrain: Terrain, height: Terrain["height"])
{
    const { lake, waterLevel } = terrain;
    const map = bedMap(terrain, height);
    const uv = positionWorld.xz.sub(vec2(lake.x, lake.z)).mul(samplesPerMetre / map.image.width).add(0.5);
    return texture(map, uv).r.add(positionWorld.y.sub(waterLevel)).max(0);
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

/** Darken wetted albedo and attenuate incoming skylight below mean level. */
export function wetBed(dry: Node<"vec3">, level: number, water: WaterConditions)
{
    const depth = float(level).sub(positionWorld.y).max(0);
    const clarity = uniform(water.clarity).onFrameUpdate(() => water.clarity);
    // Diffuse loss and underside return fit from rehan's Sierra Water (MIT, 263fa89).
    const tau = vec3(...water.tint).add(0.03).mul(depth.mul(clarity));
    const poly = tau.mul(29.6).add(2.62).mul(tau).add(5.83).mul(tau).add(1);
    const gain = poly.div(poly.sub(dry.min(0.81).mul(0.475)));
    const wet = dry.mul(0.6).mul(gain).mul(tau.negate().exp());
    return mix(dry, wet, smoothstep(0, 0.06, depth));
}

/** Apply the return fit to the actual per-instance albedo before lighting. */
export function wetStones(mesh: InstancedMesh<BufferGeometry, MeshStandardNodeMaterial>, level: number, water: WaterConditions)
{
    if (!mesh.instanceColor) {return;}
    mesh.geometry.setAttribute("stoneColour", mesh.instanceColor);
    mesh.instanceColor = null;
    mesh.material.colorNode = wetBed(attribute("stoneColour", "vec3"), level, water);
}
