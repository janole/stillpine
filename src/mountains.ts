import { attribute, cameraPosition, color, float, fwidth, mix, mx_noise_float, normalWorldGeometry, positionWorld, smoothstep, transformNormalToView, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { AlwaysDepth, BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardNodeMaterial } from "three/webgpu";

import { countryPaint } from "./country-paint.ts";
import type { Ridge } from "./highland-ridges.ts";
import { highlandRidges } from "./highland-ridges.ts";
import type { LayerContext } from "./layer.ts";
import { snowColour, snowLies, snowMaterial } from "./snow-cover.ts";

// The mountains around the highlands. They keep their places in the world, so their bearing, their
// parallax and their reflection are right without a word about the camera.
//
// At ten kilometres one step of the depth buffer is a hundred metres, too coarse to sort one spur
// from the next. But every eye is inside both rings, so whatever is farther from their middle is also farther
// from the eye. The rows are therefore drawn from the crest down, over each other and before all else.
//
// The triangles carry the massifs, their arms and their benches. The material adds what is smaller:
// gullies that follow the way down from each summit, broken rock and layers. Each fades out
// before it is finer than a pixel. Heath climbs the foothills and gives way to scree, then rock.

/** Both fronts, with fewer slopes or all of them. */
export function mountains(seed: number, palette: LayerContext["palette"], snowCover: LayerContext["snowCover"])
{
    const material = rock(palette, snowCover);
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
    geometry.setAttribute("shelter", new BufferAttribute(ridge.shelter, 1));
    geometry.setAttribute("fall", new BufferAttribute(ridge.fall, 3));
    geometry.setIndex(new BufferAttribute(crestFirst(ridge), 1));
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    // The eye is always inside.
    mesh.frustumCulled = false;
    return mesh;
}

function rock(palette: LayerContext["palette"], snowCover: LayerContext["snowCover"]): MeshStandardNodeMaterial
{
    const material = new MeshStandardNodeMaterial({ roughness: 0.96 });
    material.depthFunc = AlwaysDepth;
    const shape = normalWorldGeometry;
    const view = positionWorld.sub(cameraPosition);
    const away = view.length();
    const ray = view.div(away);
    // Metres of slope under a pixel. From the angle between pixels, which has no steps at the
    // edges of triangles. A face seen from the side has more of its slope in each.
    const pixel = fwidth(ray).length().mul(0.7).mul(away).div(ray.dot(shape).abs().max(0.45)).toVar();
    /** Fades out what repeats after `size` metres before a pixel can miss any of it. */
    const legible = (size: number) => smoothstep(0.5, 0.2, pixel.div(size));

    // Where a face is cut by gullies and where it stands in layers. The rest is one broken wall.
    const kind = mx_noise_float(positionWorld.div(vec3(1900, 2600, 1900))).toVar();
    const layered = smoothstep(0.12, -0.3, kind);
    const fall = attribute<"vec3">("fall", "vec3");
    const run = fall.z.max(150);
    // Water has no one way down between two summits.
    const gullied = smoothstep(0.8, 0.97, fall.xy.length()).mul(smoothstep(-0.35, 0.25, kind).mul(0.75).add(0.25)).toVar();
    const crags = legible(400).mul(16);
    const blocks = legible(140).mul(9);
    const cracks = legible(52).mul(5);
    const gullies = smoothstep(0.5, 0.2, pixel.mul(7).div(run)).mul(gullied).mul(run.mul(0.05).min(80));
    const runnels = smoothstep(0.5, 0.2, pixel.mul(19).div(run)).mul(gullied).mul(run.mul(0.016).min(26));
    const ledges = legible(110).mul(layered).mul(9);
    const creased = (at: Node<"vec3">) => mx_noise_float(at).abs().mul(-2).add(0.5);
    const channels = (off: Node<"vec3">) =>
    {
        const aside = off.xz.sub(fall.xy.mul(off.xz.dot(fall.xy)));
        const at = fall.xy.add(aside.div(run));
        // They wander and join on the way down.
        const down = positionWorld.y.add(off.y).div(480).add(positionWorld.x.div(3000));
        return creased(vec3(at.x.mul(7), down, at.y.mul(7))).mul(gullies)
            .add(creased(vec3(at.x.mul(19), down.mul(1.3), at.y.mul(19))).mul(runnels));
    };
    /** Metres that the rock stands out from the drawn slope, a step away. In the round, so no face stretches it. */
    const relief = (off: Node<"vec3">) =>
    {
        const at = positionWorld.add(off);
        return creased(at.div(430)).mul(crags)
            .add(creased(at.div(150)).mul(blocks))
            .add(creased(at.div(52)).mul(cracks))
            .add(channels(off))
            .add(creased(at.div(vec3(900, 120, 900))).mul(ledges));
    };
    const here = relief(vec3(0)).toVar();
    const across = vec3(shape.z.add(1e-4), 0, shape.x.negate()).normalize();
    const uphill = shape.cross(across);
    const step = pixel.max(6);
    const slope = (along: Node<"vec3">) => relief(along.mul(step)).sub(here).div(step);
    const rough = smoothstep(80, 420, positionWorld.y).mul(0.75).add(0.25);
    const tilt = across.mul(slope(across)).add(uphill.mul(slope(uphill))).mul(rough).toVar();
    // Walls stop short of upright, where only the blue of the sky would light them.
    const normal = shape.sub(tilt.div(tilt.length().mul(0.6).add(1))).normalize().toVar();
    material.normalNode = transformNormalToView(normal);

    const shelter = attribute<"float">("shelter", "float");
    const grain = here.div(70).clamp(-1, 1);
    const patches = mx_noise_float(positionWorld.div(260).add(9)).mul(legible(260)).toVar();
    const height = positionWorld.y.add(patches.mul(90)).toVar();
    const heath = countryPaint(palette, legible)(float(0), float(50), float(1));
    const scree = mix(color(0x6b6455), color(0x857d72), patches.add(0.5).clamp());
    const beds = mx_noise_float(positionWorld.div(vec3(1500, 130, 1500)).add(3)).mul(legible(130));
    const stone = mix(color(0x3a3733), color(0x706a63), grain.mul(0.4).add(kind.mul(0.4)).add(beds.mul(0.6)).add(0.45).clamp());
    // Stones gather below the walls and reach down into the heath along the gullies.
    const stony = smoothstep(280, 860, height.add(shelter.mul(160)).add(grain.mul(60)));
    const wall = smoothstep(0.82, 0.66, normal.y.add(patches.mul(0.09))).mul(smoothstep(190, 520, height));
    const land = mix(mix(heath, scree, stony), stone, wall);
    // Snow thins out downwards. It stays longest in the gullies and on ledges, and slides off walls.
    const cold = smoothstep(620, 1650, height.add(shelter.sub(0.5).mul(380).sub(grain.mul(260))));
    const hold = smoothstep(0.5, 0.88, normal.y).mul(0.85).add(shelter.mul(0.4)).sub(grain.mul(0.18));
    const snow = smoothstep(0.36, 0.66, cold.mul(0.85).add(hold.mul(0.55)).sub(0.28)).mul(smoothstep(0, 0.12, cold));
    material.colorNode = mix(land, color(0xb4c1d1), snow);
    // Fresh snow reaches the foothills, as white as on the land before them.
    const fresh = snowLies(snowCover.node, smoothstep(0.5, 0.85, normal.y), patches.mul(0.4).add(grain.mul(0.3)).add(0.45));
    snowMaterial(snowCover, material, fresh, mix(snowColour, color(0xb4c1d1), smoothstep(150, 800, height)));
    return material;
}
