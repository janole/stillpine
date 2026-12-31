import type { AxeNoise } from "./axe-sound.ts";
import { axeNoises } from "./axe-sound.ts";
import type { DrivingFrame } from "./driving.ts";
import { fellNoises } from "./fell-sound.ts";
import type { FellingFrame } from "./felling.ts";
import { fillStep, footSurface, stepRate } from "./footsteps.ts";
import type { Bob, GaitFeel } from "./gait.ts";
import { runShare } from "./gait.ts";
import { watchAttention } from "./idle.ts";
import { keepMuted, readMuted } from "./mute.ts";
import type { Random } from "./noise.ts";
import { createRandom } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import type { CabinWeather, wagonSound } from "./wagon-sound.ts";
import type { Pose, Trunk } from "./walker.ts";

// Original procedural audio. The first click unlocks sound, and a missing audio device
// must never keep the walker from starting. Mute lasts for this visit (mute.ts).
/** Connect the live walk settings, heel strikes and optional wagon to the page’s audio mix. */
export function attachSound(terrain: Terrain, feel: GaitFeel, trunks?: readonly Trunk[])
{
    const surface = footSurface(terrain);
    const random = createRandom(terrain.seed + 793);
    let mix: ReturnType<typeof createMix> | undefined;
    let drive: ReturnType<typeof wagonSound> | undefined;
    let inside = false;
    let muted = readMuted();
    let held = false;
    let away = false;
    let rushing = 0;

    const update = (): void =>
    {
        if (!mix) {return;}
        const { context, master, wind, steps } = mix;
        master.gain.setTargetAtTime(muted || away || held ? 0 : 1, context.currentTime, 0.012);
        wind.gain.setTargetAtTime(feel.ambience ? 0.024 : 0, context.currentTime, 0.15);
        steps.gain.setTargetAtTime(feel.footsteps ? 1 : 0, context.currentTime, 0.012);
    };
    window.addEventListener("click", () =>
    {
        if (typeof AudioContext === "undefined") {return;}
        try
        {
            if (!mix)
            {
                mix = createMix(terrain.seed, !!trunks);
                if (trunks)
                {
                    const { context, master } = mix;
                    void import("./wagon-sound.ts").then(module =>
                    {
                        drive = module.wagonSound(context, master, trunks, createRandom(terrain.seed + 795));
                    }).catch(() => undefined);
                }
                update();
            }
            if (mix.context.state !== "running") {void mix.context.resume().catch(() => undefined);}
        }
        catch
        {
            // A browser may disable audio or limit the number of contexts.
        }
    });
    watchAttention(value =>
    {
        if (away === value) {return;}
        away = value;
        update();
    });

    return {
        update,
        /** The 4×4's own noises, and those of the weather on it. */
        vehicle: (frame: DrivingFrame, paused: boolean, weather: CabinWeather = { rain: 0, wipers: 0 }) =>
        {
            if (!mix || !drive) {return;}
            const cabin = frame.occupied && frame.camera === "cockpit";
            if (inside !== cabin)
            {
                inside = cabin;
                mix.windowFilter?.frequency.setTargetAtTime(inside ? 550 : 12000, mix.context.currentTime, 0.045);
            }
            try
            {
                drive(frame.running && !paused && !away && !muted && mix.context.state === "running" ? frame : undefined, weather);
            }
            catch
            {
                // A failed source must leave both the driver and the forest running.
                drive(undefined, weather);
                drive = undefined;
            }
        },
        /** A stem snapping under the 4×4: a sharp crack and a few fibres tearing after it, dull from inside the cabin. */
        crack: (speed: number, radius: number) =>
        {
            if (!mix || muted || away || held || mix.context.state !== "running") {return;}
            const { context, master } = mix;
            const buffer = context.createBuffer(1, stepRate * 0.5, stepRate);
            fillCrack(buffer.getChannelData(0), stepRate, random);
            const source = context.createBufferSource();
            source.buffer = buffer;
            // Thicker wood breaks lower.
            source.playbackRate.value = (1.35 - 5 * radius) * (0.92 + random() * 0.16);
            const tone = context.createBiquadFilter();
            tone.type = "lowpass";
            tone.frequency.value = inside ? 1100 : 9000;
            const gain = context.createGain();
            gain.gain.value = Math.min(0.75, 0.22 + 4 * radius + 0.025 * speed);
            source.connect(tone).connect(gain).connect(master);
            source.start();
        },
        /** The axe through the air, and what it hit. */
        axe: (noise: AxeNoise) =>
        {
            if (!mix || muted || away || held || mix.context.state !== "running") {return;}
            const { context, master } = mix;
            const { seconds, level, fill } = axeNoises[noise];
            const buffer = context.createBuffer(1, Math.ceil(stepRate * seconds), stepRate);
            fill(buffer.getChannelData(0), stepRate, random);
            const source = context.createBufferSource();
            source.buffer = buffer;
            source.playbackRate.value = 0.94 + random() * 0.12;
            const gain = context.createGain();
            gain.gain.value = level * (0.85 + random() * 0.3);
            source.connect(gain).connect(master);
            source.start();
        },
        /** Trees coming down: the wood giving way, the crowns rushing through the air and the trunks landing. */
        felling: ({ rush, events }: FellingFrame, paused: boolean) =>
        {
            if (!mix) {return;}
            const { context, master } = mix;
            const silent = muted || away || held || paused || context.state !== "running";
            const loud = silent ? 0 : 0.34 * rush ** 1.5;
            if (loud !== rushing)
            {
                rushing = loud;
                mix.rush.gain.setTargetAtTime(loud, context.currentTime, 0.09);
            }
            if (silent) {return;}
            for (const { kind, mass } of events)
            {
                const { seconds, level, fill } = fellNoises[kind];
                const buffer = context.createBuffer(1, Math.ceil(stepRate * seconds), stepRate);
                fill(buffer.getChannelData(0), stepRate, random);
                const source = context.createBufferSource();
                source.buffer = buffer;
                // From a sapling of a few kilograms to a pine of two tonnes.
                const heavy = Math.min(1, Math.max(0, Math.log10(Math.max(1, mass)) / 3.3));
                source.playbackRate.value = (1.9 - 0.95 * heavy) * (0.95 + random() * 0.1);
                const gain = context.createGain();
                gain.gain.value = level * (0.15 + 0.85 * heavy ** 2);
                source.connect(gain).connect(master);
                source.start();
            }
        },
        muted: () => muted,
        setMuted: (next: boolean) =>
        {
            muted = next;
            keepMuted(next);
            update();
        },
        /** Silence while the game waits behind the menu. */
        hold: (next: boolean) =>
        {
            held = next;
            update();
        },
        land: (pose: Pose, bob: Bob) =>
        {
            if (!mix || muted || away || !feel.footsteps || mix.context.state !== "running") {return;}
            const { context, steps } = mix;
            const source = context.createBufferSource();
            const buffer = context.createBuffer(1, stepRate * 0.36, stepRate);
            fillStep(buffer.getChannelData(0), surface(pose, Math.floor(bob.phase)), random);
            source.buffer = buffer;
            source.playbackRate.value = 0.94 + random() * 0.12;
            const gain = context.createGain();
            gain.gain.value = bob.strength * (0.58 + 0.24 * runShare(bob)) * (0.9 + random() * 0.2);
            source.connect(gain).connect(steps);
            source.start();
        },
    };
}

/** Fills one break: the first snap, up to six smaller ones behind it and the stem's short knock. */
export function fillCrack(samples: Float32Array, rate: number, random: Random): void
{
    const snaps = [{ at: 0, level: 1 }, ...Array.from({ length: 6 }, () => ({ at: 0.012 + 0.2 * random() ** 1.6, level: 0.12 + 0.35 * random() }))];
    let last = 0;
    for (let i = 0; i < samples.length; i++)
    {
        const t = i / rate;
        const noise = random() * 2 - 1;
        // The difference of neighbouring samples keeps the snaps bright.
        const sharp = 0.75 * noise - 0.5 * last;
        last = noise;
        let value = 0.4 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-28 * t);
        for (const { at, level } of snaps) {if (t >= at) {value += sharp * level * Math.exp(-(t - at) * 95);}}
        samples[i] = Math.max(-1, Math.min(1, value * Math.min(1, t * 3000)));
    }
}

function createMix(seed: number, wagon: boolean)
{
    const context = new AudioContext();
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);
    const steps = context.createGain();
    steps.connect(master);
    const wind = context.createGain();
    wind.gain.value = 0;
    const windowFilter = wagon ? context.createBiquadFilter() : undefined;
    if (windowFilter)
    {
        windowFilter.frequency.value = 12000;
        wind.connect(windowFilter).connect(master);
    }
    else {wind.connect(master);}

    // Independent trees on either side. Slow gusts open the canopy's low pass filter
    // on a different period from the noise loop, so the rustle keeps changing.
    const random = createRandom(seed + 794);
    const leaves = context.createBufferSource();
    const noise = context.createBuffer(2, 6 * stepRate, stepRate);
    for (let channel = 0; channel < 2; channel++)
    {
        const samples = noise.getChannelData(channel);
        for (let i = 0; i < samples.length; i++) {samples[i] = random() * 2 - 1;}
    }
    leaves.buffer = noise;
    leaves.loop = true;
    const canopy = context.createBiquadFilter();
    canopy.type = "lowpass";
    canopy.frequency.value = 960;
    canopy.Q.value = -3;
    for (const [rate, depth] of [[0.073, 410], [0.19, 240], [0.41, 90]] as const)
    {
        const gust = context.createOscillator();
        gust.frequency.value = rate;
        const amount = context.createGain();
        amount.gain.value = depth;
        gust.connect(amount).connect(canopy.frequency);
        gust.start();
    }
    leaves.connect(canopy).connect(wind);
    leaves.start();
    // The same leaves close by, for a crown on its way down.
    const crown = context.createBiquadFilter();
    crown.type = "bandpass";
    crown.frequency.value = 1500;
    crown.Q.value = 0.4;
    const rush = context.createGain();
    rush.gain.value = 0;
    leaves.connect(crown).connect(rush).connect(master);
    return { context, master, wind, steps, rush, windowFilter };
}
