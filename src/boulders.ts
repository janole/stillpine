import { attribute, mix, normalWorld, positionLocal, positionWorld, smoothstep, texture, transformNormalToView, uniform, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { MeshStandardNodeMaterial, Vector2 } from "three/webgpu";

import { boulderShape, boulderSolids } from "./boulder-shape.ts";
import type { Boulder } from "./dense-stretch.ts";
import { boulderSizes } from "./dense-stretch.ts";
import { pack } from "./instances.ts";
import type { Layer, LayerContext } from "./layer.ts";
import { bumps, noiseMap } from "./noise-map.ts";
import { plantPool } from "./plant-pool.ts";
import { snowHold, snowLies, snowMaterial, snowPatches } from "./snow-cover.ts";
import { soakedTints, wetMaterial } from "./wet-surfaces.ts";
import { walkRocks } from "./world-tile.ts";

// The mossy boulders and ledges of `?fx=stretch:dense`, and the bare granite of open country. Each shape
// is one draw near the eye and a simpler one farther off, for all rocks in reach.

/** Metres from the eye at which a rock changes to its simpler shape. */
const detailed = 16;
const stride = 2;
/** Where a rock of open country has sunk out of sight, in metres from the eye: at first for a small one, before the detailed ground ends for a large one. */
const reach = [45, 160] as const;

/** Rocks on the resident walk, and beyond it as the streamed tiles bring them. */
export const bouldersLayer: Layer = {
    name: "boulders",
    add: context =>
    {
        const { terrain, tiles, scene, solids } = context;
        if (!terrain.dense && terrain.wooded) {return undefined;}
        const walked = walkRocks(terrain);
        solids.push(...boulderSolids(walked, terrain.seed, terrain.height));
        const placed = new Map<unknown, readonly Boulder[]>([["walk", walked]]);
        const eye = uniform(new Vector2());
        const material = rock(context, eye);
        const shapes = boulderSizes.map((_, shape) =>
        {
            const pool = (near: boolean) => plantPool(scene, boulderShape(shape, terrain.seed, near), material, true);
            return { near: pool(true), far: pool(false) };
        });
        let filled = "";
        let version = 0;
        tiles.push(({ tile, rocks }) =>
        {
            if (!rocks.length) {return undefined;}
            placed.set(tile, rocks);
            version++;
            return () =>
            {
                placed.delete(tile);
                version++;
            };
        });
        return ({ eye: [x, , z] }) =>
        {
            eye.value.set(x, z);
            const [i, j] = [Math.round(x / stride), Math.round(z / stride)];
            const state = [i, j, version].join();
            if (state === filled) {return;}
            filled = state;
            const all = [...placed.values()].flat().filter(boulder => terrain.wooded || Math.hypot(boulder.x - x, boulder.z - z) < limitOf(boulder) + 2 * stride);
            for (const [shape, { near, far }] of shapes.entries())
            {
                const group = all.filter(boulder => boulder.shape === shape);
                const batch = laid(group, terrain.height);
                near.clear();
                far.clear();
                for (const [n, boulder] of group.entries())
                {
                    (Math.hypot(boulder.x - i * stride, boulder.z - j * stride) < detailed + 2 * boulder.scale ? near : far).push(batch, n);
                }
                near.commit();
                far.commit();
            }
        };
    },
};

function limitOf({ scale, shape }: Boulder): number
{
    return Math.min(reach[1], reach[0] + 100 * scale * (boulderSizes[shape]?.[1] ?? 1));
}

function laid(rocks: readonly Boulder[], height: LayerContext["terrain"]["height"])
{
    return {
        ...pack(rocks, ({ x, z, turn, scale, tone }, transform, tint) =>
        {
            transform.position.set(x, height(x, z), z);
            transform.rotation.set(0, turn, 0);
            transform.scale.setScalar(scale);
            tint.setRGB(0.84 + 0.3 * tone, 0.86 + 0.26 * tone, 0.86 + 0.24 * tone);
        }),
        roots: Float32Array.from(rocks.flatMap(boulder => [boulder.x, height(boulder.x, boulder.z), boulder.z, limitOf(boulder)])),
    };
}

function rock({ palette, wetness, snowCover, terrain }: LayerContext, eye: Node<"vec2">): MeshStandardNodeMaterial
{
    const grain = noiseMap(terrain.seed + 677);
    // Taken from the three sides by how squarely each faces the surface.
    const share = normalWorld.abs().pow(vec3(4));
    const weights = share.div(share.x.add(share.y).add(share.z));
    const sampled = (scale: number): Node<"float"> => texture(grain, positionWorld.zy.mul(scale)).r.mul(weights.x)
        .add(texture(grain, positionWorld.xz.mul(scale)).r.mul(weights.y)).add(texture(grain, positionWorld.xy.mul(scale)).r.mul(weights.z));
    const coarse = sampled(0.3).toVar();
    const fine = sampled(1.4).mul(0.45).add(sampled(9.3).mul(0.55)).toVar();
    // Grey granite: dark mica, pale feldspar, and lichen in round patches.
    const stone = mix(vec3(0.15, 0.154, 0.15), vec3(0.265, 0.268, 0.26), smoothstep(0.22, 0.8, fine.mul(0.62).add(coarse.mul(0.38))));
    const lichen = smoothstep(0.6, 0.72, coarse.add(fine.mul(0.22)));
    // Out in the wind the rock is warmer and carries more lichen than moss.
    const bare = terrain.wooded ? mix(stone, vec3(0.3, 0.315, 0.27), lichen.mul(0.3)) : mix(stone.mul(vec3(1.1, 1, 0.9)), vec3(0.36, 0.345, 0.25), lichen.mul(0.38));
    const pile = fine.mul(0.6).add(coarse.mul(0.4)).toVar();
    const green = mix(palette.swatch("moss", 0x1c2a15, 0x1a2514), palette.swatch("moss", 0x4c6028, 0x42542a), smoothstep(0.3, 0.75, pile));
    // The attribute draws the outline and the grain frays it.
    const [bareBelow, fullAbove] = terrain.wooded ? [0.4, 0.53] : [1.02, 1.2];
    const moss = smoothstep(bareBelow, fullAbove, attribute<"float">("moss", "float").add(fine.sub(0.5).mul(0.55)));
    const material = new MeshStandardNodeMaterial();
    // Where it meets the ground, neither the sky nor the sun gets at it.
    const foot = smoothstep(-0.05, 0.4, positionWorld.y.sub(attribute<"vec4">("root", "vec4").y)).mul(0.6).add(0.4);
    material.colorNode = mix(bare, green.mul(pile.mul(0.7).add(0.55)), moss).mul(foot);
    material.roughnessNode = mix(0.82, 1, moss);
    const root = attribute<"vec4">("root", "vec4");
    const sunk = smoothstep(root.w.mul(0.82), root.w, root.xz.sub(eye).length());
    material.positionNode = terrain.wooded ? positionLocal : mix(positionLocal, root.xyz.sub(vec3(0, 0.2, 0)), sunk);
    const wrapped = positionWorld.xz.add(normalWorld.xz.mul(positionWorld.y).mul(1.2));
    material.normalNode = transformNormalToView(normalWorld.add(bumps(grain, wrapped.mul(5.5)).mul(moss.mul(0.6).add(0.4))).normalize());
    wetMaterial(wetness, material, soakedTints.stone, 0.38, moss.oneMinus().mul(0.6).add(0.4));
    snowMaterial(snowCover, material, snowLies(snowCover.node, snowHold(), snowPatches(0.3)));
    return material;
}
