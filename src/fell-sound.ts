import type { Random } from "./noise.ts";

// The sounds of a tree coming down, synthesised afresh for each: the last wood groaning and
// tearing, and the trunk and its branches hitting the ground. The rush of the crown in between is
// the forest's own noise in `sound.ts`, as loud as the tree is fast.

/** How long each lasts, in seconds, and its level in the mix. */
export const fellNoises = {
    creak: { seconds: 2.6, level: 0.5, fill: fillCreak },
    thud: { seconds: 1.8, level: 0.85, fill: fillThud },
} as const;

function fillCreak(samples: Float32Array, rate: number, random: Random): void
{
    const seconds = samples.length / rate;
    // Fibres go one by one, then ever faster.
    const snaps: { at: number; level: number; pitch: number }[] = [];
    for (let t = 0.02; t < seconds - 0.15; t += 0.02 + (0.05 + 0.3 * random()) * (1 - 0.8 * t / seconds))
    {
        snaps.push({ at: Math.floor(t * rate), level: (0.12 + 0.5 * random() ** 2) * (0.5 + 0.5 * t / seconds), pitch: 260 + 900 * random() });
    }
    let phase = 0;
    let low = 0;
    for (let i = 0; i < samples.length; i++)
    {
        const t = i / rate;
        // Wood sticking and slipping: a low, uneven buzz that sinks as the tree leans.
        phase += (74 - 14 * t + 9 * Math.sin(5.1 * t) + 5 * Math.sin(13.7 * t)) / rate;
        const slip = (phase % 1) ** 6;
        low += 0.2 * (2 * random() - 1 - low);
        samples[i] = (0.3 * slip + 0.25 * low * slip) * Math.sin(Math.PI * t / seconds) ** 0.6;
    }
    for (const { at, level, pitch } of snaps)
    {
        for (let i = 0; i < 0.07 * rate && at + i < samples.length; i++)
        {
            const t = i / rate;
            samples[at + i] = (samples[at + i] ?? 0) + level * (0.6 * (2 * random() - 1) * Math.exp(-150 * t) + 0.5 * Math.sin(2 * Math.PI * pitch * t) * Math.exp(-90 * t)) * Math.min(1, t * 4000);
        }
    }
    limit(samples, rate);
}

function fillThud(samples: Float32Array, rate: number, random: Random): void
{
    const crackle = Array.from({ length: 26 }, () => ({ at: 0.02 + 0.8 * random() ** 1.7, level: 0.1 + 0.3 * random() }));
    let low = 0;
    let soft = 0;
    for (let i = 0; i < samples.length; i++)
    {
        const t = i / rate;
        const noise = 2 * random() - 1;
        low += 0.04 * (noise - low);
        soft += 0.35 * (noise - soft);
        const boom = 0.75 * Math.sin(2 * Math.PI * (38 * t + 1.6 * (1 - Math.exp(-14 * t)))) * Math.exp(-7 * t) + 2.4 * low * Math.exp(-9 * t);
        let twigs = 0;
        for (const { at, level } of crackle) {if (t >= at) {twigs += level * Math.exp(-120 * (t - at));}}
        samples[i] = boom + soft * (0.32 * Math.exp(-3.2 * t) + twigs * Math.exp(-1.5 * t));
    }
    limit(samples, rate);
}

/** Keeps within range and starts and ends in silence. */
function limit(samples: Float32Array, rate: number): void
{
    for (let i = 0; i < samples.length; i++)
    {
        samples[i] = Math.max(-1, Math.min(1, (samples[i] ?? 0) * Math.min(1, i / rate * 2500) * Math.min(1, (samples.length - 1 - i) / rate * 30)));
    }
}
