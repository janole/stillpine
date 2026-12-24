import { Box3, BufferAttribute, BufferGeometry, Ray, Sphere, Vector3 } from "three";

import { breeze } from "./breeze.ts";
import type { Lake } from "./lakes.ts";
import { smoothstep } from "./noise.ts";
import type { windFetch } from "./shoaling.ts";
import { turnShore } from "./shoaling.ts";
import { originalWaves, waveAmplitudes, windHeading } from "./spectrum.ts";
import type { WaterConditions } from "./water.ts";
import type { WaterShape } from "./water-shape.ts";
import { resolvedModes, surfaceModes } from "./water-shape.ts";
import { waveNoise } from "./wave-noise.ts";

/** The surface's buffers, with the wind's share of the shore field renewed by `turn`. */
export function waterSurface(shape: WaterShape, lake: Lake, fetch: ReturnType<typeof windFetch>)
{
    const { xs, zs, position, uv, index, bank, coast, regions } = shape;
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("uv", new BufferAttribute(uv, 2));
    geometry.setAttribute("bankDistance", new BufferAttribute(bank, 1));
    geometry.setIndex(new BufferAttribute(index, 1));
    geometry.boundingSphere = new Sphere(new Vector3(), Math.SQRT2 * (lake.radius + 21) + 0.1);
    const field = coast && new BufferAttribute(coast.field, 4);
    if (field) {geometry.setAttribute("shoreField", field);}
    const turn = () =>
    {
        if (coast && field && turnShore(coast, lake, fetch, { xs, zs })) {field.needsUpdate = true;}
    };
    return { geometry, bank, regions, turn };
}

/** Moves the surface with the waves. One triangle buffer serves drawing and vertical contact rays, in lake-local metres. */
export function waterGrid(shape: WaterShape, surface: ReturnType<typeof waterSurface>, lake: Lake, water: WaterConditions, seed: number)
{
    const { geometry, bank } = surface;
    const { xs, zs } = shape;
    if (!shape.waves) {return undefined;}
    const { active, coefficients, bounds: [left, top, right, bottom] } = shape.waves;
    const position = geometry.getAttribute("position") as BufferAttribute;
    const spectrum = water.waves === "spectrum";
    const modes = surfaceModes(seed, lake, water);
    const waves = resolvedModes(seed, lake, water).map(({ angle, omega, phase }) =>
        ({ dx: Math.cos(angle), dz: Math.sin(angle), omega, phase, amplitude: 0 }));
    const field = shape.coast?.field;

    // Gusts vary over metres. Share the envelope across nearby vertices.
    const patch = 0.2;
    const width = Math.max(0, Math.ceil((right - left) / patch)) + 2;
    const gusts = new Float32Array(width * (Math.max(0, Math.ceil((bottom - top) / patch)) + 2));
    const drift = { x: 0, z: 0 };
    // How much of a vertex's spatial sine and cosine goes into its height, x and z, six numbers per wave.
    const terms = new Float64Array(6 * waves.length);
    const moved = { x: 0, y: 0, z: 0 };
    const first = 3 * (active[0] ?? 0);
    const length = 3 * ((active.at(-1) ?? -1) + 1) - first;
    let lastTime = Number.NaN;
    let lastWind = Number.NaN;
    let bearing = windHeading();
    let drawn = true;

    function update(time: number)
    {
        prepare(time);
        if (drawn) {return;}
        drawn = true;
        const target = position.array;
        for (let n = 0; n < active.length; n++)
        {
            move(n);
            const at = 3 * (active[n] ?? 0);
            target[at] = moved.x;
            target[at + 1] = moved.y;
            target[at + 2] = moved.z;
        }
        // Send only the rows the waves reach.
        position.clearUpdateRanges();
        position.addUpdateRange(first, length);
        position.needsUpdate = true;
    }

    // Separate spatial phase from time so each mode needs only one sin/cos pair per frame.
    function prepare(time: number)
    {
        const changed = lastWind !== water.wind || bearing !== windHeading();
        if (time === lastTime && !changed) {return;}
        if (changed) {refreshWind();}
        lastTime = time;
        drawn = false;
        for (const [i, { phase, omega, amplitude, dx, dz }] of waves.entries())
        {
            const angle = phase - omega * time;
            const sign = spectrum ? Math.sign(amplitude) : 1;
            const sin = amplitude * Math.sin(angle);
            const cos = amplitude * Math.cos(angle);
            const sideways = spectrum ? 1 : 0;
            terms.set([sign * cos, sin, -sideways * sign * sin * dx, sideways * cos * dx, -sideways * sign * sin * dz, sideways * cos * dz], 6 * i);
        }
        const travelled = time * breeze.rate / (breeze.x ** 2 + breeze.z ** 2);
        drift.x = travelled * breeze.x;
        drift.z = travelled * breeze.z;
        gusts.fill(Number.NaN);
    }

    function refreshWind()
    {
        surface.turn();
        lastWind = water.wind;
        bearing = windHeading();
        const amplitudes = spectrum ? waveAmplitudes(modes, lastWind, lake.radius, bearing)
            : originalWaves.map(({ slope, length }) => -lastWind * slope * length / (2 * Math.PI));
        for (const [i, wave] of waves.entries()) {wave.amplitude = amplitudes[i] ?? 0;}
    }

    function gust(i: number, j: number): number
    {
        const n = j * width + i;
        const cached = gusts[n] ?? Number.NaN;
        if (!Number.isNaN(cached)) {return cached;}
        const u = i * patch + lake.x + left - drift.x;
        const v = j * patch + lake.z + top - drift.z;
        const value = waveNoise(u * 0.14, v * 0.14) + 0.62 * waveNoise(u * 0.38, v * 1.1);
        gusts[n] = value;
        return value;
    }

    // Puts the nth active vertex where the waves have it, in `moved`.
    function move(n: number)
    {
        const index = active[n] ?? 0;
        const row = Math.floor(index / xs.length);
        const x = xs[index - row * xs.length] ?? 0;
        const z = zs[row] ?? 0;
        let height = 0;
        let sx = 0;
        let sz = 0;
        let p = 2 * waves.length * n;
        for (let i = 0; i < terms.length; i += 6)
        {
            const s = coefficients[p++] ?? 0;
            const c = coefficients[p++] ?? 0;
            height += s * (terms[i] ?? 0) + c * (terms[i + 1] ?? 0);
            sx += s * (terms[i + 2] ?? 0) + c * (terms[i + 3] ?? 0);
            sz += s * (terms[i + 4] ?? 0) + c * (terms[i + 5] ?? 0);
        }
        const u = (x - left) / patch;
        const v = (z - top) / patch;
        const i = Math.floor(u);
        const j = Math.floor(v);
        const f = u - i;
        const g = v - j;
        const low = (1 - f) * gust(i, j) + f * gust(i + 1, j);
        const high = (1 - f) * gust(i, j + 1) + f * gust(i + 1, j + 1);
        const gain = (field ? field[4 * index] ?? 0 : 1) * (0.3 + 0.8 * smoothstep(-0.55, 0.55, (1 - g) * low + g * high));
        // As precise as the buffer they are drawn from.
        moved.x = Math.fround(x + sx * gain);
        moved.y = Math.fround(height * gain);
        moved.z = Math.fround(z + sz * gain);
    }

    // Asks only for the triangles around the place, so nothing has to be drawn for it.
    function contact(x: number, z: number, time: number)
    {
        prepare(time);
        return triangleContact(vertex, xs, zs, x - lake.x, z - lake.z, lake.level);
    }

    function vertex(index: number, target: Vector3)
    {
        const n = place(active, index);
        if (active[n] === index)
        {
            move(n);
            target.set(moved.x, moved.y, moved.z);
        }
        else {target.set(xs[index % xs.length] ?? 0, 0, zs[Math.floor(index / xs.length)] ?? 0);}
    }

    // Includes the sideways shift and all vertical motion.
    const reach = new Box3(new Vector3(lake.x + left - 1, lake.level - 0.1, lake.z + top - 1), new Vector3(lake.x + right + 1, lake.level + 0.1, lake.z + bottom + 1));
    return { geometry, bank, reach, update, contact };
}

// Where a number is in an ascending list, or where it would be.
function place(list: Uint32Array, wanted: number)
{
    let low = 0;
    let high = list.length;
    while (low < high)
    {
        const middle = (low + high) >> 1;
        if ((list[middle] ?? 0) < wanted) {low = middle + 1;}
        else {high = middle;}
    }
    return low;
}

function triangleContact(vertex: (index: number, target: Vector3) => void, xs: Float32Array, zs: Float32Array, x: number, z: number, level: number)
{
    const ray = new Ray(new Vector3(x, 1, z), new Vector3(0, -1, 0));
    const col = xs.findIndex(p => p > ray.origin.x) - 1;
    const row = zs.findIndex(p => p > ray.origin.z) - 1;
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    const hit = new Vector3();
    // Horizontal travel is below one fine cell. Include neighbours on both
    // sides, with the diagonal and winding of the drawn triangles.
    for (let j = Math.max(0, row - 1); j <= Math.min(row + 1, zs.length - 2); j++)
    {
        for (let i = Math.max(0, col - 1); i <= Math.min(col + 1, xs.length - 2); i++)
        {
            const here = j * xs.length + i;
            const below = here + xs.length;
            for (const [p, q, r] of [[here, below, here + 1], [below, below + 1, here + 1]] as const)
            {
                vertex(p, a);
                vertex(q, b);
                vertex(r, c);
                if (ray.intersectTriangle(a, b, c, true, hit))
                {
                    return { height: level + hit.y, normal: b.sub(a).cross(c.sub(a)).normalize().toArray() };
                }
            }
        }
    }
    return undefined;
}
