import { moistureField } from "./floor-placement.ts";
import type { Random } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";

// The road shader darkens the ruts from damp 0.32 to 0.9. Only the fullest pockets splash.
// Off the road, use the same broad moss patches as the floor, ignoring texture-scale flecks.
type Surface = "gravel" | "duff" | "moss" | "wet" | "puddle";

/** Sample ten centimetres to either side, following the standing foot in bobOffset. */
export function footSurface(terrain: Terrain)
{
    const moisture = moistureField(terrain);
    return (pose: Pose, step: number): Surface =>
    {
        const side = step % 2 === 0 ? 0.1 : -0.1;
        const x = pose.x + side * Math.cos(pose.yaw);
        const z = pose.z - side * Math.sin(pose.yaw);
        const { road, shore } = terrain.surface(x, z);
        if (road.edge <= 0)
        {
            if (road.damp >= 0.9) {return "puddle";}
            return road.damp >= 0.45 ? "wet" : "gravel";
        }
        if (shore < 1.5) {return "wet";}
        return moisture(x, z, shore) >= 0.45 ? "moss" : "duff";
    };
}

// Short grains of filtered noise. A sole compresses moss almost silently, snaps dry
// needles in a longer rustle and scatters small, hard chips on gravel.
const textures = {
    gravel: { grains: 64, length: 0.012, brightness: 0.82, gain: 0.11 },
    duff: { grains: 85, length: 0.026, brightness: 0.44, gain: 0.055 },
    moss: { grains: 32, length: 0.035, brightness: 0.14, gain: 0.037 },
    wet: { grains: 55, length: 0.02, brightness: 0.28, gain: 0.075 },
    puddle: { grains: 96, length: 0.028, brightness: 0.62, gain: 0.068 },
};

/** Sample rate of the synthesised steps, enough for the hiss of fine gravel. */
export const stepRate = 24_000;

/** Render a fresh heel impact, sole scuff and loose material for one landing. */
export function fillStep(samples: Float32Array, surface: Surface, random: Random): void
{
    const { grains, length, brightness, gain } = textures[surface];
    const roll = 0.065 + 0.045 * random();
    burst(samples, random, 0, 0.15, 0.045, 0.9);
    burst(samples, random, roll, 0.12, 0.075, 0.4);
    for (let i = 0; i < grains; i++)
    {
        const start = (random() < 0.6 ? 0 : roll) + 0.14 * random() ** 2;
        burst(samples, random, start, length * (0.5 + random()), brightness, gain * (0.4 + random()));
    }
    if (surface === "wet" || surface === "puddle")
    {
        const drops = surface === "wet" ? 5 : 20;
        for (let i = 0; i < drops; i++)
        {
            bubble(samples, random, random() * (surface === "wet" ? 0.12 : 0.27));
        }
    }
}

function burst(samples: Float32Array, random: Random, start: number, duration: number, brightness: number, gain: number): void
{
    const offset = Math.floor(start * stepRate);
    const count = Math.floor(duration * stepRate);
    let low = 0;
    for (let i = 0; i < count; i++)
    {
        low += brightness * (random() * 2 - 1 - low);
        const envelope = Math.min(1, 10 * i / count) * (1 - i / count) ** 2;
        samples[offset + i] = (samples[offset + i] ?? 0) + gain * low * envelope;
    }
}

// Tiny rising resonances as air escapes, with a longer spray in standing water.
function bubble(samples: Float32Array, random: Random, start: number): void
{
    const offset = Math.floor(start * stepRate);
    const frequency = 320 + random() ** 2 * 1700;
    const duration = 0.018 + 0.033 * random();
    for (let i = 0; i < duration * stepRate; i++)
    {
        const time = i / stepRate;
        const u = time / duration;
        const wave = Math.sin(2 * Math.PI * frequency * time * (1 + 0.3 * u));
        samples[offset + i] = (samples[offset + i] ?? 0) + 0.055 * wave * Math.min(1, u * 15) * (1 - u) ** 3;
    }
}
