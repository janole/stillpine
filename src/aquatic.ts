import { attribute, dot, positionLocal, sin, uniform, vec2, vec3 } from "three/tsl";
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, MeshBasicNodeMaterial, Object3D } from "three/webgpu";

import type { Root, Species } from "./aquatic-placement.ts";
import { lilyPads, rootedPlants } from "./aquatic-placement.ts";
import { breeze } from "./breeze.ts";
import { shoreRocks } from "./lakebed-placement.ts";
import type { Layer } from "./layer.ts";
import { blossoms, padField } from "./lilies.ts";
import { wetBed } from "./water-optics.ts";

/** Submerged foliage writes opaque depth before the water takes its scene copy. */
export const aquaticLayer: Layer = {
    name: "aquatic",
    add: context =>
    {
        const { terrain, water, settings, scene, ground, views } = context;
        const mode = settings.water.aquatic;
        if (!mode || mode === "off") {return undefined;}
        const sparse = mode === "sparse";
        const stones = [...shoreRocks(terrain, water), ...(context.bedStones ?? [])];
        const lake = !settings.off.includes("lake");
        const clock = uniform(0);
        const tint = context.palette.swatch("aquatic", 0xffffff);
        const stands: InstancedMesh[] = [];
        if (!lake || settings.water.shallows === "alpha")
        {
            const roots = rootedPlants(terrain, water, ground?.meshHeight ?? terrain.height, stones, sparse);
            const wind = uniform(settings.water.wind).onFrameUpdate(() => settings.water.wind);
            const phase = dot(positionLocal.xz, vec2(breeze.x, breeze.z)).mul(0.5).sub(clock.mul(breeze.rate * 0.32));
            const sway = attribute("bend", "float").mul(sin(phase)).mul(wind).mul(0.024);
            const material = new MeshBasicNodeMaterial({ side: DoubleSide });
            material.positionNode = positionLocal.add(vec3(breeze.x, 0, breeze.z).mul(sway));
            const leaf = attribute("leaf", "vec3").mul(tint);
            material.colorNode = lake ? wetBed(leaf, water.meanLevel, settings.water) : leaf;
            stands.push(...plantCells(roots, material));
            for (const mesh of stands) {scene.add(mesh);}
        }
        if (!lake) {return ({ time }) => {clock.value = time;};}
        const { centre, pads } = lilyPads(terrain.seed, water, views.shore, stones, sparse);
        if (pads.length)
        {
            const field = padField(centre, pads);
            context.pads = { ...field, colour: field.colour.mul(tint) };
        }
        const flowers = blossoms(pads);
        for (const { mesh } of flowers) {scene.add(mesh);}
        return ({ time, eye }) =>
        {
            clock.value = time;
            // Thin whole cells beyond the grazing angle where reflection hides the bed.
            for (const mesh of stands)
            {
                const bounds = mesh.boundingSphere;
                if (!bounds) {continue;}
                const distance = Math.hypot(eye[0] - bounds.center.x, eye[2] - bounds.center.z) - bounds.radius;
                mesh.count = Math.round(mesh.instanceMatrix.count * Math.min(1, Math.max(0, (30 - distance) / 10)));
                mesh.visible = mesh.count > 0;
            }
            for (const { mesh, x, z } of flowers)
            {
                mesh.position.y = water.surface(x, z, time).height;
            }
        };
    },
};

function plantCells(roots: Root[], material: MeshBasicNodeMaterial)
{
    const stands = [];
    const cells = new Map<string, Root[]>();
    for (const root of roots)
    {
        const key = root.kind + "," + Math.floor(root.x / 12) + "," + Math.floor(root.z / 12);
        const cell = cells.get(key) ?? [];
        cell.push(root);
        cells.set(key, cell);
    }
    const shapes = new Map<Species, BufferGeometry>();
    for (const cell of cells.values())
    {
        const first = cell[0];
        if (!first) {continue;}
        const geometry = shapes.get(first.kind) ?? foliage(first.kind);
        shapes.set(first.kind, geometry);
        const mesh = stand(geometry, cell, material);
        mesh.computeBoundingSphere();
        stands.push(mesh);
    }
    return stands;
}

function stand(geometry: BufferGeometry, roots: Root[], material: MeshBasicNodeMaterial)
{
    const mesh = new InstancedMesh(geometry, material, roots.length);
    const transform = new Object3D();
    for (const [i, plant] of roots.entries())
    {
        const { x, y, z, height, turn, tone } = plant;
        transform.position.set(x, y - 0.012, z);
        transform.rotation.y = turn;
        transform.scale.set(tone, height, tone);
        transform.updateMatrix();
        mesh.setMatrixAt(i, transform.matrix);
        mesh.setColorAt(i, new Color(tone, tone, tone));
    }
    return mesh;
}

// All four silhouettes share a unit vertical span. Leaf widths stay in metres.
function foliage(kind: Species)
{
    const positions: number[] = [];
    const colours: number[] = [];
    const bend: number[] = [];
    const short = kind === "quillwort" || kind === "shoreweed";
    const green = new Color({ quillwort: 0x749638, shoreweed: 0x96a83c, pondweed: 0x84983d, milfoil: 0x836931 }[kind]);
    function blade(angle: number, base: number, reach: number, rise: number, width: number)
    {
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        function vertex(t: number, side: number)
        {
            const y = base + rise * (1.4 * t - 0.4 * t * t);
            bend.push(y * y * (short ? 0.095 : 1));
            positions.push(dx * reach * t - dz * side, y, dz * reach * t + dx * side);
            colours.push(...green.clone().multiplyScalar((0.3 + y) * (side > 0 ? 1.15 : 0.88)).toArray());
        }
        vertex(0, 0); vertex(0.45, width); vertex(0.45, -width);
        vertex(0.45, -width); vertex(0.45, width); vertex(1, 0);
    }
    if (short)
    {
        for (let i = 0; i < 12; i++)
        {
            blade(i * 2.4, 0, 0.014 + i * 0.006, 1 - i * 0.053, kind === "quillwort" ? 0.004 : 0.008);
        }
    }
    else
    {
        blade(0, 0, 0, 1, 0.006);
        blade(Math.PI / 2, 0, 0, 1, 0.006);
        for (let i = 0; i < 16; i++)
        {
            const y = 0.12 + i * 0.05;
            if (kind === "pondweed") {blade(i * 2.4, y, 0.105, 0.12, 0.017);}
            else
            {
                for (let j = 0; j < 5; j++) {blade(i + j * 1.257, y, 0.064, 0.049, 0.004);}
            }
        }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("bend", new Float32BufferAttribute(bend, 1));
    geometry.setAttribute("leaf", new Float32BufferAttribute(colours, 3));
    return geometry;
}
