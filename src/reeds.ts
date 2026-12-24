import { attribute, dot, mix, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, uniform, uv, vec2, vec3 } from "three/tsl";
import type { InstancedMesh, Node } from "three/webgpu";
import { DoubleSide, InstancedBufferAttribute, MeshBasicNodeMaterial, PlaneGeometry, RedFormat } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { cutOut } from "./cut-out.ts";
import { instanced } from "./instances.ts";
import type { packReeds } from "./lake-instances.ts";
import { lakeMap } from "./lake-map.ts";
import type { Layer } from "./layer.ts";
import { kinds, variants } from "./reed-placement.ts";
import { reedAtlas } from "./reed-textures.ts";
import { wetBed } from "./water-optics.ts";
import { horizon } from "./world-tile.ts";

/** Rooted shoreline fans. Keep the two crossed faces nearby and a single silhouette across the lake. */
export const reedsLayer: Layer = {
    name: "reeds",
    add: context =>
    {
        const { terrain, settings, lakes, waterDepth } = context;
        const mode = settings.water.reeds;
        if (!mode || mode === "off") {return undefined;}
        const density = settings.water.reflection !== "planar" && !settings.off.includes("lake") ? lakeMap(RedFormat) : undefined;
        if (density) {context.reedCover = cover(density);}

        const clock = uniform(0);
        const strength = uniform(settings.water.wind).onFrameUpdate(() => settings.water.wind);
        const wind = vec2(breeze.x, breeze.z);
        const phase = dot(positionLocal.xz, wind);
        const wave = sin(phase.sub(clock.mul(breeze.rate))).add(sin(phase.mul(4.6).sub(clock.mul(4.3))).mul(0.27));
        const sway = positionGeometry.y.pow(2).mul(wave).mul(strength).mul(0.046);
        const image = texture(reedAtlas(terrain.seed), uv().add(attribute("tile", "vec2")).div(vec2(variants, kinds.length)));
        const tint = context.palette.swatch("reeds", 0xffffff);
        const wet = settings.water.shallows === "alpha" && !settings.off.includes("lake");
        const material = new MeshBasicNodeMaterial({ side: DoubleSide });
        material.positionNode = positionLocal.add(vec3(breeze.x, 0, breeze.z).mul(sway));
        material.colorNode = cutOut(image, 0.28, rgb =>
        {
            const dry = rgb.mul(tint).mul(mix(0.42, 1.15, smoothstep(0, 0.85, uv().y)));
            return wet ? wetBed(dry, waterDepth.any, settings.water) : dry;
        });

        // A cell shares its distance decision in both passes. The first face
        // stays in place at the switch, roughly parallel to the shoreline.
        const cutoff = mode === "dense" ? 48 : 20;
        lakes.push(function* ({ lake, data })
        {
            const cells: InstancedMesh[] = [];
            for (const cell of data.reeds)
            {
                const mesh = cards(cell, material);
                cells.push(mesh);
                yield mesh;
            }
            const release = data.reedDensity && density?.show({ ...data.reedDensity, perMetre: 2 }, lake);
            return {
                release,
                update: ({ eye }) =>
                {
                    for (const mesh of cells)
                    {
                        if (!mesh.boundingSphere) {continue;}
                        const { x, z } = mesh.boundingSphere.center;
                        const distance = Math.hypot(eye[0] - x, eye[2] - z);
                        const extra = Math.min(1, Math.max(0, (cutoff - distance) / 6));
                        mesh.count = Math.round(mesh.instanceMatrix.count * (1 + extra) / 2);
                        mesh.visible = distance < horizon + mesh.boundingSphere.radius;
                    }
                },
            };
        });
        return ({ time }) => { clock.value = time; };
    },
};

function cards(cell: ReturnType<typeof packReeds>[number], material: MeshBasicNodeMaterial)
{
    const plane = new PlaneGeometry(1, 1, 1, 4).translate(0, 0.5, 0);
    plane.setAttribute("tile", new InstancedBufferAttribute(cell.tiles, 2));
    const mesh = instanced(plane, material, cell);
    if (mesh.boundingSphere) {mesh.boundingSphere.radius += 0.2;}
    return mesh;
}

// Probe the reflected ray at mid-stem and soften the shadow at grazing
// angles where that estimate is least local.
function cover(density: ReturnType<typeof lakeMap>)
{
    return (ray: Node<"vec3">) =>
    {
        const point = positionWorld.xz.add(ray.xz.mul(0.65).div(ray.y.max(0.08)));
        return density.at(point).r.mul(smoothstep(0, 0.1, ray.y));
    };
}
