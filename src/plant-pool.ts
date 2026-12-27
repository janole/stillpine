import type { BufferGeometry, Material, Scene } from "three/webgpu";
import { InstancedBufferAttribute, InstancedMesh } from "three/webgpu";

import type { PlantBatch } from "./plant-placement.ts";

// One draw for all copies of a shape near the eye, refilled as the eye moves.

/** Copies of one shape, tinted and rooted: a geometry attribute `root` holds each one's root and limit. */
export function plantPool(scene: Scene, shape: BufferGeometry, material: Material, castShadow: boolean)
{
    let capacity = 0;
    let count = 0;
    let matrices = new Float32Array(0);
    let colours = new Float32Array(0);
    let roots = new Float32Array(0);
    let mesh: InstancedMesh | undefined;

    const grow = (size: number): void =>
    {
        capacity = size;
        matrices = longer(matrices, 16);
        colours = longer(colours, 3);
        roots = longer(roots, 4);
        drop();
    };
    const longer = (old: Float32Array<ArrayBuffer>, size: number): Float32Array<ArrayBuffer> =>
    {
        const next = new Float32Array(capacity * size);
        next.set(old);
        return next;
    };
    const rebuild = (): void =>
    {
        drop();
        const geometry = shape.clone();
        geometry.setAttribute("root", new InstancedBufferAttribute(roots, 4));
        mesh = new InstancedMesh(geometry, material, 0);
        mesh.instanceMatrix = new InstancedBufferAttribute(matrices, 16);
        mesh.instanceColor = new InstancedBufferAttribute(colours, 3);
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        // The copies surround the eye.
        mesh.frustumCulled = false;
        scene.add(mesh);
    };
    const drop = (): void =>
    {
        if (!mesh) {return;}
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.dispose();
        mesh = undefined;
    };
    return {
        clear: () => { count = 0; },
        /** Adds a batch's copy `i`, pressed flat by `crushed` from 0 to 1. */
        push: (batch: Pick<PlantBatch, "matrices" | "colours" | "roots">, i: number, crushed = 0): void =>
        {
            if (count === capacity) {grow(Math.max(32, Math.ceil(capacity * 1.6)));}
            for (let k = 0; k < 16; k++)
            {
                // Splayed out as well as down.
                const press = k < 4 || k > 7 ? k < 12 ? 1 + 0.25 * crushed : 1 : 1 - 0.8 * crushed;
                matrices[16 * count + k] = (batch.matrices[16 * i + k] ?? 0) * press;
            }
            for (let k = 0; k < 3; k++) {colours[3 * count + k] = batch.colours[3 * i + k] ?? 1;}
            for (let k = 0; k < 4; k++) {roots[4 * count + k] = batch.roots[4 * i + k] ?? 0;}
            count++;
        },
        /** Shows what was pushed since `clear`. */
        commit: (): number =>
        {
            if (!mesh && count) {rebuild();}
            if (!mesh) {return 0;}
            mesh.count = count;
            mesh.visible = count > 0;
            for (const buffer of [mesh.instanceMatrix, mesh.instanceColor, mesh.geometry.getAttribute("root") as InstancedBufferAttribute])
            {
                if (!buffer || !count) {continue;}
                buffer.clearUpdateRanges();
                buffer.addUpdateRange(0, count * buffer.itemSize);
                buffer.needsUpdate = true;
            }
            return count;
        },
        /** Shows a pool that stays empty, for its shaders to be compiled and kept. */
        sample: (): void =>
        {
            if (!mesh)
            {
                grow(1);
                rebuild();
            }
            if (mesh) {mesh.visible = true;}
        },
        hide: (): void => { if (mesh) {mesh.visible = false;} },
    };
}
