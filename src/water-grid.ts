import { PlaneGeometry, Ray, Vector3 } from "three/webgpu";

import { breeze } from "./breeze.ts";
import type { Lake } from "./lakes.ts";
import { smoothstep } from "./noise.ts";
import { namedViews } from "./route.ts";
import type { ShoreField } from "./shoaling.ts";
import { bendWeight } from "./shoaling.ts";
import { originalWaves, waveAmplitudes, waveModes, windHeading } from "./spectrum.ts";
import type { Terrain } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";
import { waveNoise } from "./wave-noise.ts";

// One tensor grid keeps all edges shared. Concentrate samples where the road
// reaches the lake, then grow cells gradually back to the metre grid.
const fine = 0.05;

function axis(centre: number, extent: number)
{
    const points = [centre];
    for (const sign of [-1, 1])
    {
        let step = fine;
        for (let distance = step; distance < extent - sign * centre; distance += step)
        {
            points.push(centre + sign * distance);
            if (distance >= 4) {step = Math.min(1, step * 1.15);}
        }
    }
    return Float32Array.from(points.sort((a, b) => a - b));
}

function spacing(axis: Float32Array, i: number)
{
    const p = axis[i] ?? 0;
    return Math.max(p - (axis[i - 1] ?? p), (axis[i + 1] ?? p) - p);
}

/** Shared triangle buffer for drawing and vertical contact rays, in lake-local metres. */
export function waterGrid(terrain: Terrain, lake: Lake, water: WaterConditions, field?: ShoreField)
{
    const { seed } = terrain;
    const { shore } = namedViews(terrain);
    const extent = lake.radius + 21;
    const xs = axis(shore.x - lake.x - 5 * Math.sin(shore.yaw), extent);
    const zs = axis(shore.z - lake.z - 5 * Math.cos(shore.yaw), extent);
    const geometry = new PlaneGeometry(1, 1, xs.length - 1, zs.length - 1);
    const position = geometry.getAttribute("position");
    const rest = geometry.getAttribute("uv");
    const bank = new Float32Array(position.count);
    const spectrum = water.waves === "spectrum";
    const modes = spectrum ? waveModes(seed, lake.radius) : originalWaves.map(({ length, turn }) =>
    {
        const k = 2 * Math.PI / length;
        return { angle: windHeading() + turn, k, omega: Math.sqrt(9.81 * k), phase: 0 };
    });
    const waves = modes.filter(({ k }) => 2 * Math.PI / k > 3 * fine).map(({ angle, k, omega, phase }) =>
        ({ dx: Math.cos(angle), dz: Math.sin(angle), k, omega, phase, amplitude: 0 }));
    const longest = 2 * Math.PI / (waves[0]?.k ?? Infinity);
    const active: number[] = [];
    const envelopes: number[] = [];
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;

    for (const [j, z] of zs.entries())
    {
        for (const [i, x] of xs.entries())
        {
            const index = j * xs.length + i;
            position.setXYZ(index, x, 0, z);
            const wx = lake.x + x;
            const wz = lake.z + z;
            rest.setXY(index, wx, wz);
            const distance = -lake.shore(wx, wz);
            bank[index] = distance;
            const step = Math.max(spacing(xs, i), spacing(zs, j));
            // Reject wavelengths below three cells and admit them fully at five.
            if (distance <= 0 || step * 3 >= longest) {continue;}
            active.push(index);
            if (!field) {envelopes.push(smoothstep(0, 6, distance));}
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, z);
            bottom = Math.max(bottom, z);
        }
    }
    const coast = field?.(geometry, bank);
    function spatialPhases()
    {
        const phases: number[] = [];
        for (const [n, index] of active.entries())
        {
            const x = position.getX(index);
            const z = position.getZ(index);
            const wx = lake.x + x;
            const wz = lake.z + z;
            const step = Math.max(spacing(xs, index % xs.length), spacing(zs, Math.floor(index / xs.length)));
            const px = spectrum ? wx + 0.085 * waveNoise(wx, wz) : wx;
            const pz = spectrum ? wz + 0.085 * waveNoise(wx + 17.3, wz + 17.3) : wz;
            const advance = coast?.data.getY(index) ?? 0;
            const envelope = envelopes[n] ?? 1;
            for (const { dx, dz, k } of waves)
            {
                const radial = (dx * x + dz * z) / lake.radius;
                const projection = bendWeight(k) * radial;
                const bend = advance * projection;
                // Keep the grid filter conservative where the shelf compresses crests.
                const compression = coast && advance ? Math.max(1, Math.hypot(
                    dx + projection * coast.data.getZ(index), dz + projection * coast.data.getW(index),
                )) : 1;
                const weight = envelope * smoothstep(3, 5, 2 * Math.PI / (k * step * compression));
                const angle = k * (px * dx + pz * dz + bend);
                phases.push(weight * Math.sin(angle), weight * Math.cos(angle));
            }
        }
        return Float32Array.from(phases);
    }
    const coefficients = spatialPhases();
    const localGain = coast ? (index: number) => coast.data.getX(index) : () => 1;

    // Gusts vary over metres. Share the envelope across nearby vertices.
    const patch = 0.2;
    const width = Math.ceil((right - left) / patch) + 2;
    const gusts = new Float32Array(width * (Math.ceil((bottom - top) / patch) + 2));
    let lastTime = Number.NaN;
    let lastWind = Number.NaN;
    let bearing = windHeading();

    // Separate spatial phase from time so each mode needs only one sin/cos pair per frame.
    function update(time: number)
    {
        const changed = lastWind !== water.wind || bearing !== windHeading();
        if (time === lastTime && !changed) {return;}
        if (changed)
        {
            refreshWind();
        }
        lastTime = time;
        displace(time);
    }

    function refreshWind()
    {
        coast?.update();
        lastWind = water.wind;
        bearing = windHeading();
        const amplitudes = spectrum ? waveAmplitudes(modes, lastWind, lake.radius, bearing)
            : originalWaves.map(({ slope, length }) => -lastWind * slope * length / (2 * Math.PI));
        for (const [i, wave] of waves.entries()) {wave.amplitude = amplitudes[i] ?? 0;}
    }

    function displace(time: number)
    {
        const terms = waves.map(({ phase, omega, amplitude, dx, dz }) =>
        {
            const angle = phase - omega * time;
            return {
                dx, dz, sign: spectrum ? Math.sign(amplitude) : 1,
                sin: amplitude * Math.sin(angle), cos: amplitude * Math.cos(angle),
            };
        });
        const drift = time * breeze.rate / (breeze.x ** 2 + breeze.z ** 2);
        let p = 0;
        gusts.fill(Number.NaN);
        function gust(i: number, j: number): number
        {
            const n = j * width + i;
            const cached = gusts[n] ?? Number.NaN;
            if (Number.isFinite(cached)) {return cached;}
            const u = i * patch + lake.x + left - drift * breeze.x;
            const v = j * patch + lake.z + top - drift * breeze.z;
            const value = waveNoise(u * 0.14, v * 0.14) + 0.62 * waveNoise(u * 0.38, v * 1.1);
            gusts[n] = value;
            return value;
        }
        for (const index of active)
        {
            const x = xs[index % xs.length] ?? 0;
            const z = zs[Math.floor(index / xs.length)] ?? 0;
            let height = 0;
            let sx = 0;
            let sz = 0;
            for (const term of terms)
            {
                const s = (coefficients[p++] ?? 0) * term.sign;
                const c = coefficients[p++] ?? 0;
                height += s * term.cos + c * term.sin;
                const shift = spectrum ? c * term.cos - s * term.sin : 0;
                sx += term.dx * shift;
                sz += term.dz * shift;
            }
            const u = (x - left) / patch;
            const v = (z - top) / patch;
            const i = Math.floor(u);
            const j = Math.floor(v);
            const f = u - i;
            const g = v - j;
            const low = (1 - f) * gust(i, j) + f * gust(i + 1, j);
            const high = (1 - f) * gust(i, j + 1) + f * gust(i + 1, j + 1);
            const gain = localGain(index) * (0.3 + 0.8 * smoothstep(-0.55, 0.55, (1 - g) * low + g * high));
            position.setXYZ(index, x + sx * gain, height * gain, z + sz * gain);
        }
        position.needsUpdate = true;
    }

    function contact(x: number, z: number, time: number)
    {
        update(time);
        return triangleContact(geometry, xs, zs, x - lake.x, z - lake.z, lake.level);
    }
    return { geometry, bank, update, contact };
}

function triangleContact(geometry: PlaneGeometry, xs: Float32Array, zs: Float32Array, x: number, z: number, level: number)
{
    const position = geometry.getAttribute("position");
    const ray = new Ray(new Vector3(x, 1, z), new Vector3(0, -1, 0));
    const col = xs.findIndex(p => p > ray.origin.x) - 1;
    const row = zs.findIndex(p => p > ray.origin.z) - 1;
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    const hit = new Vector3();
    // Horizontal travel is below one fine cell. Include neighbours on both
    // sides, using PlaneGeometry's actual diagonal and winding.
    const indices = geometry.index;
    if (!indices) {throw new Error("Missing lake triangles");}
    for (let j = Math.max(0, row - 1); j <= Math.min(row + 1, zs.length - 2); j++)
    {
        for (let i = Math.max(0, col - 1); i <= Math.min(col + 1, xs.length - 2); i++)
        {
            const first = 6 * (j * (xs.length - 1) + i);
            for (const n of [first, first + 3])
            {
                a.fromBufferAttribute(position, indices.getX(n));
                b.fromBufferAttribute(position, indices.getX(n + 1));
                c.fromBufferAttribute(position, indices.getX(n + 2));
                if (ray.intersectTriangle(a, b, c, true, hit))
                {
                    return { height: level + hit.y, normal: b.sub(a).cross(c.sub(a)).normalize().toArray() };
                }
            }
        }
    }
    return undefined;
}
