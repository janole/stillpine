import { airflow } from "./breeze.ts";
import type { Random } from "./noise.ts";
import { createRandom } from "./noise.ts";
import type { TeamState } from "./sled-team.ts";
import { softness, teamStep, teamTable } from "./sled-team.ts";
import type { Four } from "./spray-ring.ts";
import { createRing, empty, lands, write } from "./spray-ring.ts";

// The snow that the sled team throws up: grains on ballistic curves and puffs of fine powder. Every
// paw that comes down gives a small puff and every one that pushes off flicks grains backwards;
// the outer runner ploughs in a turn, and the mat and the brake tear up more. The paws are those of
// the drawn dogs. The sled's share is thrown at the team's fixed steps, so it does not depend on
// the frame rate. Pure, for the Node tests.

/** The most pieces that can exist at once. */
export const mostGrains = 4096;
export const mostPuffs = 512;
/** Air drag of both, per second, and the share of its weight that a puff feels. */
export const snowDrag = { grain: 2.2, puff: 3.4 } as const;
export const puffWeight = 0.05;

/** A paw on the snow at the moment it comes down or pushes off. */
export interface Pawfall
{
    lands: boolean;
    x: number;
    y: number;
    z: number;
    /** Seconds before the frame that it is told in. */
    ago: number;
    /** Where its dog runs to, and how fast. */
    yaw: number;
    speed: number;
}

/** The breeze down here, as a share of the air between the trunks. */
const lowWind = 0.45;
/** Where the runners, the mat and the brake touch, in metres ahead of the sled's middle and to the right. */
const runner = { ahead: -0.75, aside: 0.25 } as const;
const matAt = { ahead: -0.75, half: 0.18 } as const;
const brakeAt = { ahead: -0.5, half: 0.2 } as const;
/** The speed at which a gallop throws all it can. */
const fullPace = 8.5;

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/** Pieces per second that the sled throws: grains and puffs at the outer runner, the mat and the brake, and puffs at both runners. */
export interface SnowFlow { runner: number; wisps: number; mat: number; brake: number; outer: -1 | 1 }

/** How hard each part of the sled works in the snow, from 0 to 1. Nothing flies from a sled that stands. */
export function snowFlow({ sled, mat, brake }: Pick<TeamState, "sled" | "mat" | "brake">): SnowFlow
{
    const speed = Math.hypot(sled.vx, sled.vz);
    const across = sled.vx * Math.cos(sled.yaw) - sled.vz * Math.sin(sled.yaw);
    const loose = 1 + 0.5 * softness(sled.aside);
    const push = sled.turning * speed;
    return {
        runner: clamp((Math.abs(push) - 0.4) / 3.4 + 0.5 * Math.max(0, Math.abs(across) - 0.1)) * clamp(speed / 2.4) * loose,
        wisps: clamp((speed - 3) / 6) * loose,
        mat: mat * clamp((speed - 0.3) / 6) * loose,
        brake: brake * clamp((speed - 0.15) / 3.5) * loose,
        // Turning left presses the right runner down.
        outer: push < 0 ? -1 : 1,
    };
}

/** Pieces a second at full strength. */
const rates = { runner: [700, 80], wisps: [0, 14], mat: [600, 60], brake: [2200, 170] } as const;
type Source = keyof typeof rates;

/** Throws the snow of one team, in seconds since its start. */
export function createSnowSpray(seed: number, lift: number)
{
    const grains = createRing(mostGrains, false);
    const puffs = createRing(mostPuffs, true);
    let random: Random = createRandom(seed);
    let run: number | undefined;
    let share = 1;
    let last: TeamState["sled"] | undefined;
    const owed = new Map<string, number>();
    const spread = (): number => random() + random() - 1;

    /** Drops everything in the air when another run has begun. */
    const follow = (attempt: number): void =>
    {
        if (attempt === run) {return;}
        run = attempt;
        for (const each of [grains, puffs]) {empty(each);}
        random = createRandom(seed + 7919);
        last = undefined;
        owed.clear();
    };

    /** A place and a heading; what is thrown there is given in m/s ahead, up and to the right. */
    interface Spot { x: number; y: number; z: number; yaw: number; born: number }
    const heading = ({ yaw }: Spot, ahead: number, up: number, right: number, last: number): Four =>
        [-Math.sin(yaw) * ahead + Math.cos(yaw) * right, up, -Math.cos(yaw) * ahead - Math.sin(yaw) * right, last];
    const from = (at: Spot, ahead: number, up: number, right: number): Four =>
    {
        const [x, , z] = heading(at, ahead, 0, right, 0);
        return [at.x + x, at.y + up, at.z + z, at.born];
    };
    const grain = (at: Spot, right: number, ahead: number, up: number, out: number, size: number): void =>
    {
        write(grains, from(at, 0, 0.008, right), heading(at, ahead, up, out, Math.min(1.2, lands(up, 0.008))), [size, random(), 0.75 + 0.25 * random(), 0]);
    };
    const puff = (at: Spot, right: number, [ahead, up, out]: readonly [number, number, number], [small, big]: readonly [number, number], thick: number, life: number): void =>
    {
        const { velocity: { x, z } } = airflow(at.born);
        write(puffs, from(at, 0, 0.3 * small, right), heading(at, ahead, up, out, life), [small, big, thick, random()], [0, 0, Math.hypot(x, z) * lowWind, at.y]);
    };

    const throwers: Record<Source, { grain: (at: Spot, side: number, speed: number, hard: number) => void; puff: (at: Spot, side: number, speed: number, hard: number) => void }> = {
        runner: {
            grain: (at, side, speed, hard) =>
            {
                const out = 0.4 + (0.6 + 1.7 * hard) * random();
                grain(at, side * runner.aside, speed * (0.25 + 0.4 * random()), 0.3 + (0.7 + hard) * random(), side * out, 0.002 + 0.006 * random() ** 2);
            },
            puff: (at, side, speed, hard) =>
            {
                puff(at, side * runner.aside, [speed * (0.3 + 0.3 * random()), 0.4 + (0.5 + 0.8 * hard) * random(), side * (0.6 + 2 * hard * random())],
                    [0.07, 0.28 + 0.3 * random()], 0.8 * (0.5 + 0.5 * hard), 0.6 + 0.7 * random());
            },
        },
        wisps: {
            grain: () => undefined,
            puff: (at, _side, speed, hard) =>
            {
                puff(at, (random() < 0.5 ? -1 : 1) * runner.aside, [speed * 0.45, 0.12 + 0.2 * random(), 0.2 * spread()], [0.04, 0.15 + 0.13 * random()], 0.4 * hard, 0.5 + 0.5 * random());
            },
        },
        mat: {
            grain: (at, _side, speed) =>
            {
                const right = matAt.half * spread();
                grain(at, right, speed * (0.3 + 0.4 * random()), 0.25 + 1.1 * random(), 0.7 * spread() + right * 2, 0.002 + 0.006 * random() ** 2);
            },
            puff: (at, _side, speed, hard) =>
            {
                puff(at, matAt.half * spread(), [speed * (0.3 + 0.3 * random()), 0.4 + 0.8 * random(), 0.6 * spread()], [0.08, 0.28 + 0.3 * random()], 0.45 + 0.35 * hard, 0.7 + 0.7 * random());
            },
        },
        brake: {
            grain: (at, _side, speed, hard) =>
            {
                const right = brakeAt.half * spread();
                grain(at, right, speed * (0.3 + 0.5 * random()), 0.4 + (0.8 + 1.6 * hard) * random(), (0.8 + 0.7 * hard) * spread() + right * 3, 0.003 + 0.009 * random() ** 2);
            },
            puff: (at, _side, speed, hard) =>
            {
                puff(at, brakeAt.half * spread(), [speed * (0.3 + 0.4 * random()), 0.6 + (0.8 + 1.4 * hard) * random(), 1.7 * spread()], [0.12, 0.42 + 0.5 * random()], 0.55 + 0.4 * hard, 0.8 + 0.9 * random());
            },
        },
    };

    /** Throws one kind's share of a step, spread evenly over it and along the way the sled went. */
    const some = (key: string, count: number, put: (part: number) => void): void =>
    {
        if (count <= 0) {return;}
        const before = owed.get(key) ?? 0.5;
        const total = before + count;
        for (let i = 1; i <= Math.floor(total); i++) {put(clamp((i - before) / count));}
        owed.set(key, total - Math.floor(total));
    };

    return {
        grains, puffs, follow,
        /** Leaves only this share of the grains, for the Low setting. */
        thin: (to: number): void => { share = to; },
        /** Throws what the sled throws in the step that ended in this state. */
        step: (team: Pick<TeamState, "steps" | "sled" | "mat" | "brake">, attempt: number): void =>
        {
            follow(attempt);
            const { sled } = team;
            const before = last ?? sled;
            last = sled;
            const now = team.steps * teamStep;
            const speed = Math.hypot(sled.vx, sled.vz);
            const flow = snowFlow(team);
            const at = (ahead: number, part: number): Spot =>
            {
                const mix = (key: "x" | "y" | "z"): number => before[key] + (sled[key] - before[key]) * part;
                const { yaw } = sled;
                return { x: mix("x") - Math.sin(yaw) * ahead, y: mix("y") + Math.sin(sled.pitch) * ahead + lift, z: mix("z") - Math.cos(yaw) * ahead, yaw, born: now - teamStep * (1 - part) };
            };
            for (const [source, ahead] of [["runner", runner.ahead], ["wisps", -teamTable.tail], ["mat", matAt.ahead], ["brake", brakeAt.ahead]] as const)
            {
                const hard = flow[source];
                const [many, clouds] = rates[source];
                some(`${source} grains`, many * hard * share * teamStep, part => { throwers[source].grain(at(ahead, part), flow.outer, speed, hard); });
                some(`${source} puffs`, clouds * hard * teamStep, part => { throwers[source].puff(at(ahead, part), flow.outer, speed, hard); });
            }
        },
        /** Throws what one paw throws; the frame shows `now` seconds of this run. */
        paw: ({ lands: down, x, y, z, ago, yaw, speed }: Pawfall, now: number): void =>
        {
            const at: Spot = { x, y, z, yaw, born: now - ago };
            if (at.born < 0) {return;}
            const hard = clamp(speed / fullPace);
            // A walk leaves the snow lying.
            const some = clamp((speed - 0.5) / 2);
            const count = Math.round((down ? 5 + 9 * hard : 10 + 30 * hard) * some * share * (0.7 + 0.6 * random()));
            for (let i = 0; i < count; i++)
            {
                const size = 0.0025 + 0.0085 * random() ** 2;
                if (down) {grain(at, 0.03 * spread(), speed * 0.12 * random(), 0.3 + 0.7 * hard * random(), 0.8 * spread(), size);}
                else {grain(at, 0.03 * spread(), -(0.3 + (0.4 + 2.2 * hard) * random()), 0.4 + (0.5 + 1.3 * hard) * random(), 0.5 * spread(), size);}
            }
            if (some <= 0) {return;}
            // A small one where it comes down, and two that the push leaves behind, one higher than the other.
            for (const high of down ? [0.5] : [0.55, 1])
            {
                const reach = 0.65 + 0.35 * random();
                puff(at, 0, [(down ? 0.15 : -0.1 * high) * speed, (0.5 + 0.9 * hard) * high, 0.45 * spread()], [0.05, (0.15 + 0.24 * hard * high) * reach], (0.5 + 0.5 * hard) * some, (0.45 + 0.4 * hard * high) * (0.8 + 0.4 * random()));
            }
        },
    };
}
