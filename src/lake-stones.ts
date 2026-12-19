import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { attribute, fwidth, mx_noise_float, positionWorld, smoothstep, vec3 } from "three/tsl";
import { Color, IcosahedronGeometry, InstancedMesh, MeshStandardNodeMaterial, Object3D, Vector3 } from "three/webgpu";

import type { placeLakebed, shoreRocks } from "./lakebed-placement.ts";
import { createNoise2, createRandom } from "./noise.ts";
import type { WaterConditions } from "./water.ts";
import { wetBed } from "./water-optics.ts";

type Rocks = ReturnType<typeof shoreRocks> | ReturnType<typeof placeLakebed>["stones"];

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

/** Batch the existing placements by shape. Small stones stay cheap at every distance, with no camera-dependent swaps. */
export function lakeStones(rocks: Readonly<Rocks>, seed: number, water: WaterConditions, level?: number)
{
    const mode = water.stones;
    const shaped = mode === "worn" || mode === "granite";
    const random = createRandom(seed + 915);
    const shelf = rocks[0] && "turn" in rocks[0];
    const groups = new Map<number, Rocks[number][]>();
    for (const rock of rocks)
    {
        const variant = shaped && rock.radius >= 0.32 ? 1 + Math.floor(random() * 6) : 0;
        const group = groups.get(variant) ?? [];
        group.push(rock);
        groups.set(variant, group);
    }
    const transform = new Object3D();
    const tint = new Color();
    return Array.from(groups, ([variant, group]) =>
    {
        const geometry = variant ? erratic(seed + 920 + variant, shelf ? 3 : 7) : originalShape(mode === "normals" || shaped);
        const material = new MeshStandardNodeMaterial({ roughness: shelf ? 0.94 : 1, flatShading: shelf && !shaped && mode !== "normals" });
        const mesh = new InstancedMesh(geometry, material, group.length);
        group.forEach((rock, index) =>
        {
            const { x, y, z, radius, tone } = rock;
            transform.position.set(x, y, z);
            if ("turn" in rock)
            {
                transform.rotation.set(0.2 * Math.sin(rock.turn), rock.turn, 0.25, "YXZ");
                transform.scale.set(radius, radius * (0.32 + tone * 0.26), radius * (0.55 + tone * 0.23));
            }
            else
            {
                transform.rotation.set(...rock.rotation, "XYZ");
                transform.scale.set(radius, radius * rock.scale, radius * 0.72);
            }
            transform.updateMatrix();
            mesh.setMatrixAt(index, transform.matrix);
            const albedo = mode === "granite" ? tint.setHex(0x89857e).multiplyScalar(0.5 + tone * 0.5)
                : tint.setHex(shelf ? 0x72685c : 0x47473c).multiplyScalar(tone);
            mesh.setColorAt(index, albedo);
        });
        if ((level !== undefined || mode === "granite") && mesh.instanceColor)
        {
            geometry.setAttribute("stoneColour", mesh.instanceColor);
            mesh.instanceColor = null;
            const tintNode = attribute("stoneColour", "vec3");
            const dry = mode === "granite" ? tintNode.mul(graniteColour()) : tintNode;
            material.colorNode = level === undefined ? dry : wetBed(dry, level, water);
        }
        mesh.receiveShadow = true;
        return mesh;
    });
}
