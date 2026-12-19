import type { Pose } from "./walker.ts";
import type { WaterSample } from "./water-sampler.ts";

// Keep recent impulses even after expiry so a backward seek can replay them.
// The same bound limits the number of wave packets the fragment shader visits.
export const disturbanceCapacity = 16;
const lifetime = 4;
const spread = 0.85;

/** World metres, scene seconds and peak slope. Motion is relative to the water. */
export interface Disturbance
{
    x: number;
    z: number;
    start: number;
    radius: number;
    strength: number;
    motion?: { direction: readonly [number, number]; speed: number };
}

type Column = (x: number, z: number) => Pick<WaterSample, "wet" | "flow">;

/** Retain the newest submissions, sampling the local current at emission. */
export function createDisturbances(sample: Column)
{
    const events: (Disturbance & { flow: [number, number] })[] = [];

    function add(event: Disturbance)
    {
        const { wet, flow } = sample(event.x, event.z);
        if (!wet || event.radius <= 0) {return;}
        if (events.length === disturbanceCapacity) {events.shift();}
        const entry = { ...event, flow };
        events.push(entry);
        // A replaying source can retract its own impulse without clearing other sources.
        return () =>
        {
            const index = events.indexOf(entry);
            if (index >= 0) {events.splice(index, 1);}
        };
    }

    function at(time: number)
    {
        const packets = [];
        for (const event of events)
        {
            const age = time - event.start;
            if (age <= 0 || age >= lifetime) {continue;}
            const { motion, flow, radius } = event;
            const [dx, dz] = motion?.direction ?? [0, 0];
            const length = Math.hypot(dx, dz);
            const speed = length ? Math.max(0, motion?.speed ?? 0) : 0;
            const ux = length ? dx / length : 0;
            const uz = length ? dz / length : 0;
            const fade = Math.min(1, age / 0.12) * (1 - age / lifetime) ** 2;
            packets.push({
                x: event.x + (flow[0] + ux * speed) * age,
                z: event.z + (flow[1] + uz * speed) * age,
                strength: event.strength * fade,
                radius,
                front: spread * age,
                ux, uz, trail: speed * age,
            });
        }
        return packets;
    }

    return { add, at };
}

/** A pair of overlapping drops and an optional crossing probe in the shore view. */
export function prescribeDisturbances(events: ReturnType<typeof createDisturbances>, shore: Pose, wakes: boolean)
{
    const right = [Math.cos(shore.yaw), -Math.sin(shore.yaw)] as const;
    const point = (forward: number, across: number) => ({
        x: shore.x + forward * right[1] + across * right[0],
        z: shore.z - forward * right[0] + across * right[1],
    });
    events.add({ ...point(6, -0.75), start: 0, radius: 0.28, strength: 0.32 });
    events.add({ ...point(6.4, 0.55), start: 0.55, radius: 0.17, strength: 0.24 });
    if (wakes)
    {
        events.add({ ...point(4.5, -3), start: 0, radius: 0.22, strength: 0.42, motion: { direction: right, speed: 2 } });
    }
}
