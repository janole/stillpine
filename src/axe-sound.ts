import type { Random } from "./noise.ts";

// The axe's sounds, synthesised afresh for every blow: the head through the air, the knock of a
// trunk with its fibres giving way, the duller knock of wood that yields nothing more, the ring of
// steel on stone and a thud in the soil.

/** What there is to hear of a swing. */
export type AxeNoise = "swing" | "wood" | "dull" | "stone" | "ground";

type Fill = (samples: Float32Array, rate: number, random: Random) => void;
type Tone = readonly [frequency: number, level: number, decay: number];

/** Decaying tones under a burst of noise. `bright` runs from muffled to crisp. */
function knock(tones: readonly Tone[], noise: { level: number; decay: number; bright: number }): Fill
{
    return (samples, rate, random) =>
    {
        const pitch = 0.95 + 0.1 * random();
        const tail = samples.length / rate;
        let low = 0;
        for (let i = 0; i < samples.length; i++)
        {
            const t = i / rate;
            low += noise.bright * (2 * random() - 1 - low);
            let value = noise.level * low * Math.exp(-noise.decay * t);
            for (const [frequency, level, decay] of tones) {value += level * Math.sin(2 * Math.PI * frequency * pitch * t) * Math.exp(-decay * t);}
            samples[i] = Math.max(-1, Math.min(1, value * Math.min(1, t * 2500) * Math.min(1, (tail - t) * 60)));
        }
    };
}

function swing(samples: Float32Array, rate: number, random: Random): void
{
    let low = 0;
    let band = 0;
    for (let i = 0; i < samples.length; i++)
    {
        const u = i / samples.length;
        const loud = Math.sin(Math.PI * u ** 1.6) ** 3;
        // A band of noise whose pitch rises with the speed of the head.
        const pull = 2 * Math.sin(Math.PI * (260 + 520 * loud) / rate);
        low += pull * band;
        band += pull * (2 * random() - 1 - low - 0.5 * band);
        samples[i] = Math.max(-1, Math.min(1, 1.6 * band * loud));
    }
}

const chop = knock([[118, 0.5, 26], [287, 0.34, 34], [655, 0.16, 55]], { level: 0.75, decay: 70, bright: 0.6 });

/** Every sound with its length in seconds and its level in the mix. */
export const axeNoises: Readonly<Record<AxeNoise, { seconds: number; level: number; fill: Fill }>> = {
    swing: { seconds: 0.26, level: 0.16, fill: swing },
    wood: {
        seconds: 0.34,
        level: 0.6,
        fill: (samples, rate, random) =>
        {
            chop(samples, rate, random);
            // A few fibres tear after the blow.
            for (let tear = 0; tear < 5; tear++)
            {
                const from = Math.floor(rate * (0.02 + 0.14 * random()));
                const level = 0.06 + 0.12 * random();
                for (let i = 0; i < 0.012 * rate && from + i < samples.length; i++) {samples[from + i] = Math.max(-1, Math.min(1, (samples[from + i] ?? 0) + level * (2 * random() - 1) * Math.exp(-350 * i / rate)));}
            }
        },
    },
    dull: { seconds: 0.3, level: 0.5, fill: knock([[96, 0.6, 24], [214, 0.3, 40]], { level: 0.35, decay: 90, bright: 0.25 }) },
    stone: { seconds: 0.5, level: 0.32, fill: knock([[2140, 0.3, 17], [3390, 0.24, 22], [5230, 0.16, 32], [310, 0.25, 70]], { level: 0.6, decay: 160, bright: 0.95 }) },
    ground: { seconds: 0.28, level: 0.5, fill: knock([[68, 0.65, 24]], { level: 0.7, decay: 38, bright: 0.13 }) },
};
