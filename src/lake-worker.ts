import type { LakeData, LakePlan } from "./lake-data.ts";
import { buffersOf, createLakeBuilder } from "./lake-data.ts";
import type { BedProfile } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";
import type { Point, WaterShape } from "./water-shape.ts";

// Prepares a lake ahead of the walker, and lays its water out again as they follow the bank.

/** The world to build in, sent once before anything else. */
export interface LakeWorld
{
    seed: number;
    bed: BedProfile;
    dense: boolean;
    plan: LakePlan;
}

/** Asks for a whole lake, or with `focus` for its surface alone. */
export interface LakeRequest
{
    lake: string;
    focus?: Point;
}

/** What comes back. */
export type LakeAnswer = LakeData | WaterShape;

let world: { terrain: ReturnType<typeof createTerrain>; builder: ReturnType<typeof createLakeBuilder> } | undefined;

addEventListener("message", ({ data }: MessageEvent<LakeWorld | LakeRequest>) =>
{
    if ("seed" in data)
    {
        const terrain = createTerrain(data.seed, data.bed, undefined, data.dense);
        world = { terrain, builder: createLakeBuilder(terrain, data.plan) };
        return;
    }
    const lake = world?.terrain.lakes.find(({ name }) => name === data.lake);
    if (!world || !lake) {throw new Error(`No lake called "${data.lake}".`);}
    const answer: LakeAnswer = data.focus ? world.builder.shape(lake, data.focus) : world.builder.build(lake);
    postMessage(answer, { transfer: [...buffersOf(answer)] as ArrayBuffer[] });
});
