import { Euler, Quaternion, Vector3 } from "three/webgpu";

import type { Leg } from "./flight.ts";
import { flight, legAt } from "./flight.ts";
import { createRandom } from "./noise.ts";
import type { Mark } from "./notch.ts";
import { notchDepth } from "./notch.ts";
import type { TreeSpot } from "./tree-placement.ts";

// The chips one blow of the axe throws. Everything about them follows from the tree, the notch and
// the number of the blow in it, so the change log alone says where each one lies, whether it was
// seen flying or not. Chips that come down on others of the same notch lie on top, which heaps them
// up at the foot of the trunk; notches do not count each other's, since the log does not say how
// their blows took turns. Pure.

/** One chip or bark flake: its flight, its turn and how it ends up. */
export interface Chip
{
    legs: readonly Leg[];
    /** Until it lies still. */
    seconds: number;
    position: readonly [number, number, number];
    rest: Quaternion;
    /** It tumbles about this axis at this many radians per second. */
    axis: Vector3;
    spin: number;
    size: readonly [number, number, number];
    bark: boolean;
    /** From dark to light within its kind. */
    shade: number;
}

/** How high the chips of one notch lie, by square cell. */
export type Heap = Map<string, number>;

const cell = 0.07;
const up = new Vector3(0, 1, 0);

/** The blow that took a notch from `hit - 1` to `hit`, adding its chips to the notch's heap. */
export function chipBurst(tree: Pick<TreeSpot, "x" | "z" | "radius" | "kind">, foot: number, { height, side }: Pick<Mark, "height" | "side">, hit: number, seed: number, heap: Heap, ground: (x: number, z: number) => number): Chip[]
{
    const random = createRandom(seed);
    // The first blow of each pair comes down steeply, the second is nearly level and levers the wood out.
    const levers = hit % 2 === 0;
    const slim = Math.min(1, tree.radius / 0.12);
    const count = Math.max(5, Math.round((levers ? 16 + 4 * random() : 10 + 4 * random()) * slim));
    const angle = side * Math.PI / 180;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const depth = notchDepth(hit, tree.radius);
    // Bark goes with the first blows; later only a rim of it does.
    const barkShare = Math.max(0.14, 0.75 - 0.22 * hit);
    const thin = { pine: 1, birch: 0.55, spruce: 0.7 }[tree.kind];
    return Array.from({ length: count }, () =>
    {
        const bark = random() < barkShare;
        const length = bark ? 0.02 + 0.035 * random() : (levers ? 0.025 : 0.02) + (levers ? 0.035 : 0.03) * random();
        const size = bark ? [length, (0.003 + 0.004 * random()) * thin, length * (0.55 + 0.4 * random())] as const :
            [length, 0.004 + 0.12 * length * random(), length * (0.25 + 0.35 * random())] as const;
        const across = (random() - 0.5) * 1.3 * Math.sqrt(Math.max(0, tree.radius ** 2 - (tree.radius - depth) ** 2));
        const out = tree.radius - (bark ? 0 : 0.6 * depth * random());
        const from = [tree.x + c * out - s * across, foot + height + 0.05 * (random() - 0.5), tree.z + s * out + c * across] as const;
        // Most just fall out of the notch, and the rest fly.
        const flung = random() < 0.35;
        const forward = flung ? 0.9 + 2.3 * random() : 0.25 + 0.75 * random();
        const sideways = (random() - 0.5) * (flung ? 3.6 : 1);
        const velocity = [c * forward - s * sideways, flung ? 0.4 + 2.1 * random() : 0.7 * random(), s * forward + c * sideways] as const;

        const at = (x: number, z: number) => Math.floor(x / cell) + "," + Math.floor(z / cell);
        const tilt = random() ** 2;
        const slope = (x: number, z: number) => Math.min(0.6, 0.12 + 0.5 * tilt + 20 * (heap.get(at(x, z)) ?? 0) * tilt);
        const surface = (x: number, z: number) => ground(x, z) + (heap.get(at(x, z)) ?? 0) + size[1] / 2 + 0.3 * length * Math.sin(slope(x, z));
        const legs = flight(from, velocity, { drag: bark ? 1.8 : 0.7, bounce: 0.4 }, surface);
        const last = legs.at(-1);
        const [x, , z] = last ? legAt(last, last.seconds) : from;

        const normal = new Vector3(ground(x - 0.06, z) - ground(x + 0.06, z), 0.12, ground(x, z - 0.06) - ground(x, z + 0.06)).normalize();
        const lie = slope(x, z);
        const lean = random() * 2 * Math.PI;
        const rest = new Quaternion().setFromUnitVectors(up, normal)
            .multiply(new Quaternion().setFromEuler(new Euler(lie * Math.cos(lean), 2 * Math.PI * random(), lie * Math.sin(lean) + (random() < 0.4 ? Math.PI : 0), "XZY")));
        const position = [x, surface(x, z), z] as const;
        // Loosely, so a heap holds about three times the wood that is in it.
        const key = at(x, z);
        heap.set(key, (heap.get(key) ?? 0) + 3 * size[0] * size[1] * size[2] / cell ** 2);
        const axis = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
        return { legs, seconds: legs.reduce((sum, leg) => sum + leg.seconds, 0), position, rest, axis, spin: (random() < 0.5 ? -1 : 1) * (9 + 16 * random()), size, bark, shade: random() };
    });
}

/** Puts a flying chip where it is `age` seconds after the blow. It tumbles slower on its hop and stops as it lies. */
export function chipAt({ legs, position, rest, axis, spin }: Chip, age: number, to: { position: Vector3; quaternion: Quaternion }): void
{
    let before = 0;
    let turn = 0;
    let found = false;
    for (const [i, leg] of legs.entries())
    {
        const left = Math.min(leg.seconds, before + leg.seconds - age);
        if (left > 0) {turn += left * (i ? 0.35 : 1);}
        if (!found && left > 0)
        {
            to.position.set(...legAt(leg, Math.max(0, age - before)));
            found = true;
        }
        before += leg.seconds;
    }
    if (!found) {to.position.set(...position);}
    to.quaternion.setFromAxisAngle(axis, spin * turn).multiply(rest);
}
