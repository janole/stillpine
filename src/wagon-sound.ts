import type { DrivingFrame } from "./driving.ts";
import type { Random } from "./noise.ts";
import type { Trunk } from "./walker.ts";

// Only check the streamed trunks after a sudden speed loss. Allow for the
// interpolated body trailing the contact by up to one physics step.
function atTree({ x, z, yaw, dimensions }: DrivingFrame, trunks: readonly Trunk[], margin: number)
{
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return trunks.some(tree =>
    {
        const dx = tree.x - x;
        const dz = tree.z - z;
        const side = Math.max(0, Math.abs(dx * c - dz * s) - dimensions.width / 2);
        const end = Math.max(0, Math.abs(dx * s + dz * c) - dimensions.length / 2);
        return side ** 2 + end ** 2 < (tree.radius + margin) ** 2;
    });
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

function tyres(frame: DrivingFrame, previous: DrivingFrame | undefined, dt: number)
{
    let compression = 0;
    let grit = 0;
    let roll = 0;
    let slip = 0;
    for (const [i, wheel] of frame.wheels.entries())
    {
        if (wheel.surface === "air") {continue;}
        const from = previous?.wheels[i];
        if (from && dt > 0) {compression = Math.max(compression, (wheel.travel - from.travel) / dt);}
        const gravel = wheel.surface.endsWith(" gravel");
        grit += gravel ? wheel.surface === "wet gravel" ? 0.45 : 1 : 0;
        roll += wheel.surface === "moss" ? 0.35 : wheel.surface === "mud" ? 0.6 : 1;
        slip += unit((wheel.scrub - 0.35) / 5);
    }
    return { compression, grit, roll, slip };
}

/** Map one uninterrupted drive to continuous levels and isolated impacts in scene time. */
export function wagonCues(trunks: readonly Trunk[])
{
    let previous: DrivingFrame | undefined;
    let nextHit = 0;
    let nextBump = 0;
    return (frame: DrivingFrame) =>
    {
        const { seconds, speed } = frame;
        const dt = previous ? seconds - previous.seconds : 0;
        const loss = previous ? previous.speed - speed : 0;
        const { compression, grit, roll, slip } = tyres(frame, previous, dt);
        let hit = 0;
        let bump = 0;
        if (previous && dt > 0 && dt < 0.2)
        {
            if (seconds >= nextHit && loss > 0.8 + 11 * dt && atTree(frame, trunks, 0.15 + previous.speed / 60))
            {
                hit = unit(loss / 9);
                nextHit = nextBump = seconds + 0.45;
            }
            else if (seconds >= nextBump && compression > 0.72 && speed > 1)
            {
                bump = unit((compression - 0.55) / 1.8);
                nextBump = seconds + 0.22;
            }
        }
        previous = frame;
        return { ...continuous(frame, grit, roll, slip), hit, bump };
    };
}

function continuous({ speed, gear, shifting, rpm, throttle }: DrivingFrame, grit: number, roll: number, slip: number)
{
    const moving = Math.sqrt(unit((speed - 0.12) / 16));
    const load = shifting || gear === 0 ? 0 : Math.abs(throttle);
    const revs = Math.max(800, rpm);
    return {
        rate: revs / 2400,
        engine: (0.032 + 0.014 * unit(revs / 5000) + 0.085 * load) * (shifting ? 0.45 : 1),
        cutoff: 470 + 0.13 * revs + 1550 * load,
        mesh: revs / 60 * (gear < 0 ? 18 : 8 + 2 * gear),
        whine: shifting || !gear ? 0 : (gear < 0 ? 0.017 : 0.007) * (moving + load),
        gravel: moving * grit / 4, rolling: moving * roll / 4, scrub: slip / 4,
    };
}

/** The rain on the car, from 0 to 1, and how fast the wipers move, as a share of their fastest. */
export interface CabinWeather
{
    rain: number;
    wipers: number;
}

const sampleRate = 24_000;

// A four-stroke V8 fires eight times in two turns. Unequal bank accents,
// slight timing scatter and a short injector rattle break up the pure tone.
function diesel(samples: Float32Array, random: Random)
{
    const period = sampleRate * 60 / (2400 * 4);
    const accents = [1, 0.38, 0.62, 0.29, 0.95, 0.47, 0.34, 0.56];
    for (let n = 0; n < samples.length / period; n++)
    {
        const wobble = 9 * Math.sin(n * Math.PI / 32) + 4 * Math.sin(n * Math.PI / 8);
        const start = n * period + Math.floor(14 + wobble + random() * 13);
        const gain = (accents[n % 8] ?? 1) * (0.7 + 0.3 * random());
        for (let i = 0; i < period * 4; i++)
        {
            const t = i / period;
            const pressure = 0.58 * Math.sin(2 * Math.PI * t + 0.6 * Math.sin(4 * t)) * Math.exp(-1.5 * t);
            const body = (Math.sin(Math.PI * t) + 0.75 * Math.sin(Math.PI * t / 2)) * Math.exp(-0.88 * t);
            const knock = (random() - 0.5) * 1.9 * Math.exp(-5 * t);
            const index = (start + i) % samples.length;
            samples[index] = (samples[index] ?? 0) + gain * (pressure + body + knock);
        }
    }
}

/** Render the original mono sources once, then reuse the buffers across entries. */
export function wagonSound(context: AudioContext, master: GainNode, trunks: readonly Trunk[], random: Random)
{
    const buffer = (seconds: number, fill: (samples: Float32Array) => void) =>
    {
        const data = context.createBuffer(1, sampleRate * seconds, sampleRate);
        fill(data.getChannelData(0));
        return data;
    };
    const motor = buffer(2, samples => { diesel(samples, random); });
    const noise = buffer(3, samples =>
    {
        for (let i = 0; i < samples.length; i++) {samples[i] = random() * 2 - 1;}
    });
    const stones = buffer(3, samples =>
    {
        let grain = 0;
        for (let i = 0; i < samples.length; i++)
        {
            grain = random() < 0.009 ? random() : grain * 0.98;
            samples[i] = grain * (random() * 2 - 1);
        }
    });
    const impact = (tree: boolean) => buffer(0.35, samples =>
    {
        for (let i = 0; i < samples.length; i++)
        {
            const t = i / sampleRate;
            const ring = Math.sin(2 * Math.PI * t * (tree ? 82 : 58)) * Math.exp(-20 * t);
            const crack = (random() - 0.5) * Math.exp(-70 * t) * (tree ? 1.3 : 0.35);
            samples[i] = Math.min(1, t * 850) * (ring + crack);
        }
    });
    const wood = impact(true);
    const spring = impact(false);

    function start(run: number)
    {
        const cues = wagonCues(trunks);
        const output = context.createGain();
        output.gain.value = 0;
        const filter = (frequency: number, type: BiquadFilterType = "lowpass") =>
        {
            const node = context.createBiquadFilter();
            node.type = type;
            node.frequency.value = frequency;
            return node;
        };
        const cabin = filter(12000);
        output.connect(cabin).connect(master);
        const voice = (source: AudioNode, tone?: BiquadFilterNode) =>
        {
            const level = context.createGain();
            level.gain.value = 0;
            (tone ? source.connect(tone) : source).connect(level).connect(output);
            return level.gain;
        };
        const loop = (data: AudioBuffer) =>
        {
            const source = context.createBufferSource();
            source.buffer = data;
            source.loop = true;
            return source;
        };
        const engine = loop(motor);
        const exhaust = filter(600);
        engine.connect(filter(28, "highpass")).connect(exhaust);
        const pull = voice(exhaust);
        const gears = context.createOscillator();
        gears.type = "triangle";
        const whine = voice(gears);
        const road = loop(noise);
        const roll = voice(road, filter(240));
        const intake = filter(360, "bandpass");
        const rush = voice(road, intake);
        const skid = filter(1200, "bandpass");
        const scrub = voice(road, skid);
        const gravel = loop(stones);
        const crunch = voice(gravel, filter(4200));
        // Rain on the roof and the glass, and the wipers, all heard from inside only and past the cabin's own filter.
        const shell = context.createGain();
        shell.gain.value = 0;
        shell.connect(master);
        const near = (source: AudioNode, ...tones: BiquadFilterNode[]) =>
        {
            const level = context.createGain();
            level.gain.value = 0;
            tones.reduce((from, tone) => from.connect(tone), source).connect(level).connect(shell);
            return level.gain;
        };
        const patter = loop(stones);
        patter.playbackRate.value = 0.8;
        const roof = near(patter, filter(420, "bandpass"));
        const panes = near(patter, filter(1500, "highpass"), filter(5200));
        const wash = near(road, filter(700, "bandpass"));
        const rubber = filter(900, "bandpass");
        const stroke = near(road, rubber);
        const sources = [engine, gears, road, gravel, patter];
        for (const source of sources) {source.start();}
        return {
            run,
            stop: () =>
            {
                const now = context.currentTime;
                output.gain.setTargetAtTime(0, now, 0.009);
                shell.gain.setTargetAtTime(0, now, 0.009);
                for (const source of sources) {source.stop(now + 0.09);}
            },
            update: (frame: DrivingFrame, { rain, wipers }: CabinWeather) =>
            {
                const now = context.currentTime;
                const sound = cues(frame);
                const inside = frame.camera === "cockpit";
                const ease = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, 0.032);
                ease(cabin.frequency, inside ? 950 : 12000);
                ease(output.gain, inside ? 0.74 : 1);
                ease(shell.gain, inside ? 1 : 0);
                ease(roof, 0.5 * rain ** 0.7);
                ease(panes, 0.16 * rain ** 0.8);
                ease(wash, 0.05 * rain ** 1.4);
                ease(rubber.frequency, 500 + 700 * wipers);
                ease(stroke, 0.055 * wipers ** 1.5);
                ease(engine.playbackRate, sound.rate);
                ease(exhaust.frequency, sound.cutoff);
                ease(pull, sound.engine);
                ease(gears.frequency, sound.mesh);
                ease(whine, sound.whine);
                ease(roll, 0.15 * sound.rolling);
                ease(intake.frequency, 180 + 200 * sound.rate);
                ease(rush, 1.3 * sound.engine);
                ease(gravel.playbackRate, 0.52 + sound.rolling);
                ease(crunch, 0.23 * sound.gravel);
                ease(skid.frequency, 750 + 950 * sound.scrub);
                ease(scrub, 0.13 * sound.scrub);
                if (sound.hit || sound.bump)
                {
                    const shot = context.createBufferSource();
                    shot.buffer = sound.hit ? wood : spring;
                    voice(shot).value = sound.hit ? 0.15 + 0.32 * sound.hit : 0.05 + 0.16 * sound.bump;
                    shot.start();
                }
            },
        };
    }
    let active: ReturnType<typeof start> | undefined;
    return (frame: DrivingFrame | undefined, weather: CabinWeather) =>
    {
        if (active && active.run !== frame?.run)
        {
            active.stop();
            active = undefined;
        }
        if (!frame) {return;}
        active ??= start(frame.run);
        active.update(frame, weather);
    };
}
