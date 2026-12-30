import { attribute, color, mix, mx_noise_float, normalWorldGeometry, positionWorld, smoothstep, transformNormalToView, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { AlwaysDepth, BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import type { Ridge } from "./highland-ridges.ts";
import { highlandRidges } from "./highland-ridges.ts";
import { highlandPlaces } from "./highland-road.ts";

// The mountains around the highlands. They keep their places in the world, so their bearing, their
// parallax and their reflection are right without a word about the camera.
//
// At ten kilometres one step of the depth buffer is a hundred metres, too coarse to sort one spur
// from the next. But every eye is inside both rings, so whatever is farther from their middle is also farther
// from the eye. The rows are therefore drawn from the crest down, over each other and before all else.

/** Both fronts, with fewer slopes or all of them. */
export function mountains(seed: number)
{
    const material = rock();
    const group = new Group();
    const built = new Map<boolean, Group>();
    const build = (detailed: boolean) =>
    {
        const { near, far } = highlandRidges(seed, detailed ? "high" : "low");
        const both = new Group().add(front(far, material, -2), front(near, material, -1));
        built.set(detailed, both);
        group.add(both);
        return both;
    };
    return {
        group,
        show: (detailed: boolean) =>
        {
            const shown = built.get(detailed) ?? build(detailed);
            for (const each of built.values()) {each.visible = each === shown;}
        },
    };
}

/** A ridge's triangles with the highest row first. */
export function crestFirst({ columns, indices }: Pick<Ridge, "columns" | "indices">): Uint16Array
{
    const row = 6 * columns;
    const ordered = new Uint16Array(indices.length);
    for (let start = 0; start < indices.length; start += row)
    {
        ordered.set(indices.subarray(start, start + row), indices.length - row - start);
    }
    return ordered;
}

function front(ridge: Ridge, material: MeshStandardNodeMaterial, order: number): Mesh
{
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(ridge.positions, 3));
    geometry.setAttribute("normal", new BufferAttribute(ridge.normals, 3));
    geometry.setAttribute("snow", new BufferAttribute(ridge.snow, 1));
    geometry.setIndex(new BufferAttribute(crestFirst(ridge), 1));
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    // The eye is always inside.
    mesh.frustumCulled = false;
    return mesh;
}

function rock(): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.96 });
    material.depthFunc = AlwaysDepth;
    const out = positionWorld.xz.sub(vec2(highlandPlaces.lake.x, highlandPlaces.lake.z));
    const away = out.length();
    const heading = out.div(away);
    // Relief between the vertices. It runs down the slope as water and ice do, so it is far longer
    // along the way out than across, and a pixel's worth of it never turns into bands along the wall.
    const relief = (at: Node<"vec2">, spurs: number, length: number) => mx_noise_float(vec3(at.x.mul(spurs), away.div(length), at.y.mul(spurs)));
    const gullies = (at: Node<"vec2">) => relief(at, 21, 2100).add(relief(at, 57, 900).mul(0.5)).add(relief(at, 140, 420).mul(0.25));
    // Radians to the side at which the slope across the gullies is measured.
    const side = 0.004;
    const across = vec2(heading.y.negate(), heading.x);
    const here = gullies(heading).toVar();
    const tilt = gullies(heading.add(across.mul(side))).sub(here).div(side);
    // The gullies are 170 m deep at most, less towards the foot.
    const depth = smoothstep(-150, 900, positionWorld.y).mul(140).add(30);
    const steepness = tilt.mul(depth).div(away);
    // Their walls stop short of upright, where only the blue of the sky would light them.
    const slope = across.mul(steepness.div(steepness.abs().mul(2).add(1)));
    const normal = normalWorldGeometry.sub(vec3(slope.x, 0, slope.y)).normalize();
    material.normalNode = transformNormalToView(normal);

    const grain = relief(heading, 260, 160);
    const height = positionWorld.y.add(here.mul(170));
    const stone = mix(color(0x3f3b37), color(0x67605a), here.mul(0.55).add(grain.mul(0.35)).add(0.5).clamp());
    const heath = mix(color(0x5c4a33), color(0x4c4d30), here.mul(0.7).add(0.5).clamp());
    // Plants give up with height and on steep faces.
    const bare = smoothstep(60, 480, height).max(smoothstep(0.88, 0.74, normal.y));
    // It lies in the gullies and slides off the spurs between them.
    const fallen = attribute<"float">("snow", "float");
    const snow = smoothstep(0.05, 0.25, fallen).mul(smoothstep(0.34, 0.5, fallen.sub(here.mul(0.3)).add(grain.mul(0.1)).sub(smoothstep(0.82, 0.6, normal.y).mul(0.5))));
    material.colorNode = mix(mix(heath, stone, bare), color(0xc2cedd), snow);
    return material;
}
