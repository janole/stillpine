import { attribute, dFdx, dFdy, float, hash, mix, mx_noise_float, normalWorld, positionWorld, smoothstep, texture, transformNormalToView, uint, vec2, vec3 } from "three/tsl";
import type { CompressedTexture, Node } from "three/webgpu";

import type { Layer, LayerContext } from "./layer.ts";
import { createRandom } from "./noise.ts";
import type { Scans } from "./scans.ts";

// CC0 1.0 scans from https://ambientcg.com/a/Ground077, https://ambientcg.com/a/Gravel009
// and https://ambientcg.com/a/Moss001. Keep the underlying palette, contact shade and tyre wear.
type Ground = NonNullable<LayerContext["ground"]>;

/** Dress the finished terrain so switching back restores every layer, including the lake bed. */
export const tilingLayer: Layer = {
    name: "tiling",
    add: ({ ground, scans, terrain, fx }) =>
    {
        if (!ground || !scans) {return undefined;}
        const { material } = ground;
        const { colorNode, roughnessNode, normalNode } = material;
        const procedural = { colorNode, roughnessNode, normalNode };
        const plain = scannedGround(ground, scans);
        const stochastic = scannedGround(ground, scans, terrain.seed);
        function apply()
        {
            const option = fx.option("tiling");
            Object.assign(material, option === "stochastic" ? stochastic : option === "plain" ? plain : procedural);
            material.needsUpdate = true;
        }
        fx.watch("tiling", apply);
        apply();
        return undefined;
    },
};

// An equilateral triangle's corners are the three nearest hex centres. Across an edge
// the third weight vanishes and both triangles use the same two offsets.
function hexSampler(uv: Node<"vec2">, seed: number)
{
    const y = uv.y.mul(2 / Math.sqrt(3));
    const grid = vec2(uv.x.sub(y.mul(0.5)), y).mul(1.7);
    const cell = grid.floor();
    const f = grid.fract();
    const diagonal = f.x.add(f.y);
    const upper = diagonal.greaterThan(1);
    const weights = vec3(diagonal.sub(1).abs(), upper.select(f.y.oneMinus(), f.x), upper.select(f.x.oneMinus(), f.y));
    // Sharpen the blend to keep leaf and stone edges distinct.
    const sharp = weights.mul(weights).mul(weights);
    const w = sharp.div(sharp.x.add(sharp.y).add(sharp.z));
    function offset(vertex: Node<"vec2">)
    {
        const key = vertex.x.add(vertex.y.mul(2048)).toInt().toUint().bitXor(uint(seed >>> 0));
        return uv.add(vec2(hash(key), hash(key.add(uint(0x9e3779b9)))));
    }
    const a = offset(cell.add(upper.select(1, 0)));
    const b = offset(cell.add(vec2(1, 0)));
    const c = offset(cell.add(vec2(0, 1)));
    // Offsets jump at cell boundaries. Only the continuous UVs determine the mip.
    const dx = dFdx(uv);
    const dy = dFdy(uv);
    return (map: CompressedTexture) => texture(map, a).grad(dx, dy).rgb.mul(w.x)
        .add(texture(map, b).grad(dx, dy).rgb.mul(w.y))
        .add(texture(map, c).grad(dx, dy).rgb.mul(w.z));
}

function scannedGround({ material, roadCover }: Ground, scans: Scans["sets"], seed?: number)
{
    const xz = positionWorld.xz;
    const uv = xz.div(1.8);
    const sample = seed === undefined ? (map: CompressedTexture) => texture(map, uv).rgb : hexSampler(uv, seed);
    const road = roadCover ?? float(0);
    const surface = attribute("surface", "vec4");
    const land = smoothstep(0.4, 2, surface.w);
    const { litter, gravel, moss } = scans;
    // Divide out the scans' approximate linear means before tinting with the local ground.
    const duff = sample(litter.colour).div(vec3(0.48, 0.20, 0.065));
    const chips = sample(gravel.colour).div(0.37);
    let detail = mix(duff, chips, road);
    const packed = mix(sample(litter.surface), sample(gravel.surface), road);
    let roughness = packed.g;
    let relief = mix(sample(litter.normal), sample(gravel.normal), road).mul(2).sub(1);
    if (seed !== undefined)
    {
        const random = createRandom(seed + 711);
        const noise = (scale: number) => mx_noise_float(xz.mul(scale).add(vec2(random() * 128, random() * 128)));
        const tone = noise(0.13).mul(vec3(0.38, 0.30, 0.22)).add(1);
        const damp = smoothstep(0.04, 0.56, noise(0.27).add(surface.z.mul(0.45)).add(noise(1.3).mul(0.24)));
        const growth = smoothstep(0.12, 0.6, noise(0.5).add(damp.mul(0.32)).add(noise(3).mul(0.24))).mul(road.oneMinus());
        const green = sample(moss.colour).mul(vec3(1.9, 4.2, 4.3));
        detail = mix(detail, green, growth).mul(tone).mul(damp.mul(-0.34).add(1));
        // Cushion the relief and dull the sheen without two more texture bindings.
        relief = relief.mul(growth.mul(-0.65).add(1));
        roughness = mix(roughness.add(noise(0.21).mul(0.14)).sub(damp.mul(0.33)), 0.94, growth);
    }
    const colour = material.colorNode.mul(detail.clamp(0.1, 3.5)).mul(packed.r.mul(0.5).add(0.5));
    const base = material.normalNode ?? transformNormalToView(normalWorld);
    // Images start at v=0 along -Z. OpenGL tangent +Y points up the image.
    const normal = transformNormalToView(normalWorld.add(vec3(relief.x, 0, relief.y.negate())).normalize());
    const original = material.roughnessNode ?? float(material.roughness);
    return {
        colorNode: mix(material.colorNode, colour, land.mul(0.84)),
        roughnessNode: mix(original, roughness.clamp(0.18, 1), land.mul(0.75)),
        normalNode: mix(base, normal, land.mul(0.85)).normalize(),
    };
}
