import { createRandom, smoothstep } from "./noise.ts";
import type { Pose } from "./walker.ts";
import type { WaterSampler } from "./water-sampler.ts";

type Point = { x: number; z: number };
type Fish = Point & {
    vx: number; vz: number; ax: number; az: number;
    length: number; phase: number; depth: number; y: number;
};
type School = { home: Point; fish: Fish[]; alert: boolean };
const rate = 60;
const interval = 11;

function risingFish(time: number, count: number)
{
    const cycle = Math.floor(time / interval);
    return { index: cycle * 7 % count, start: cycle * interval + 1 };
}

// The two outer schools feed beside the lily rafts. Follow the local bank
// around the inlet so even a different seed leaves room beneath the fish.
function populate(seed: number, shore: Pose, water: WaterSampler)
{
    const random = createRandom(seed + 859);
    const sin = Math.sin(shore.yaw);
    const cos = Math.cos(shore.yaw);
    const schools: School[] = [];
    for (const [side, distance, count] of [[0, 1.55, 10], [-2.4, 2.5, 7], [2.8, 2.8, 9]] as const)
    {
        const home = { x: shore.x + side * cos, z: shore.z - side * sin };
        for (let i = 0; i < 4; i++)
        {
            const step = water.bankDistance(home.x, home.z) + distance;
            home.x -= step * sin;
            home.z -= step * cos;
        }
        const fish: Fish[] = [];
        for (let i = 0; i < count * 4 && fish.length < count; i++)
        {
            const x = home.x + random() - 0.5;
            const z = home.z + random() - 0.5;
            const depth = water.sample(x, z).depth;
            if (depth < 0.28) {continue;}
            fish.push({
                x, z, depth, y: water.meanLevel - 0.15,
                vx: 0.13 * cos, vz: -0.13 * sin, ax: 0, az: 0,
                length: 0.135 + random() * 0.085, phase: random() * 2 * Math.PI,
            });
        }
        schools.push({ home, fish, alert: false });
    }
    return schools;
}

function steer(school: School, time: number)
{
    const { home, fish } = school;
    const targetX = home.x + 0.58 * Math.sin(time * 0.51 + home.z);
    const targetZ = home.z + 0.45 * Math.cos(time * 0.67 + home.x);
    for (const f of fish)
    {
        f.ax = (targetX - f.x) * 0.45 - f.vx * 1.45 + 0.13 * Math.sin(time + f.phase);
        f.az = (targetZ - f.z) * 0.45 - f.vz * 1.45 + 0.13 * Math.cos(time * 0.8 + f.phase);
        for (const other of fish)
        {
            if (other === f) {continue;}
            const dx = other.x - f.x;
            const dz = other.z - f.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.9) {continue;}
            const pull = 0.05 - 4 * Math.max(0, 0.39 - d) / Math.max(d, 0.01);
            f.ax += pull * dx + 0.16 * (other.vx - f.vx);
            f.az += pull * dz + 0.16 * (other.vz - f.vz);
        }
    }
}

function swim(school: School, time: number, water: WaterSampler)
{
    steer(school, time);
    for (const f of school.fish)
    {
        f.vx += f.ax / rate;
        f.vz += f.az / rate;
        const x = f.x + f.vx / rate;
        const z = f.z + f.vz / rate;
        const { depth } = water.sample(x, z);
        if (depth < 0.28 || depth > 1.85)
        {
            f.vx = (school.home.x - f.x) * 0.35;
            f.vz = (school.home.z - f.z) * 0.35;
            continue;
        }
        f.x = x;
        f.z = z;
        f.depth = depth;
    }
}

function startle(school: School, eye: Point, bank: number)
{
    const range = Math.hypot(eye.x - school.home.x, eye.z - school.home.z);
    if (bank > 0.9 || range > 4.5) {school.alert = false;}
    if (school.alert || bank > 0.6 || range > 3.9) {return;}
    school.alert = true;
    for (const f of school.fish)
    {
        const angle = Math.atan2(f.z - eye.z, f.x - eye.x) + 0.86 * Math.sin(f.phase);
        const speed = 2.1 + 0.55 * Math.cos(f.phase);
        f.vx = speed * Math.cos(angle);
        f.vz = speed * Math.sin(angle);
    }
}

/** Fixed steps make a paused frame and a replay independent of display refresh. `start` is the scene clock when the shoals appear. */
export function createShoals(seed: number, shore: Pose, water: WaterSampler, start = 0)
{
    const initial = populate(seed, shore, water);
    let schools = structuredClone(initial);
    let tick = Math.floor(start * rate);
    let retract: (() => void) | undefined;

    function update(time: number, eye: Point)
    {
        const next = Math.floor(time * rate);
        if (next < tick || next - tick > 60 * rate)
        {
            retract?.();
            schools = structuredClone(initial);
            // Bound catch-up even for an arbitrary time supplied in a link.
            tick = Math.max(0, next - 60 * rate);
        }
        if (next > tick)
        {
            const bank = water.bankDistance(eye.x, eye.z);
            for (const school of schools) {startle(school, eye, bank);}
        }
        const fish = schools.flatMap(school => school.fish);
        for (let remaining = next - tick; remaining > 0; remaining--)
        {
            tick++;
            for (const school of schools) {swim(school, tick / rate, water);}
            if (tick % (interval * rate) === rate)
            {
                const f = fish[risingFish(tick / rate, fish.length).index];
                retract?.();
                if (f) {retract = water.disturbances?.add({ x: f.x, z: f.z, start: tick / rate, radius: 0.135, strength: 0.21 });}
            }
        }
        const { index, start } = risingFish(time, fish.length);
        const rise = 1 - smoothstep(0, 0.5, Math.abs(time - start));
        for (const [i, f] of fish.entries())
        {
            const depth = Math.min(f.depth - 0.12, 0.19 + 0.055 * Math.sin(time * 0.81 + f.phase));
            const lift = i === index ? rise : 0;
            const surface = water.surface(f.x, f.z, time).height;
            f.y = surface - depth + (depth - 0.009) * lift;
        }
        return fish;
    }

    return { update, count: initial.reduce((sum, school) => sum + school.fish.length, 0) };
}
