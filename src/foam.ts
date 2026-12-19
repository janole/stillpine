import type { shoreRocks } from "./lakebed-placement.ts";
import { smoothstep } from "./noise.ts";
import { originalWaves, windHeading } from "./spectrum.ts";
import type { WaterSampler } from "./water-sampler.ts";

// Follow small patches in world metres. Keep only the last two seconds of
// emissions, sampled on scene ticks so a seek can reconstruct the same trail.
export const foamCapacity = 64;
const rate = 10;
const lifetime = 2;

type Source = { x: number; z: number; radius: number; strength: number };
type Emit = (source: Source, vx: number, vz: number) => void;
type Column = (x: number, z: number) => { wet: boolean; flow: [number, number] };

/** Exposed contacts on the upwind faces of stones crossing the waterline. */
export function rockWash(rocks: ReturnType<typeof shoreRocks>, water: WaterSampler)
{
    const bearing = windHeading();
    const dx = Math.cos(bearing);
    const dz = Math.sin(bearing);
    const contacts: { x: number; z: number; radius: number; exposure: number }[] = [];
    for (const rock of rocks)
    {
        const height = (water.meanLevel - rock.y) / (rock.radius * rock.scale);
        if (Math.abs(height) >= 1) {continue;}
        const angle = bearing + rock.rotation[1];
        const reach = rock.radius * Math.sqrt(1 - height ** 2) / Math.hypot(Math.cos(angle), Math.sin(angle) / 0.72);
        const x = rock.x - reach * dx;
        const z = rock.z - reach * dz;
        if (!water.sample(x, z).wet) {continue;}
        const exposure = smoothstep(8, 40, water.fetch(x, z));
        if (exposure > 0 && reach > 0.4) {contacts.push({ x, z, radius: Math.min(0.38, reach * 0.6), exposure });}
    }
    // Use the longest reference wave as the wash period even with fine ripples.
    const k = 2 * Math.PI / (originalWaves[0]?.length ?? 2.6);
    return (time: number, wind: number, emit: (source: Source) => void) =>
    {
        if (wind <= 1) {return;}
        for (const point of contacts)
        {
            const crest = Math.sin(Math.sqrt(9.81 * k) * time - k * (dx * point.x + dz * point.z));
            const strength = smoothstep(0.92, 1, crest) * point.exposure * smoothstep(1, 1.5, wind);
            if (strength > 0) {emit({ ...point, strength: strength * 0.5 });}
        }
    };
}

/** The local path visits only current sources. History retains releases after the source moves on. */
export function createFoam(history: boolean, sample: Column, events?: WaterSampler["disturbances"], wash?: ReturnType<typeof rockWash>)
{
    const deposits = history ? new Float64Array(foamCapacity * 7) : undefined;
    let count = 0;
    let next = 0;
    let previous = Number.NaN;

    function sources(time: number, wind: number, emit: Emit)
    {
        function release(point: Source)
        {
            const { wet, flow } = sample(point.x, point.z);
            if (wet) {emit(point, ...flow);}
        }
        for (const packet of events?.at(time) ?? [])
        {
            const strength = smoothstep(0.08, 0.3, Math.abs(packet.strength));
            if (strength > 0) {release({ x: packet.x, z: packet.z, radius: packet.radius * 1.4, strength });}
        }
        wash?.(time, wind, release);
    }

    function update(time: number, wind: number, draw: Emit)
    {
        if (!deposits)
        {
            sources(time, wind, draw);
            return;
        }
        const tick = Math.floor(time * rate);
        if (!Number.isFinite(previous) || time < previous || time - previous > 0.25)
        {
            count = next = 0;
            previous = (tick - lifetime * rate) / rate;
        }
        const steps = Math.min(lifetime * rate, tick - Math.floor(previous * rate));
        for (let remaining = steps - 1; remaining >= 0; remaining--)
        {
            const start = (tick - remaining) / rate;
            sources(start, wind, ({ x, z, radius, strength }, vx, vz) =>
            {
                deposits.set([x, z, radius, strength, start, vx, vz], next * 7);
                next = (next + 1) % foamCapacity;
                count = Math.min(count + 1, foamCapacity);
            });
        }
        previous = time;
        render(deposits, time, draw);
    }

    function render(buffer: Float64Array, time: number, draw: Emit)
    {
        for (let n = 0; n < count; n++)
        {
            const index = ((next + foamCapacity - 1 - n) % foamCapacity) * 7;
            const age = time - (buffer[index + 4] ?? 0);
            if (age >= lifetime)
            {
                count = n;
                break;
            }
            const vx = buffer[index + 5] ?? 0;
            const vz = buffer[index + 6] ?? 0;
            const x = (buffer[index] ?? 0) + age * vx;
            const z = (buffer[index + 1] ?? 0) + age * vz;
            if ((vx || vz) && !sample(x, z).wet) {continue;}
            const radius = (buffer[index + 2] ?? 0) + age * 0.13;
            const strength = (buffer[index + 3] ?? 0) * smoothstep(0, 0.1, age) * (1 - age / lifetime) ** 2;
            draw({ x, z, radius, strength }, vx, vz);
        }
    }
    return { update, bytes: deposits?.byteLength ?? 0 };
}
