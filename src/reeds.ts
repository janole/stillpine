import { attribute, dot, mix, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, uniform, uv, vec2, vec3 } from "three/tsl";
import type { Node } from "three/webgpu";
import { Color, DataTexture, DoubleSide, InstancedBufferAttribute, InstancedMesh, LinearFilter, MeshBasicNodeMaterial, Object3D, PlaneGeometry, RedFormat } from "three/webgpu";

import { breeze } from "./breeze.ts";
import { shoreRocks } from "./lakebed-placement.ts";
import type { Layer } from "./layer.ts";
import type { Clump } from "./reed-placement.ts";
import { placeReeds } from "./reed-placement.ts";
import { kinds, reedAtlas, variants } from "./reed-textures.ts";
import type { Terrain } from "./terrain.ts";
import { wetBed } from "./water-optics.ts";

/** Rooted shoreline fans. Keep the two crossed faces nearby and a single silhouette across the lake. */
export const reedsLayer: Layer = {
    name: "reeds",
    add: context =>
    {
        const { terrain, water, settings, views, scene, ground } = context;
        const mode = settings.water.reeds;
        if (!mode || mode === "off") {return undefined;}
        const rocks = [...shoreRocks(terrain, water), ...(context.bedStones ?? [])];
        const plants = placeReeds(terrain, water, ground?.meshHeight ?? terrain.height, views.shore, rocks);
        if (settings.water.reflection !== "planar" && !settings.off.includes("lake")) {context.reedCover = cover(terrain, plants);}

        const clock = uniform(0);
        const strength = uniform(settings.water.wind).onFrameUpdate(() => settings.water.wind);
        const wind = vec2(breeze.x, breeze.z);
        const phase = dot(positionLocal.xz, wind);
        const wave = sin(phase.sub(clock.mul(breeze.rate))).add(sin(phase.mul(4.6).sub(clock.mul(4.3))).mul(0.27));
        const sway = positionGeometry.y.pow(2).mul(wave).mul(strength).mul(0.046);
        const image = texture(reedAtlas(terrain.seed), uv().add(attribute("tile", "vec2")).div(vec2(variants, kinds.length)));
        const dry = image.rgb.mul(context.palette.swatch("reeds", 0xffffff)).mul(mix(0.42, 1.15, smoothstep(0, 0.85, uv().y)));
        const wet = settings.water.shallows === "alpha" && !settings.off.includes("lake");
        const material = new MeshBasicNodeMaterial({ side: DoubleSide, alphaTest: 0.28 });
        material.positionNode = positionLocal.add(vec3(breeze.x, 0, breeze.z).mul(sway));
        material.colorNode = wet ? wetBed(dry, water.meanLevel, settings.water) : dry;
        material.opacityNode = image.a;

        // A cell shares its distance decision in both passes. The first face
        // stays in place at the switch, roughly parallel to the shoreline.
        const cells = new Map<string, Clump[]>();
        for (const plant of plants)
        {
            const key = Math.floor(plant.x / 10) + "," + Math.floor(plant.z / 10);
            const cell = cells.get(key) ?? [];
            cell.push(plant);
            cells.set(key, cell);
        }
        const batches = [...cells.values()].map(cell =>
        {
            const mesh = cards(cell, terrain, material);
            scene.add(mesh);
            return mesh;
        });
        const cutoff = mode === "dense" ? 48 : 20;
        return ({ time, eye }) =>
        {
            clock.value = time;
            for (const mesh of batches)
            {
                if (!mesh.boundingSphere) {continue;}
                const { x, z } = mesh.boundingSphere.center;
                const distance = Math.hypot(eye[0] - x, eye[2] - z);
                const extra = Math.min(1, Math.max(0, (cutoff - distance) / 6));
                mesh.count = Math.round(mesh.instanceMatrix.count * (1 + extra) / 2);
            }
        };
    },
};

function cards(cell: Clump[], { lake }: Terrain, material: MeshBasicNodeMaterial)
{
    const plane = new PlaneGeometry(1, 1, 1, 4).translate(0, 0.5, 0);
    const mesh = new InstancedMesh(plane, material, cell.length * 2);
    const tile = new InstancedBufferAttribute(new Float32Array(mesh.count * 2), 2);
    plane.setAttribute("tile", tile);
    const transform = new Object3D();
    for (const side of [0, 1])
    {
        cell.forEach(({ x, y, z, height, turn, tone, kind }, index) =>
        {
            const i = index + side * cell.length;
            tile.setXY(i, (Math.floor(turn * variants / Math.PI) + side) % variants, kinds.indexOf(kind));
            transform.rotation.y = Math.atan2(x - lake.x, z - lake.z) + (turn - Math.PI / 2) * 0.45 + side * Math.PI / 2;
            transform.position.set(x, y - 0.09, z);
            transform.scale.set(kind === "sedge" ? 0.7 : 1, height + 0.09, 1);
            transform.updateMatrix();
            mesh.setMatrixAt(i, transform.matrix);
            mesh.setColorAt(i, new Color(tone, tone, tone));
        });
    }
    mesh.computeBoundingSphere();
    if (mesh.boundingSphere) {mesh.boundingSphere.radius += 0.2;}
    return mesh;
}

// Half-metre density field. Probe the reflected ray at mid-stem and
// soften the shadow at grazing angles where that estimate is least local.
function cover({ lake }: Terrain, plants: Clump[])
{
    const size = 4 * (lake.radius + 20);
    const data = new Uint8Array(size * size);
    for (const plant of plants)
    {
        const x = Math.floor(size / 2 + 2 * (plant.x - lake.x));
        const z = Math.floor(size / 2 + 2 * (plant.z - lake.z));
        for (let i = -1; i <= 1; i++)
        {
            for (let j = -1; j <= 1; j++)
            {
                const n = (z + j) * size + x + i;
                data[n] = Math.min(205, (data[n] ?? 0) + plant.height * 28 / (1 + i * i + j * j));
            }
        }
    }
    const map = new DataTexture(data, size, size, RedFormat);
    map.minFilter = map.magFilter = LinearFilter;
    map.needsUpdate = true;
    return (ray: Node<"vec3">) =>
    {
        const point = positionWorld.xz.sub(vec2(lake.x, lake.z)).add(ray.xz.mul(0.65).div(ray.y.max(0.08)));
        return texture(map, point.mul(2 / size).add(0.5)).r.mul(smoothstep(0, 0.1, ray.y));
    };
}
