import type { PlaneGeometry } from "three/webgpu";
import { BufferAttribute } from "three/webgpu";

import type { Lake } from "./lakes.ts";
import { smoothstep } from "./noise.ts";
import { windHeading } from "./spectrum.ts";
import type { Terrain } from "./terrain.ts";

type Basin = Pick<Lake, "x" | "z" | "radius" | "shore">;

// Sweep half-metre rows downwind. A headland resets the open run even when
// the same ray crosses water again. Interpolate between rays at inlet edges.
function fetchMap(lake: Basin, bearing: number)
{
    const dx = Math.cos(bearing);
    const dz = Math.sin(bearing);
    const half = 2 * (lake.radius + 20);
    const size = 2 * half + 1;
    const metres = new Float32Array(size * size);
    for (let j = 0; j < size; j++)
    {
        const v = (j - half) / 2;
        let run = 0;
        for (let i = 0; i < size; i++)
        {
            const u = (i - half) / 2;
            const bank = lake.shore(lake.x + dx * u - dz * v, lake.z + dz * u + dx * v);
            run = bank >= 0 ? 0 : run + 0.5;
            metres[j * size + i] = Math.max(0, run - 0.25);
        }
    }
    return (x: number, z: number) =>
    {
        const u = half + 2 * ((x - lake.x) * dx + (z - lake.z) * dz);
        const v = half + 2 * ((z - lake.z) * dx - (x - lake.x) * dz);
        if (u < 0 || v < 0 || u >= size - 1 || v >= size - 1) {return 0;}
        const i = Math.floor(u);
        const j = Math.floor(v);
        const row = (n: number) => (metres[n] ?? 0) * (1 - (u - i)) + (metres[n + 1] ?? 0) * (u - i);
        const n = j * size + i;
        return row(n) * (1 - (v - j)) + row(n + size) * (v - j);
    };
}

/** Open water upwind in metres. Only the heading changes the map. */
export function windFetch(lake: Basin)
{
    let bearing = Number.NaN;
    let lookup: ReturnType<typeof fetchMap>;
    return (x: number, z: number, heading = windHeading()) =>
    {
        if (heading !== bearing)
        {
            bearing = heading;
            lookup = fetchMap(lake, heading);
        }
        return lookup(x, z);
    };
}

/** Ignore sub-ripple wavelengths and bend the longest modes most. */
export function bendWeight(k: number)
{
    const length = 2 * Math.PI / k;
    return smoothstep(0.15, 0.4, length) * Math.min(1, length / 1.4);
}

/** Static shelf profile. Advancing phase towards land crowds crests without retiming them. */
export function shelf(depth: number)
{
    const shallow = Math.max(0, 1 - depth / 1.3);
    return {
        advance: 0.45 * shallow ** 2,
        gain: (1 + 0.18 * shallow) * smoothstep(0.05, 0.55, depth),
    };
}

/** Bake gain, travel and its x/z gradient on the same triangles used for contacts. */
export function shoreField({ height }: Terrain, lake: Lake, fetch: ReturnType<typeof windFetch>, shoal: boolean)
{
    return (geometry: PlaneGeometry, bank: Float32Array) =>
    {
        const position = geometry.getAttribute("position");
        const data = new BufferAttribute(new Float32Array(4 * position.count), 4);
        geometry.setAttribute("shoreField", data);
        const stride = geometry.parameters.widthSegments + 1;
        const gradient = (a: number, b: number, span: number) => (data.getY(b) - data.getY(a)) / span;
        // The rest grid is a tensor product even when the spacing changes.
        const xs = Array.from({ length: stride }, (_, i) => position.getX(i));
        const zs = Array.from({ length: position.count / stride }, (_, j) => position.getZ(j * stride));
        const damping = new Float32Array(position.count);
        for (let i = 0; i < position.count; i++)
        {
            const distance = bank[i] ?? 0;
            if (shoal)
            {
                const depth = distance > 0 ? Math.max(0, lake.level - height(lake.x + position.getX(i), lake.z + position.getZ(i))) : 0;
                const { gain, advance } = shelf(depth);
                damping[i] = gain * smoothstep(0, 0.6, distance);
                data.setY(i, advance);
            }
            else {damping[i] = smoothstep(0, 6, distance);}
        }
        if (shoal)
        {
            for (let i = stride; i < position.count - stride; i++)
            {
                if (i % stride === 0 || (i + 1) % stride === 0) {continue;}
                data.setZ(i, gradient(i - 1, i + 1, position.getX(i + 1) - position.getX(i - 1)));
                data.setW(i, gradient(i - stride, i + stride, position.getZ(i + stride) - position.getZ(i - stride)));
            }
        }
        let bearing = Number.NaN;
        function update()
        {
            if (bearing === windHeading()) {return;}
            bearing = windHeading();
            for (let i = 0; i < position.count; i++)
            {
                const gain = damping[i] ?? 0;
                if (!gain) {continue;}
                const x = lake.x + (xs[i % stride] ?? 0);
                const z = lake.z + (zs[Math.floor(i / stride)] ?? 0);
                data.setX(i, gain * Math.sqrt(Math.min(1, fetch(x, z, bearing) / lake.radius)));
            }
            data.needsUpdate = true;
        }
        update();
        return { data, update };
    };
}

/** Bind the selected shore model to a rest grid. */
export type ShoreField = ReturnType<typeof shoreField>;
