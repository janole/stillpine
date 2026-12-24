import type { Lake } from "./lakes.ts";
import { smoothstep } from "./noise.ts";
import { windHeading } from "./spectrum.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterShape } from "./water-shape.ts";

type Basin = Pick<Lake, "x" | "z" | "radius" | "shore">;

/** Open water upwind of each point on a grid turned into the wind, in metres. */
export interface FetchMap
{
    bearing: number;
    metres: Float32Array;
}

// Sweep the rows downwind. A headland resets the open run even when
// the same ray crosses water again. Interpolate between rays at inlet edges.
function sweep(lake: Basin, bearing: number, perMetre: number): FetchMap
{
    const dx = Math.cos(bearing);
    const dz = Math.sin(bearing);
    const half = perMetre * (lake.radius + 20);
    const size = 2 * half + 1;
    const metres = new Float32Array(size * size);
    for (let j = 0; j < size; j++)
    {
        const v = (j - half) / perMetre;
        let run = 0;
        for (let i = 0; i < size; i++)
        {
            const u = (i - half) / perMetre;
            const bank = lake.shore(lake.x + dx * u - dz * v, lake.z + dz * u + dx * v);
            run = bank >= 0 ? 0 : run + 1 / perMetre;
            metres[j * size + i] = Math.max(0, run - 0.5 / perMetre);
        }
    }
    return { bearing, metres };
}

function reader(lake: Basin, { bearing, metres }: FetchMap, perMetre: number)
{
    const dx = Math.cos(bearing);
    const dz = Math.sin(bearing);
    const half = perMetre * (lake.radius + 20);
    const size = 2 * half + 1;
    return (x: number, z: number) =>
    {
        const u = half + perMetre * ((x - lake.x) * dx + (z - lake.z) * dz);
        const v = half + perMetre * ((z - lake.z) * dx - (x - lake.x) * dz);
        if (u < 0 || v < 0 || u >= size - 1 || v >= size - 1) {return 0;}
        const i = Math.floor(u);
        const j = Math.floor(v);
        const row = (n: number) => (metres[n] ?? 0) * (1 - (u - i)) + (metres[n + 1] ?? 0) * (u - i);
        const n = j * size + i;
        return row(n) * (1 - (v - j)) + row(n + size) * (v - j);
    };
}

/** Open water upwind in metres. Only the heading changes the map, which may come `ready` from a worker. */
export function windFetch(lake: Basin, perMetre = 2, ready?: FetchMap)
{
    let map = ready;
    let lookup = map && reader(lake, map, perMetre);
    const at = (heading: number) =>
    {
        if (!map || !lookup || heading !== map.bearing)
        {
            map = sweep(lake, heading, perMetre);
            lookup = reader(lake, map, perMetre);
        }
        return { map, lookup };
    };
    return Object.assign((x: number, z: number, heading = windHeading()) => at(heading).lookup(x, z), { map: () => at(windHeading()).map });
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

/** Gain, travel and its x/z gradient per vertex, and what the gain is before the wind's share. */
export interface ShoreData
{
    field: Float32Array;
    damping: Float32Array;
    bearing: number;
}

type RestGrid = Pick<WaterShape, "xs" | "zs" | "bank">;

/** Bake gain, travel and its x/z gradient on the same triangles used for contacts. */
export function shoreField({ height }: Terrain, lake: Lake, fetch: ReturnType<typeof windFetch>, shoal: boolean, rest: RestGrid): ShoreData
{
    // The rest grid is a tensor product even when the spacing changes.
    const { xs, zs, bank } = rest;
    const count = bank.length;
    const stride = xs.length;
    const field = new Float32Array(4 * count);
    const damping = new Float32Array(count);
    const advance = (i: number) => field[4 * i + 1] ?? 0;
    for (let i = 0; i < count; i++)
    {
        const distance = bank[i] ?? 0;
        if (shoal)
        {
            const depth = distance > 0 ? Math.max(0, lake.level - height(lake.x + (xs[i % stride] ?? 0), lake.z + (zs[Math.floor(i / stride)] ?? 0))) : 0;
            const { gain, advance } = shelf(depth);
            damping[i] = gain * smoothstep(0, 0.6, distance);
            field[4 * i + 1] = advance;
        }
        else {damping[i] = smoothstep(0, 6, distance);}
    }
    if (shoal)
    {
        for (let j = 1; j < zs.length - 1; j++)
        {
            for (let c = 1; c < stride - 1; c++)
            {
                const i = j * stride + c;
                field[4 * i + 2] = (advance(i + 1) - advance(i - 1)) / ((xs[c + 1] ?? 0) - (xs[c - 1] ?? 0));
                field[4 * i + 3] = (advance(i + stride) - advance(i - stride)) / ((zs[j + 1] ?? 0) - (zs[j - 1] ?? 0));
            }
        }
    }
    const data = { field, damping, bearing: Number.NaN };
    turnShore(data, lake, fetch, rest);
    return data;
}

/** Renews the gain for the present wind heading. True if it had changed. */
export function turnShore(data: ShoreData, lake: Lake, fetch: ReturnType<typeof windFetch>, { xs, zs }: Pick<WaterShape, "xs" | "zs">)
{
    if (data.bearing === windHeading()) {return false;}
    data.bearing = windHeading();
    for (const [i, gain] of data.damping.entries())
    {
        if (!gain) {continue;}
        const x = lake.x + (xs[i % xs.length] ?? 0);
        const z = lake.z + (zs[Math.floor(i / xs.length)] ?? 0);
        data.field[4 * i] = gain * Math.sqrt(Math.min(1, fetch(x, z, data.bearing) / lake.radius));
    }
    return true;
}
