import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { attribute, fwidth, mx_noise_float, positionWorld, smoothstep, vec3 } from "three/tsl";
import type { BufferGeometry, Node } from "three/webgpu";
import { IcosahedronGeometry, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";

import { instanced } from "./instances.ts";
import type { StoneBatch } from "./lake-instances.ts";
import { shapedStones } from "./lake-instances.ts";
import { createNoise2, createRandom } from "./noise.ts";
import type { WaterConditions } from "./water.ts";
import { wetBed } from "./water-optics.ts";

// Cut a round core with tilted joint planes. Intersect along radial rays so even
// the deepest cuts preserve the order of the triangles around the centre.
function erratic(seed: number, detail: number)
{
    const random = createRandom(seed);
    const noise = createNoise2(seed);
    const planes = [];
    for (let side = 0; side < 6; side++)
    {
        const axis = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5);
        axis.setComponent(Math.floor(side / 2), side % 2 ? 1 : -1);
        planes.push({ axis: axis.normalize(), depth: 0.61 + random() * 0.25 });
    }
    for (let chip = 0; chip < 3; chip++)
    {
        const axis = new Vector3(random() - 0.5, random(), random() - 0.5);
        planes.push({ axis: axis.normalize(), depth: 0.74 + random() * 0.17 });
    }

    const sphere = new IcosahedronGeometry(1, detail);
    sphere.deleteAttribute("uv");
    sphere.deleteAttribute("normal");
    const geometry = mergeVertices(sphere);
    const positions = geometry.getAttribute("position");
    const ray = new Vector3();
    for (let i = 0; i < positions.count; i++)
    {
        ray.fromBufferAttribute(positions, i);
        let radius = 1;
        for (const { axis, depth } of planes)
        {
            const cut = depth / Math.max(0.1, ray.dot(axis));
            const bevel = Math.max(0, 0.075 - Math.abs(radius - cut));
            radius = Math.min(radius, cut) - bevel * bevel / 0.3;
        }
        const grain = noise(4 * ray.x + ray.y, 4 * ray.z - ray.y);
        ray.multiplyScalar(radius + grain * 0.058);
        positions.setXYZ(i, ray.x, ray.y, ray.z);
    }
    // Restore the original spans, keeping even the widest shelf stone inside
    // the circular clearance shared with plants and foam after any rotation.
    geometry.center();
    if (!geometry.boundingBox) {throw new Error("Missing bounds after centring a stone.");}
    const half = geometry.boundingBox.getSize(new Vector3()).multiplyScalar(0.5);
    for (let i = 0; i < positions.count; i++)
    {
        ray.fromBufferAttribute(positions, i).divide(half);
        ray.divideScalar(Math.max(1, Math.hypot(ray.x, 0.73 * ray.y, 0.85 * ray.z)));
        positions.setXYZ(i, ray.x, ray.y, ray.z);
    }
    geometry.computeBoundingBox();
    geometry.computeVertexNormals();
    return geometry;
}

function originalShape(normals: boolean)
{
    const geometry = new IcosahedronGeometry(1, 1);
    if (normals)
    {
        // Keep a hint of each face between the two extremes of flat and spherical.
        geometry.computeVertexNormals();
        const normal = geometry.getAttribute("normal");
        const direction = new Vector3();
        const face = new Vector3();
        for (let i = 0; i < normal.count; i++)
        {
            direction.fromBufferAttribute(geometry.getAttribute("position"), i);
            direction.lerp(face.fromBufferAttribute(normal, i), 0.32).normalize();
            normal.setXYZ(i, direction.x, direction.y, direction.z);
        }
    }
    return geometry;
}

// World-space grain crosses every face without UV seams. Fade the flecks
// before they become smaller than a pixel on the far bank.
function graniteColour()
{
    const footprint = fwidth(positionWorld).length();
    const grain = (frequency: number) => mx_noise_float(positionWorld.mul(frequency))
        .mul(smoothstep(0.5, 1.65, footprint.mul(frequency)).oneMinus());
    const patch = grain(3.2);
    const minerals = grain(13).mul(0.48).add(grain(57).mul(0.85));
    return vec3(1).add(patch.mul(vec3(0.45, 0.35, 0.25))).add(minerals.clamp(-0.65, 0.65));
}

/** Draws the batches of any lake in shared shapes and materials, wetted below `depth` metres of water. */
export function lakeStones(seed: number, water: WaterConditions, depth?: Node<"float">)
{
    const mode = water.stones;
    const shaped = shapedStones(water);
    const shapes = new Map<string, BufferGeometry>();
    const shape = ({ shape: variant, shelf }: StoneBatch) =>
    {
        const key = String(variant) + String(shelf);
        const geometry = shapes.get(key) ?? (variant ? erratic(seed + 920 + variant, shelf ? 3 : 7) : originalShape(mode === "normals" || shaped));
        shapes.set(key, geometry);
        // The tint lives in the geometry, so every batch needs its own.
        return geometry.clone();
    };
    const tinted = depth !== undefined || mode === "granite";
    const material = (shelf: boolean) =>
    {
        const made = new MeshStandardNodeMaterial({ roughness: shelf ? 0.94 : 1, flatShading: shelf && !shaped && mode !== "normals" });
        if (tinted)
        {
            const tint = attribute("stoneColour", "vec3");
            const dry = mode === "granite" ? tint.mul(graniteColour()) : tint;
            made.colorNode = depth ? wetBed(dry, depth, water) : dry;
        }
        return made;
    };
    const materials = { shelf: material(true), shore: material(false) };
    return (batch: StoneBatch) =>
    {
        const mesh = instanced(shape(batch), batch.shelf ? materials.shelf : materials.shore, batch);
        if (tinted && mesh.instanceColor)
        {
            mesh.geometry.setAttribute("stoneColour", mesh.instanceColor);
            mesh.instanceColor = null;
        }
        mesh.receiveShadow = true;
        return mesh;
    };
}
