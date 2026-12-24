import { attribute, dot, positionLocal, sin, uniform, vec2, vec3 } from "three/tsl";
import type { InstancedMesh } from "three/webgpu";
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, MeshBasicNodeMaterial, MeshStandardNodeMaterial, RGBAFormat } from "three/webgpu";

import type { Species } from "./aquatic-placement.ts";
import { padSheet } from "./aquatic-placement.ts";
import { breeze } from "./breeze.ts";
import { instanced } from "./instances.ts";
import { lakeMap } from "./lake-map.ts";
import type { Layer } from "./layer.ts";
import { blossoms, padField } from "./lilies.ts";
import { wetBed } from "./water-optics.ts";

/** Submerged foliage writes opaque depth before the water takes its scene copy. */
export const aquaticLayer: Layer = {
    name: "aquatic",
    add: context =>
    {
        const { settings, lakes, waterDepth } = context;
        const mode = settings.water.aquatic;
        if (!mode || mode === "off") {return undefined;}
        const lake = !settings.off.includes("lake");
        const clock = uniform(0);
        const tint = context.palette.swatch("aquatic", 0xffffff);

        const wind = uniform(settings.water.wind).onFrameUpdate(() => settings.water.wind);
        const phase = dot(positionLocal.xz, vec2(breeze.x, breeze.z)).mul(0.5).sub(clock.mul(breeze.rate * 0.32));
        const sway = attribute("bend", "float").mul(sin(phase)).mul(wind).mul(0.024);
        const material = new MeshBasicNodeMaterial({ side: DoubleSide });
        material.positionNode = positionLocal.add(vec3(breeze.x, 0, breeze.z).mul(sway));
        const leaf = attribute("leaf", "vec3").mul(tint);
        material.colorNode = lake ? wetBed(leaf, waterDepth.any, settings.water) : leaf;
        const shapes = { quillwort: foliage("quillwort"), shoreweed: foliage("shoreweed"), pondweed: foliage("pondweed"), milfoil: foliage("milfoil") };

        const sheet = lake ? lakeMap(RGBAFormat, { mipmaps: true }) : undefined;
        if (sheet)
        {
            const field = padField(sheet);
            context.pads = { ...field, colour: field.colour.mul(tint) };
        }
        const petals = new MeshStandardNodeMaterial({ vertexColors: true, side: DoubleSide });

        lakes.push(function* ({ data, water })
        {
            const stands: InstancedMesh[] = [];
            for (const stand of data.stands)
            {
                const mesh = instanced(shapes[stand.kind], material, stand);
                stands.push(mesh);
                yield mesh;
            }
            const flowers = blossoms(data.pads?.pads ?? [], petals);
            for (const { mesh } of flowers) {yield mesh;}
            const { size, span } = padSheet;
            const release = data.pads && sheet?.show({ data: data.pads.pixels, size, perMetre: size / span }, data.pads.centre);
            yield undefined;
            return {
                release,
                update: ({ time, eye }) =>
                {
                    if (!lake) {return;}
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
                },
            };
        });
        return ({ time }) => { clock.value = time; };
    },
};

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
