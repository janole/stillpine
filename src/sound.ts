import type { DrivingFrame } from "./driving.ts";
import { fillStep, footSurface, stepRate } from "./footsteps.ts";
import type { Bob, GaitFeel } from "./gait.ts";
import { runShare } from "./gait.ts";
import { watchAttention } from "./idle.ts";
import { createRandom } from "./noise.ts";
import type { Terrain } from "./terrain.ts";
import type { wagonSound } from "./wagon-sound.ts";
import type { Pose, Trunk } from "./walker.ts";

// Original procedural audio. The first click unlocks sound, and a missing audio device
// must never keep the walker from starting. Mute is local to this visit.
/** Connect the live walk settings, heel strikes and optional wagon to the page’s audio mix. */
export function attachSound(terrain: Terrain, feel: GaitFeel, trunks?: readonly Trunk[])
{
    const surface = footSurface(terrain);
    const random = createRandom(terrain.seed + 793);
    let mix: ReturnType<typeof createMix> | undefined;
    let drive: ReturnType<typeof wagonSound> | undefined;
    let inside = false;
    let muted = false;
    let held = false;
    let away = false;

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
        vehicle: (frame: DrivingFrame, paused: boolean) =>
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
                drive(frame.running && !paused && !away && !muted && mix.context.state === "running" ? frame : undefined);
            }
            catch
            {
                // A failed source must leave both the driver and the forest running.
                drive(undefined);
                drive = undefined;
            }
        },
        muted: () => muted,
        setMuted: (next: boolean) =>
        {
            muted = next;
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
    return { context, master, wind, steps, windowFilter };
}
