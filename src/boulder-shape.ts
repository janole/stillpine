import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { BufferGeometry } from "three/webgpu";
import { Float32BufferAttribute, IcosahedronGeometry, Vector3 } from "three/webgpu";

import type { Boulder } from "./dense-stretch.ts";
import { boulderSizes } from "./dense-stretch.ts";
import { createNoise2, createRandom, fbm, smoothstep } from "./noise.ts";
import type { StoneSolid } from "./solids.ts";

// Glacial boulders and low ledges: a round core cut by joint planes, whose edges have weathered, and
// a pillow of moss on whatever faces the sky. The origin lies on the ground, and the rock goes on
// below it. The simpler shape samples the same surface at fewer places.

/** How far a rock goes on below the ground, as a share of its height above it. */
const sunk = 0.9;

/** One of the rocks in `boulderSizes`, in metres. Its `moss` attribute runs from bare rock to full moss. */
export function boulderShape(shape: number, seed: number, near: boolean): BufferGeometry
{
    const random = createRandom(seed + 977 * (shape + 1));
    const noise = createNoise2(seed + 31 * shape);
    const [long = 1, tall = 1, deep = 1] = boulderSizes[shape] ?? [];
    const ledge = long > 2 * deep;
    // Joints come in roughly square sets, with a few corners knocked off.
    const lean = (scale: number) => (random() - 0.5) * scale;
    const planes = Array.from({ length: 6 }, (_, side) =>
    {
        const axis = new Vector3(lean(0.5), lean(0.36), lean(0.5));
        axis.setComponent(Math.floor(side / 2), side % 2 ? 1 : -1);
        return { axis: axis.normalize(), depth: 0.52 + 0.22 * random() };
    });
    for (let chip = 0; chip < 5; chip++)
    {
        planes.push({ axis: new Vector3(lean(2), 0.15 + random() * 0.9, lean(2)).normalize(), depth: 0.7 + 0.2 * random() });
    }

    const sphere = new IcosahedronGeometry(1, near ? ledge ? 20 : 15 : ledge ? 7 : 5);
    sphere.deleteAttribute("uv");
    sphere.deleteAttribute("normal");
    const geometry = mergeVertices(sphere, 1e-5);
    const positions = geometry.getAttribute("position");
    const ray = new Vector3();
    const extent = new Vector3();
    let highest = 0;
    for (let i = 0; i < positions.count; i++)
    {
        ray.fromBufferAttribute(positions, i).normalize();
        let radius = 1;
        for (const { axis, depth } of planes)
        {
            const cut = depth / Math.max(0.1, ray.dot(axis));
            const bevel = Math.max(0, 0.055 - Math.abs(radius - cut));
            radius = Math.min(radius, cut) - bevel * bevel / 0.22;
        }
        // Ledges break along beds and into blocks.
        const s = ray.x * (ledge ? 3.1 : 1);
        const step = ledge ? 0.07 * smoothstep(0.42, 0.6, Math.abs((s * 1.15 + 0.6 * noise(ray.y * 2, ray.z)) % 1 - 0.5) * 2) : 0;
        radius *= 1 - step + 0.05 * fbm(noise, 2.4 * s + ray.y, 2.4 * ray.z - ray.y, 3);
        ray.multiplyScalar(radius);
        extent.set(Math.max(extent.x, Math.abs(ray.x)), 0, Math.max(extent.z, Math.abs(ray.z)));
        highest = Math.max(highest, ray.y);
        positions.setXYZ(i, ray.x, ray.y, ray.z);
    }
    const height = tall * (1 + sunk);
    for (let i = 0; i < positions.count; i++)
    {
        ray.fromBufferAttribute(positions, i);
        positions.setXYZ(i, ray.x * long / extent.x, tall + (ray.y / highest - 1) * height / 2, ray.z * deep / extent.z);
    }
    geometry.computeVertexNormals();
    grow(geometry, noise);
    return geometry;
}

// Moss holds on flat tops and shoulders, less on edges and hardly on a face that drains.
function grow(geometry: BufferGeometry, noise: ReturnType<typeof createNoise2>): void
{
    const positions = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    const moss: number[] = [];
    for (let i = 0; i < positions.count; i++)
    {
        const [x, y, z] = [positions.getX(i), positions.getY(i), positions.getZ(i)];
        const [nx, ny, nz] = [normals.getX(i), normals.getY(i), normals.getZ(i)];
        const patch = fbm(noise, 1.7 * x + 9, 1.7 * z + 0.9 * y, 3);
        // It also creeps up from the damp ground.
        const cover = smoothstep(0.16, 0.62, ny + 0.75 * patch + 0.3 * smoothstep(0.3, 0, y));
        moss.push(cover);
        const thick = cover * (0.045 + 0.035 * noise(5 * x, 5 * z));
        positions.setXYZ(i, x + nx * thick, y + ny * thick, z + nz * thick);
    }
    geometry.setAttribute("moss", new Float32BufferAttribute(moss, 1));
    geometry.computeVertexNormals();
}

const hulls = new Map<string, readonly (readonly [number, number, number])[]>();

/** Points around a rock for its collider, taken from the drawn shape. */
export function boulderHull(shape: number, seed: number): readonly (readonly [number, number, number])[]
{
    const key = shape + "," + seed;
    const known = hulls.get(key);
    if (known) {return known;}
    const positions = boulderShape(shape, seed, false).getAttribute("position");
    const found = new Map<number, [number, number, number]>();
    const directions = new IcosahedronGeometry(1, 1).getAttribute("position");
    for (let i = 0; i < directions.count; i++)
    {
        let farthest = -Infinity;
        let best = 0;
        for (let j = 0; j < positions.count; j++)
        {
            const reach = positions.getX(j) * directions.getX(i) + positions.getY(j) * directions.getY(i) + positions.getZ(j) * directions.getZ(i);
            if (reach > farthest) {[farthest, best] = [reach, j];}
        }
        found.set(best, [positions.getX(best), positions.getY(best), positions.getZ(best)]);
    }
    const hull = [...found.values()];
    hulls.set(key, hull);
    return hull;
}

/** What feet, wheels and falling trees meet of them. */
export function boulderSolids(rocks: readonly Boulder[], seed: number, height: (x: number, z: number) => number): StoneSolid[]
{
    return rocks.map(({ x, z, shape, scale, turn }) => ({
        kind: "stone", x, y: height(x, z), z, scale: [scale, scale, scale], rotation: [0, turn, 0], hull: boulderHull(shape, seed),
    }));
}
