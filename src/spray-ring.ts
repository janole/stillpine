// The rings that hold what is thrown up, by the tyres (wheel-spray.ts) or on the race's snow
// (snow-spray.ts). A piece is written once, when it is thrown; where it is follows from its age. So
// a pause holds everything in the air, and a ring never grows. Pure, for the Node tests.

export const gravity = 9.81;

/** One ring of pieces, as the vertex attributes hold them. */
export interface Ring
{
    /** Where and when (seconds of this run) a piece is thrown. */
    origin: Float32Array;
    /** Its velocity, and the seconds it lasts. */
    launch: Float32Array;
    /** Flecks: size in metres (negative for grit), tone, opacity, light. Clouds: first and last size, opacity, seed. */
    look: Float32Array;
    /** Clouds only: kind, light, the air's speed, the height of the ground. */
    air?: Float32Array;
    capacity: number;
    /** Counts the clearings. */
    era: number;
    /** Pieces written since the last clearing; the next goes to this place modulo the capacity. */
    written: number;
    /** When the last of them is gone. */
    ends: number;
}

/** An empty ring, with room for what only clouds need or not. */
export function createRing(capacity: number, air: boolean): Ring
{
    const four = (): Float32Array => new Float32Array(capacity * 4);
    return { origin: four(), launch: four(), look: four(), ...air ? { air: four() } : {}, capacity, era: 0, written: 0, ends: 0 };
}

/** Four numbers of one attribute. */
export type Four = readonly [number, number, number, number];

/** Puts one piece in the ring, over the oldest if it is full. */
export function write(to: Ring, origin: Four, launch: Four, look: Four, air?: Four): void
{
    const at = to.written++ % to.capacity * 4;
    to.origin.set(origin, at);
    to.launch.set(launch, at);
    to.look.set(look, at);
    if (air) {to.air?.set(air, at);}
    to.ends = Math.max(to.ends, origin[3] + launch[3]);
}

/** How many pieces are in the air at a time in seconds of the run. */
export function alive({ origin, launch, written, capacity }: Ring, seconds: number): number
{
    let count = 0;
    for (let i = 0; i < Math.min(written, capacity) * 4; i += 4)
    {
        const age = seconds - (origin[i + 3] ?? 0);
        if (age >= 0 && age < (launch[i + 3] ?? 0)) {count++;}
    }
    return count;
}

/** Drops every piece. */
export function empty(ring: Ring): void
{
    ring.era++;
    ring.written = 0;
    ring.ends = 0;
}

/** Seconds until a piece thrown up at `rise` from `lift` metres comes down, a little late for its drag. */
export function lands(rise: number, lift: number): number
{
    return (rise + Math.sqrt(rise * rise + 2 * gravity * lift)) / gravity;
}
