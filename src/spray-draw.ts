import { DataTexture, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from "three/webgpu";

import { createRandom } from "./noise.ts";
import type { Ring } from "./spray-ring.ts";

// What every spray is drawn with: a batch of quads fed from a ring, and the noise that tears clouds.

/** One quad per piece, with the ring's own arrays as attributes. */
export function quads(from: Ring)
{
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const { origin, launch, look, air, capacity } = from;
    const attributes = Object.entries({ origin, launch, look, ...air ? { air } : {} }).map(([name, values]) =>
    {
        const buffer = new InstancedBufferAttribute(values, 4);
        buffer.setUsage(DynamicDrawUsage);
        geometry.setAttribute(name, buffer);
        return buffer;
    });
    let sent = 0;
    let era = 0;
    const send = (): void =>
    {
        if (from.era !== era) {sent = 0;}
        ({ era } = from);
        const fresh = Math.min(from.written - sent, capacity);
        if (fresh > 0)
        {
            const first = (from.written - fresh) % capacity;
            const before = Math.min(fresh, capacity - first);
            for (const buffer of attributes)
            {
                buffer.addUpdateRange(first * 4, before * 4);
                if (fresh > before) {buffer.addUpdateRange(0, (fresh - before) * 4);}
                buffer.needsUpdate = true;
            }
        }
        sent = from.written;
        // One piece even while there is none, so the shaders are ready for the first.
        geometry.instanceCount = Math.max(1, Math.min(from.written, capacity));
    };
    return { geometry, send };
}

/** Smooth noise that repeats, for the ragged edges of the clouds. */
export function tatters(seed: number): DataTexture
{
    const size = 128;
    const random = createRandom(seed + 6113);
    const total = new Float32Array(size * size);
    for (const [cells, weight] of [[8, 0.5], [16, 0.28], [32, 0.15], [64, 0.07]] as const)
    {
        const grid = Array.from({ length: cells * cells }, random);
        const ease = (t: number): number => t * t * (3 - 2 * t);
        for (let i = 0; i < size * size; i++)
        {
            const [x, y] = [i % size * cells / size, Math.floor(i / size) * cells / size];
            const [u, v] = [ease(x % 1), ease(y % 1)];
            const at = (dx: number, dy: number): number => grid[(Math.floor(y) + dy) % cells * cells + (Math.floor(x) + dx) % cells] ?? 0;
            total[i] = (total[i] ?? 0) + weight * ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v);
        }
    }
    const map = new DataTexture(Uint8Array.from(total, value => Math.round(255 * value)), size, size, RedFormat);
    map.wrapS = map.wrapT = RepeatWrapping;
    map.magFilter = LinearFilter;
    map.minFilter = LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
}
