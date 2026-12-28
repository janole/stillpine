import type { LakeData, LakePlan } from "./lake-data.ts";
import { buffersOf, createLakeBuilder } from "./lake-data.ts";
import type { Point, WaterShape } from "./water-shape.ts";
import type { World, WorldTerrain } from "./world.ts";
import { createWorld } from "./world.ts";

// Prepares a lake ahead of the walker, and lays its water out again as they follow the bank.

/** The world to build in, sent once before anything else. */
export interface LakeWorld
{
    world: World;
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

let site: { terrain: WorldTerrain; builder: ReturnType<typeof createLakeBuilder> } | undefined;

addEventListener("message", ({ data }: MessageEvent<LakeWorld | LakeRequest>) =>
{
    if ("world" in data)
    {
        const terrain = createWorld(data.world);
        site = { terrain, builder: createLakeBuilder(terrain, data.plan) };
        return;
    }
    const lake = site?.terrain.lakes.find(({ name }) => name === data.lake);
    if (!site || !lake) {throw new Error(`No lake called "${data.lake}".`);}
    const answer: LakeAnswer = data.focus ? site.builder.shape(lake, data.focus) : site.builder.build(lake);
    postMessage(answer, { transfer: [...buffersOf(answer)] as ArrayBuffer[] });
});
