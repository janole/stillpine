import type { BufferGeometry as Geometry, Material, Scene } from "three/webgpu";
import { BufferAttribute, BufferGeometry, Mesh } from "three/webgpu";

import type { LayerContext } from "./layer.ts";

// A dense copy of the drawn ground around the eye, for the shader to displace. It is built from
// metre cells fixed to the world, so its vertices never slide over the soil. Each vertex lies on
// the drawn triangle beneath it and carries the same attributes, which makes the undisplaced copy
// match the ground in shape and shading, on the walk and on streamed tiles alike.

/** Quads along a cell's side, 2.5 cm wide. Finer ones cost far more than they show, as each small triangle shades the pixels along its edges again. */
export const divisions = 40;
/** The farthest the dense ground reaches in metres, whatever the band asks for. */
export const farthestPatch = 12;
// Cells kept beyond the reach, so turning back does not rebuild them.
const spare = 1.5;
// At most this many per frame while moving, a millisecond or two each.
const perFrame = 2;
// Metres the reach grows per frame once more cells are ready.
const growth = 0.05;

type Drawn = NonNullable<LayerContext["ground"]>["drawn"];

/** The metre cells touching a circle, nearest first, by their lower corner. */
export function cellsWithin(x: number, z: number, reach: number): { x: number; z: number; distance: number }[]
{
    const cells = [];
    for (let i = Math.floor(x - reach); i <= x + reach; i++)
    {
        for (let j = Math.floor(z - reach); j <= z + reach; j++)
        {
            const distance = Math.hypot(Math.max(i - x, x - i - 1, 0), Math.max(j - z, z - j - 1, 0));
            if (distance < reach) {cells.push({ x: i, z: j, distance });}
        }
    }
    return cells.sort((a, b) => a.distance - b.distance);
}

/** Fills a cell's vertices from the drawn ground; false while some of it is not loaded. */
export function fillCell(target: Geometry, drawn: Drawn, left: number, top: number): boolean
{
    let source: Geometry | undefined;
    let copies: { from: ArrayLike<number>; to: Float32Array; size: number }[] = [];
    let k = 0;
    for (let j = 0; j <= divisions; j++)
    {
        for (let i = 0; i <= divisions; i++, k++)
        {
            // Stay inside the cell: its far edges may belong to a tile that is not there yet.
            const point = drawn(left + Math.min(i / divisions, 0.99999), top + Math.min(j / divisions, 0.99999));
            if (!point) {return false;}
            if (point.geometry !== source)
            {
                source = point.geometry;
                copies = Object.entries(target.attributes).map(([name, attribute]) =>
                    ({ from: point.geometry.getAttribute(name).array, to: attribute.array as Float32Array, size: attribute.itemSize }));
            }
            const { corners: [a, b, c], weights: [u, v, w] } = point;
            for (const { from, to, size } of copies)
            {
                for (let n = 0; n < size; n++)
                {
                    to[k * size + n] = (from[a * size + n] ?? 0) * u + (from[b * size + n] ?? 0) * v + (from[c * size + n] ?? 0) * w;
                }
            }
        }
    }
    // Neighbours share these edges exactly.
    const positions = target.getAttribute("position");
    for (let i = 0; i < positions.count; i++)
    {
        positions.setX(i, left + i % (divisions + 1) / divisions);
        positions.setZ(i, top + Math.floor(i / (divisions + 1)) / divisions);
    }
    return true;
}

/** Keeps the cells around the eye built. `update` returns how far they reach without a gap, growing smoothly. */
export function soilPatch(scene: Scene, { drawn, geometry }: Pick<NonNullable<LayerContext["ground"]>, "drawn" | "geometry">, material: Material)
{
    const index = new BufferAttribute(cellTriangles(), 1);
    const cells = new Map<string, { mesh: Mesh; x: number; z: number }>();
    const idle: Mesh[] = [];
    let lastX = Infinity;
    let lastZ = Infinity;
    let reach = 0;
    function create(): Mesh
    {
        const cell = new BufferGeometry();
        for (const [name, { itemSize }] of Object.entries(geometry.attributes))
        {
            cell.setAttribute(name, new BufferAttribute(new Float32Array((divisions + 1) ** 2 * itemSize), itemSize));
        }
        cell.setIndex(index);
        const mesh = new Mesh(cell, material);
        mesh.receiveShadow = true;
        // Ahead of the ground, whose pixels beneath it then fail the depth test.
        mesh.renderOrder = -1;
        return mesh;
    }
    function build(x: number, z: number): boolean
    {
        const mesh = idle.pop() ?? create();
        if (!fillCell(mesh.geometry, drawn, x, z))
        {
            idle.push(mesh);
            return false;
        }
        for (const attribute of Object.values(mesh.geometry.attributes)) {(attribute as BufferAttribute).needsUpdate = true;}
        mesh.geometry.computeBoundingSphere();
        // Room for the displacement.
        if (mesh.geometry.boundingSphere) {mesh.geometry.boundingSphere.radius += 0.1;}
        cells.set(x + "," + z, { mesh, x, z });
        scene.add(mesh);
        return true;
    }
    function update(x: number, z: number, wanted: number): number
    {
        const far = Math.min(wanted, farthestPatch);
        for (const [key, cell] of cells)
        {
            if (Math.hypot(Math.max(cell.x - x, x - cell.x - 1, 0), Math.max(cell.z - z, z - cell.z - 1, 0)) < far + spare) {continue;}
            scene.remove(cell.mesh);
            idle.push(cell.mesh);
            cells.delete(key);
        }
        // A jump, unlike a step, is complete at once, so a paused view is always the same.
        const jumped = Math.hypot(x - lastX, z - lastZ) > 2;
        lastX = x;
        lastZ = z;
        let left = jumped ? Infinity : perFrame;
        let ready = far;
        for (const cell of cellsWithin(x, z, far))
        {
            if (cells.has(cell.x + "," + cell.z)) {continue;}
            if (left-- > 0 && build(cell.x, cell.z)) {continue;}
            ready = cell.distance;
            break;
        }
        reach = Math.min(ready, jumped ? Infinity : reach + growth);
        return reach;
    }
    /** Frees every cell, when another option is drawn. */
    function clear(): void
    {
        for (const { mesh } of cells.values())
        {
            scene.remove(mesh);
            idle.push(mesh);
        }
        // Disposing a cell must not free the triangles they share before the last one goes.
        for (const mesh of idle) {mesh.geometry.dispose();}
        idle.length = 0;
        cells.clear();
        lastX = Infinity;
        reach = 0;
    }
    return { update, clear, count: () => cells.size };
}

function cellTriangles(): Uint16Array
{
    const triangles = new Uint16Array(divisions ** 2 * 6);
    for (let j = 0; j < divisions; j++)
    {
        for (let i = 0; i < divisions; i++)
        {
            const a = i + j * (divisions + 1);
            const c = a + divisions + 1;
            triangles.set([a, c, a + 1, a + 1, c, c + 1], (j * divisions + i) * 6);
        }
    }
    return triangles;
}
