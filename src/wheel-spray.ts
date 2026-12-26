import { airflow } from "./breeze.ts";
import type { Random } from "./noise.ts";
import { createRandom, smoothstep } from "./noise.ts";
import type { RoadSpot } from "./standing-spots.ts";
import { shaderNoise, standingAt, wetnessAt } from "./standing-spots.ts";
import type { Terrain } from "./terrain.ts";
import { wheelSurface } from "./terrain.ts";
import type { TreadContact, VehicleState } from "./vehicle.ts";

// What the tyres throw up. Every physics step reads each wheel's contact and the ground under it and
// throws flecks, which are drops and grit on ballistic curves, and clouds: mist, dust and the torn
// sheets of a splash. A piece is written once, when it leaves the tyre; spray.ts works out from its
// age where it is. So the same drive gives the same spray at any frame rate, a pause holds it, and
// two rings of fixed size bound it. How rates follow from load on the contact, tread speed, slip and
// water comes from treadWake.js in 1300Rally (https://github.com/raduparvete/1300Rally, MIT); the
// code is our own. Pure, for the Node tests.

/** The most pieces that can exist at once. */
export const mostFlecks = 8192;
export const mostClouds = 512;

/** What the ground under a wheel has to give, each from 0 to 1 but `ford`. */
export interface Footing
{
    dust: number;
    /** Loose stones and soil. */
    grit: number;
    /** Water held between the stones, and standing in a pool. */
    film: number;
    pool: number;
    /** Metres of lake over the ground, and the height of its surface. */
    ford: number;
    waterline: number;
    /** The share of the sky's light that reaches it. */
    light: number;
}

/** How each surface answers a tyre: how loose it lies, how well it dusts and how much water it holds. */
const surfaces = {
    gravel: { loose: 0.8, dust: 1, holds: 1 },
    moss: { loose: 0.16, dust: 0, holds: 0.45 },
    mud: { loose: 1, dust: 0, holds: 0.6 },
    water: { loose: 0.2, dust: 0, holds: 1 },
} as const;

/** The weather's part in the ground. */
export interface Moisture
{
    /** How wet the open ground is, from 0 to 1. */
    level: number;
    /** Whether water stands on the road, and how full its resident hollows are. */
    pools: boolean;
    hollow: (x: number, z: number) => number;
    shelter: (x: number, z: number) => number;
}

/** Reads the ground under a wheel: the one place that decides what a surface throws. */
export function footing(terrain: Terrain, x: number, z: number, { level, pools, hollow, shelter }: Moisture): Footing
{
    const { material, damp } = wheelSurface(terrain, x, z);
    const { loose, dust, holds } = surfaces[material === "water" || material === "mud" || material === "moss" ? material : "gravel"];
    const spot = { x, z, shelter: shelter(x, z) };
    // A road that is always wet is damp right through; elsewhere only the pockets of the tracks are.
    const moisture = Math.max(damp * (material === "wet" ? 0.85 : 0.35), wetnessAt(spot, level));
    const { height, road, shore } = terrain.surface(x, z);
    const waterline = terrain.lakeAt(x, z).level;
    const ford = material === "water" ? Math.max(0, waterline - height) : 0;
    let pool = 0;
    if (pools && road.edge < 0 && !ford)
    {
        const at: RoadSpot = { ...spot, lane: road.lane, along: road.along, edge: road.edge, shore, hollow: hollow(x, z) };
        pool = Math.max(smoothstep(0.75, 1, at.hollow), level > 0 ? standingAt(at, level) : 0);
    }
    return {
        dust: dust * (1 - smoothstep(0.1, 0.42, moisture)),
        grit: loose,
        film: holds * smoothstep(0.28, 0.85, moisture),
        pool, ford, waterline,
        light: 1 - 0.45 * spot.shelter,
    };
}

/** Pieces per second that a wheel throws. */
export interface Flow
{
    drops: number;
    grit: number;
    mist: number;
    dust: number;
    sheets: number;
    /** The share of the drops squeezed out sideways instead of carried up by the tread. */
    fan: number;
}

const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value));

/** How much a contact throws. Nothing leaves a tyre that neither rolls nor slides. */
export function flow({ road, speed, drift }: Pick<TreadContact, "road" | "speed" | "drift">, { dust, grit, film, pool, ford }: Footing): Flow
{
    const pace = 0.45 * Math.abs(road) + 0.55 * Math.abs(speed);
    const skid = Math.min(12, Math.hypot(speed - road, drift));
    const go = clamp((pace - 1.4) / 9) * Math.min(pace, 30);
    // A hand's depth of water is all a tyre can move.
    const deep = clamp(ford / 0.12);
    const water = Math.max(pool, deep);
    return {
        drops: go * (52 * film + 120 * pool + 190 * deep),
        // A sliding tyre digs even at walking pace.
        grit: grit * (go * (2.5 + 9 * film) + 13 * Math.max(0, skid - 0.5)) * (1 - 0.8 * water),
        mist: go * (1.5 * film + 0.8 * pool + 1.2 * deep),
        dust: dust * (go * 0.95 + 1.6 * Math.max(0, skid - 0.8)),
        sheets: go * (3.5 * pool + 7.5 * deep),
        fan: 0.08 + 0.72 * water,
    };
}

/** What a fleck is: it falls through the air as water or as a stone. */
export const drag = { drop: 1.9, grit: 0.55, mist: 1.5, dust: 1.1, sheet: 1.6 } as const;
export const gravity = 9.81;
export const cloudKinds = { mist: 0, dust: 1, sheet: 2 } as const;

/** One ring of pieces, as the vertex attributes hold them. */
export interface Ring
{
    /** Where and when (seconds of this run) a piece leaves the tyre. */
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

function ring(capacity: number, air: boolean): Ring
{
    const four = (): Float32Array => new Float32Array(capacity * 4);
    return { origin: four(), launch: four(), look: four(), ...air ? { air: four() } : {}, capacity, era: 0, written: 0, ends: 0 };
}

type Four = readonly [number, number, number, number];

function write(to: Ring, origin: Four, launch: Four, look: Four, air?: Four): void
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

/** Seconds until a piece thrown up at `rise` from `lift` metres comes down, a little late for its drag. */
function lands(rise: number, lift: number): number
{
    return (rise + Math.sqrt(rise * rise + 2 * gravity * lift)) / gravity;
}

/** Throws spray for a vehicle with these tyres. */
export function createWheelSpray(seed: number, terrain: Terrain, { radius, tyreWidth }: { radius: number; tyreWidth: number })
{
    const flecks = ring(mostFlecks, false);
    const clouds = ring(mostClouds, true);
    let random: Random = createRandom(seed);
    let run: number | undefined;
    /** The physics clock when this run began. */
    let began = 0;
    let wheels: { tread?: TreadContact; owed: Record<"drops" | "grit" | "mist" | "dust" | "sheets", number> }[] = [];

    const clear = (at: number): void =>
    {
        for (const each of [flecks, clouds])
        {
            each.era++;
            each.written = 0;
            each.ends = 0;
        }
        random = createRandom(seed + 5011);
        began = at;
        wheels = [];
    };
    const spread = (): number => random() + random() - 1;

    /** Throws one kind's share of a step, spread evenly over it and along the way the contact moved. */
    const share = (owed: number, from: TreadContact, to: TreadContact, now: number, dt: number, count: number, put: (at: TreadContact, born: number) => void): number =>
    {
        const total = owed + count;
        for (let i = 1; i <= Math.floor(total); i++)
        {
            const part = clamp((i - owed) / count);
            const mix = (key: "x" | "y" | "z"): number => from[key] + (to[key] - from[key]) * part;
            put({ ...to, x: mix("x"), y: mix("y"), z: mix("z") }, now - dt * (1 - part));
        }
        return total - Math.floor(total);
    };

    const throwFrom = (index: number, tread: TreadContact, ground: Footing, now: number, dt: number): void =>
    {
        const wheel = wheels[index] ??= { owed: { drops: random(), grit: random(), mist: random(), dust: random(), sheets: random() } };
        const from = wheel.tread ?? tread;
        wheel.tread = tread;
        const rates = flow(tread, ground);
        const { owed } = wheel;
        const { ax, az, road, speed, drift } = tread;
        const pace = 0.45 * Math.abs(road) + 0.55 * Math.abs(speed);
        const sense = Math.sign(speed || road);
        const deep = clamp(ground.ford / 0.12);
        // Water leaves a tyre in gulps, not as a steady jet.
        const surge = clamp(1 + 1.3 * shaderNoise(now * 6, index * 7.3 + 0.5), 0.3, 1.6);
        const wind = Math.hypot(airflow(now).velocity.x, airflow(now).velocity.z);
        /** A point beside the contact and a velocity there, from metres and m/s ahead, up and to the right. */
        const place = (at: TreadContact, ahead: number, up: number, right: number, born: number): Four =>
            [at.x + ax * ahead - az * right, Math.max(at.y, ground.ford ? ground.waterline : -Infinity) + up, at.z + az * ahead + ax * right, born];
        const velocity = (ahead: number, up: number, right: number, life: number): Four => [ax * ahead - az * right, up, az * ahead + ax * right, life];

        /** The tread carries water and stones up its back and lets go of them along the tangent. */
        const flung = (at: TreadContact, born: number, stone: boolean): void =>
        {
            const angle = 0.1 + (stone ? 0.75 : 0.95) * random() ** 1.8;
            const pull = Math.abs(speed) * (0.6 + 0.5 * random()) * (stone ? 0.75 : 1);
            const up = Math.min(6.5, pull * Math.sin(angle));
            const right = tyreWidth * (random() - 0.5);
            const lift = radius * (1 - Math.cos(angle)) + 0.01;
            const life = Math.min(1.5, lands(up, lift));
            const size = stone ? -(0.004 + 0.011 * random() ** 2) : 0.002 + 0.006 * random() ** 2;
            write(flecks, place(at, -sense * radius * Math.sin(angle), lift, right, born),
                velocity(road - sense * pull * Math.cos(angle), up, drift * 0.4 + spread() * (0.35 + 0.075 * pace) + right * 2, life),
                [size, random(), stone ? 0.75 + 0.25 * random() : 0.3 + 0.4 * random(), ground.light]);
        };
        /** Standing water is squeezed out from under the tyre to both sides, low and fast. */
        const squeezed = (at: TreadContact, born: number, sheet: boolean): void =>
        {
            const side = random() < 0.5 ? -1 : 1;
            const force = 0.35 + 0.65 * random();
            const reach = Math.min(8.5, pace * (0.24 + 0.2 * deep + 0.22 * random()) * force * (0.7 + 0.3 * surge) + 0.4);
            const up = Math.min(5.5, reach * (0.4 + 0.5 * random() * force) + 0.6);
            const ahead = road * (0.12 + 0.3 * random());
            const origin = place(at, sense * radius * 0.35 * spread(), 0.015, side * tyreWidth * 0.5, born);
            if (sheet)
            {
                const life = Math.min(0.75, lands(up, 0) * 0.85);
                write(clouds, origin, velocity(ahead, up, side * reach, life),
                    [0.07 + 0.05 * random(), 0.3 + 0.35 * random() + 0.2 * deep, (0.05 + 0.13 * random()) * surge, random()],
                    [cloudKinds.sheet, ground.light, wind, origin[1]]);
                return;
            }
            write(flecks, origin, velocity(ahead, up, side * reach + drift * 0.3, Math.min(1.5, lands(up, 0))),
                [0.0025 + 0.011 * random() ** 3, random(), 0.4 + 0.45 * random(), ground.light]);
        };
        /** What stays in the air, dragged along behind the wheel before the breeze takes it. */
        const cloud = (at: TreadContact, born: number, dusty: boolean): void =>
        {
            const pull = road * (0.25 + 0.3 * random());
            const origin = place(at, -sense * radius * (0.5 + random()), 0.08 + 0.22 * random(), spread() * tyreWidth, born);
            const life = dusty ? 2.2 + 2.6 * random() : 0.9 + 1.3 * random();
            write(clouds, origin, velocity(pull, 0.5 + (0.5 + 0.09 * pace) * random(), spread() * (0.5 + 0.05 * pace), life),
                [0.16 + 0.12 * random(), dusty ? 1.3 + 1.3 * random() : 0.8 + 0.7 * random(), (dusty ? 0.42 : 0.15) * (0.6 + 0.4 * random()) * clamp(pace / 11, 0.35), random()],
                [dusty ? cloudKinds.dust : cloudKinds.mist, dusty ? 0.5 + 0.5 * ground.light : ground.light, wind, at.y]);
        };

        const throwing = (key: keyof typeof owed, put: (at: TreadContact, born: number) => void): void =>
        {
            const count = rates[key] * dt * (key === "drops" ? surge : 1);
            if (count > 0) {owed[key] = share(owed[key], from, tread, now, dt, count, put);}
        };
        throwing("drops", (at, born) =>
        {
            if (random() < rates.fan) {squeezed(at, born, false);}
            else {flung(at, born, false);}
        });
        throwing("grit", (at, born) => { flung(at, born, true); });
        throwing("sheets", (at, born) => { squeezed(at, born, true); });
        throwing("mist", (at, born) => { cloud(at, born, false); });
        throwing("dust", (at, born) => { cloud(at, born, true); });
    };

    return {
        flecks, clouds,
        /** Seconds of this run at a time on the physics clock. */
        since: (seconds: number): number => seconds - began,
        /** Drops everything in the air when a reset or a seek has begun another run. */
        follow: (next: number, seconds: number): void =>
        {
            if (next === run) {return;}
            run = next;
            clear(seconds);
        },
        clear,
        /** Throws what the wheels throw in the `dt` seconds up to `seconds` on the physics clock. */
        step: (state: Pick<VehicleState, "wheels">, seconds: number, dt: number, moisture: Moisture): void =>
        {
            state.wheels.forEach(({ tread }, index) =>
            {
                const wheel = wheels[index];
                if (!tread)
                {
                    if (wheel) {wheel.tread = undefined;}
                    return;
                }
                // Reading the ground costs more than the rest, and a parked tyre throws nothing.
                if (Math.max(Math.abs(tread.road), Math.abs(tread.speed), Math.abs(tread.drift)) < 0.4)
                {
                    if (wheel) {wheel.tread = tread;}
                    return;
                }
                throwFrom(index, tread, footing(terrain, tread.x, tread.z, moisture), seconds - began, dt);
            });
        },
    };
}
