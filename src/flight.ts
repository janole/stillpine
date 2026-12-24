// The flight of a small piece thrown at the ground, worked out at the throw as closed curves: down
// through the air and, if it bounces, one short hop on. Its place then depends only on its age, so
// nothing is stepped and a replay lays every piece where it lay. Metres and seconds. Pure.

const gravity = 9.81;
const longest = 3;

type Point = readonly [number, number, number];

/** One curve of a flight. */
export interface Leg
{
    from: Point;
    velocity: Point;
    /** The share of its speed the air takes per second. */
    drag: number;
    seconds: number;
}

/** Where a piece is after `t` seconds on a curve. */
export function legAt({ from, velocity, drag }: Omit<Leg, "seconds">, t: number): [number, number, number]
{
    const [x, y, z] = from;
    const [vx, vy, vz] = velocity;
    if (!drag) {return [x + vx * t, y + vy * t - gravity / 2 * t ** 2, z + vz * t];}
    const gone = (1 - Math.exp(-drag * t)) / drag;
    const sinking = gravity / drag;
    return [x + vx * gone, y + (vy + sinking) * gone - sinking * t, z + vz * gone];
}

/** Follows a curve to where it comes down on `surface`. */
function land(leg: Omit<Leg, "seconds">, surface: (x: number, z: number) => number): Leg
{
    const at = (t: number) => legAt(leg, t);
    const below = (t: number) =>
    {
        const [x, y, z] = at(t);
        return y <= surface(x, z);
    };
    // A piece that starts in the ground, as on a steep bank, first has to come up out of it.
    const top = Math.max(0, leg.velocity[1] / gravity);
    let high = top;
    while (high < longest && !below(high)) {high += 1 / 60;}
    let low = Math.max(top, high - 1 / 60);
    for (let i = 0; i < 8; i++)
    {
        const middle = (low + high) / 2;
        if (below(middle)) {high = middle;}
        else {low = middle;}
    }
    return { ...leg, seconds: high };
}

/** A piece's flight until it lies still. `bounce` is the share of its speed a hop keeps. */
export function flight(from: Point, velocity: Point, { drag = 0, bounce = 0 }: { drag?: number; bounce?: number }, surface: (x: number, z: number) => number): Leg[]
{
    const fall = land({ from, velocity, drag }, surface);
    if (!bounce) {return [fall];}
    const [x, , z] = legAt(fall, fall.seconds);
    const slowed = Math.exp(-drag * fall.seconds);
    const down = drag ? (velocity[1] + gravity / drag) * slowed - gravity / drag : velocity[1] - gravity * fall.seconds;
    const hop = land({ from: [x, surface(x, z), z], velocity: [velocity[0] * slowed * bounce, Math.abs(down) * bounce * 0.6, velocity[2] * slowed * bounce], drag }, surface);
    return [fall, hop];
}
