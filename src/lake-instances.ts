import { Quaternion, Vector3 } from "three";

import type { Root } from "./aquatic-placement.ts";
import type { Batch } from "./instances.ts";
import { cells, pack } from "./instances.ts";
import type { placeLakebed, shoreRocks } from "./lakebed-placement.ts";
import { createRandom } from "./noise.ts";
import type { Clump } from "./reed-placement.ts";
import { kinds, variants } from "./reed-placement.ts";
import type { Circle } from "./terrain.ts";
import type { WaterConditions } from "./water.ts";

// Turns what was placed around a lake into instance buffers, in the worker.

type Rocks = ReturnType<typeof shoreRocks> | ReturnType<typeof placeLakebed>["stones"];

/** Stones that share a shape. Shape zero is the plain one. */
export interface StoneBatch extends Batch
{
    shape: number;
    /** Smooth stones of the shelf rather than shoreline erratics. */
    shelf: boolean;
}

/** Whether the larger stones get their own worn shapes. */
export function shapedStones({ stones }: WaterConditions)
{
    return stones === "worn" || stones === "granite";
}

/** Batch the stones by shape. Small ones stay plain at every distance, with no camera-dependent swaps. */
export function packStones(rocks: Readonly<Rocks>, seed: number, water: WaterConditions): StoneBatch[]
{
    const shaped = shapedStones(water);
    const random = createRandom(seed + 915);
    const shelf = !!rocks[0] && "turn" in rocks[0];
    const groups = new Map<number, Rocks[number][]>();
    for (const rock of rocks)
    {
        const shape = shaped && rock.radius >= 0.32 ? 1 + Math.floor(random() * 6) : 0;
        const group = groups.get(shape) ?? [];
        group.push(rock);
        groups.set(shape, group);
    }
    return Array.from(groups, ([shape, group]) => ({
        shape, shelf,
        ...pack(group, (rock, transform, tint) =>
        {
            const { x, y, z, radius, tone } = rock;
            transform.position.set(x, y, z);
            if ("turn" in rock)
            {
                transform.rotation.set(0.2 * Math.sin(rock.turn), rock.turn, 0.25, "YXZ");
                transform.scale.set(radius, radius * (0.32 + tone * 0.26), radius * (0.55 + tone * 0.23));
            }
            else
            {
                transform.rotation.set(...rock.rotation, "XYZ");
                transform.scale.set(radius, radius * rock.scale, radius * 0.72);
            }
            if (water.stones === "granite") {tint.setHex(0x89857e).multiplyScalar(0.5 + tone * 0.5);}
            else {tint.setHex(shelf ? 0x72685c : 0x47473c).multiplyScalar(tone);}
        }),
    }));
}

/** A trunk and three stubs for each sunken log. */
export function packLogs(logs: ReturnType<typeof placeLakebed>["logs"]): Batch
{
    const up = new Vector3(0, 1, 0);
    const limbs = logs.flatMap(({ start, end, radius }) =>
    {
        const a = new Vector3(start.x, start.y, start.z);
        const b = new Vector3(end.x, end.y, end.z);
        const side = b.clone().sub(a).cross(up).normalize();
        const stubs = [1, 2, 3].map(j =>
        {
            const from = a.clone().lerp(b, 0.23 * j);
            const to = from.clone().lerp(b, 0.26).addScaledVector(side, (j % 2 ? 1 : -1) * radius * (2 + j));
            to.y = from.y + radius * 1.4;
            return { from, to, radius: radius * 0.28 };
        });
        return [{ from: a, to: b, radius }, ...stubs];
    });
    const turn = new Quaternion();
    const { matrices } = pack(limbs, ({ from, to, radius }, transform) =>
    {
        const axis = to.clone().sub(from);
        transform.position.lerpVectors(from, to, 0.5);
        transform.scale.set(radius, axis.length(), radius);
        transform.quaternion.copy(turn.setFromUnitVectors(up, axis.normalize()));
    });
    return { matrices };
}

/** Reeds in ten-metre cells, all the first faces before the second ones, with each card's place on the sheet. */
export function packReeds(plants: Clump[], lake: Circle)
{
    return cells(plants, 10).map(cell =>
    {
        const cards = [0, 1].flatMap(side => cell.map(plant => ({ ...plant, side })));
        const batch = pack(cards, ({ x, y, z, height, turn, tone, kind, side }, transform, tint) =>
        {
            transform.rotation.y = Math.atan2(x - lake.x, z - lake.z) + (turn - Math.PI / 2) * 0.45 + side * Math.PI / 2;
            transform.position.set(x, y - 0.09, z);
            transform.scale.set(kind === "sedge" ? 0.7 : 1, height + 0.09, 1);
            tint.setScalar(tone);
        });
        const tiles = Float32Array.from(cards.flatMap(({ turn, kind, side }) =>
            [(Math.floor(turn * variants / Math.PI) + side) % variants, kinds.indexOf(kind)]));
        return { ...batch, tiles };
    });
}

/** Underwater plants of one kind in twelve-metre cells. */
export function packStands(roots: Root[])
{
    return cells(roots, 12, ({ kind }) => kind).flatMap(cell => cell[0] ? [{
        kind: cell[0].kind,
        ...pack(cell, ({ x, y, z, height, turn, tone }, transform, tint) =>
        {
            transform.position.set(x, y - 0.012, z);
            transform.rotation.y = turn;
            transform.scale.set(tone, height, tone);
            tint.setScalar(tone);
        }),
    }] : []);
}
