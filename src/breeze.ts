// The breeze travels across the floor and lake in the same direction. Short surface
// waves run at their own speed while gusts follow the longer wave in the grass.

/** Spatial phase in radians per metre along x and z, and phase rate in radians per second. */
export const breeze = { x: 1.7, z: 0.82, rate: 2.2 };

const pace = Math.hypot(breeze.x, breeze.z);
const downwind = { x: breeze.x / pace, z: breeze.z / pace };
/** Mean speed of the air between the trunks in m/s, and slow gusts on top as speed, rate and phase. */
const mean = 1.7;
const gusts = [{ speed: 0.65, rate: breeze.rate * 0.17, phase: 0 }, { speed: 0.4, rate: breeze.rate * 0.43, phase: 1.3 }] as const;

/**
 * The air that carries whatever falls, at a scene time: its velocity in m/s, and how many metres it
 * has moved since time 0. Both are closed forms, so a link reproduces them without playing up to it.
 */
export function airflow(time: number): { velocity: { x: number; z: number }; drift: { x: number; z: number } }
{
    let speed = mean;
    let distance = mean * time;
    for (const gust of gusts)
    {
        speed += gust.speed * Math.sin(gust.rate * time + gust.phase);
        distance += gust.speed / gust.rate * (Math.cos(gust.phase) - Math.cos(gust.rate * time + gust.phase));
    }
    return {
        velocity: { x: downwind.x * speed, z: downwind.z * speed },
        drift: { x: downwind.x * distance, z: downwind.z * distance },
    };
}
