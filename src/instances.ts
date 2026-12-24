import type { BufferGeometry, EventDispatcher, Material, Mesh } from "three";
import { Color, InstancedBufferAttribute, InstancedMesh, Object3D } from "three";

// Instance buffers filled in a worker and wrapped without a copy on the page.

/** Transforms and tints for the copies of one shape. */
export interface Batch
{
    matrices: Float32Array;
    colours?: Float32Array;
}

/** Poses one instance per item. A `tint` left alone stays white. */
export function pack<T>(items: readonly T[], pose: (item: T, transform: Object3D, tint: Color) => void): Required<Batch>
{
    const matrices = new Float32Array(16 * items.length);
    const colours = new Float32Array(3 * items.length);
    const transform = new Object3D();
    const tint = new Color();
    for (const [i, item] of items.entries())
    {
        pose(item, transform, tint.set(1, 1, 1));
        transform.updateMatrix();
        transform.matrix.toArray(matrices, 16 * i);
        tint.toArray(colours, 3 * i);
    }
    return { matrices, colours };
}

/** Frees all the GPU holds for a mesh with buffers of its own. */
export function discard(mesh: Mesh): void
{
    mesh.geometry.dispose();
    if (mesh instanceof InstancedMesh) {mesh.dispose();}
    // Only this event frees the uniforms of a plain mesh, which has no `dispose`. The typings leave it out.
    else {(mesh as unknown as EventDispatcher<{ dispose: object }>).dispatchEvent({ type: "dispose" });}
}

/** Draws a batch, tinted by the material's own colour node or by three.js. */
export function instanced<M extends Material>(geometry: BufferGeometry, material: M, { matrices, colours }: Batch)
{
    const mesh = new InstancedMesh(geometry, material, 0);
    mesh.instanceMatrix = new InstancedBufferAttribute(matrices, 16);
    if (colours) {mesh.instanceColor = new InstancedBufferAttribute(colours, 3);}
    mesh.count = matrices.length / 16;
    mesh.computeBoundingSphere();
    return mesh;
}

/** Sorts items into square cells of `size` metres, split further by `kind`. */
export function cells<T extends { x: number; z: number }>(items: readonly T[], size: number, kind: (item: T) => string = () => ""): T[][]
{
    const found = new Map<string, T[]>();
    for (const item of items)
    {
        const key = kind(item) + "," + Math.floor(item.x / size) + "," + Math.floor(item.z / size);
        const cell = found.get(key) ?? [];
        cell.push(item);
        found.set(key, cell);
    }
    return [...found.values()];
}
