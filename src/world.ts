import type { FxChoice } from "./fx.ts";
import { highlandTerrain } from "./highland-terrain.ts";
import type { Settings } from "./settings.ts";
import type { BedProfile, Terrain } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";

// Which world a page shows. The description is plain data, so the page hands the same one to every
// worker, and both sides build their terrain from it through `createWorld`. It holds for the whole
// load: another seed, lakebed or stretch needs a fresh page.

/** Everything the shape of the ground and what stands on it follow from. Plain data that survives a structured clone. */
export interface World
{
    name: "forest" | "highland";
    seed: number;
    bed: BedProfile;
    /** Whether spruces and rocks close in one stretch of road. */
    dense: boolean;
}

/** A terrain together with the description it was built from. */
export interface WorldTerrain extends Terrain
{
    world: World;
}

const terrains: Record<World["name"], (world: World) => Terrain> = {
    highland: ({ seed, bed }) => highlandTerrain(seed, bed),
    forest: ({ seed, bed, dense }) => createTerrain(seed, bed, undefined, dense),
};

/** The world that the address settings and techniques ask for. */
export function chooseWorld({ world: name, seed, off, water }: Pick<Settings, "world" | "seed" | "off" | "water">, { options }: Pick<FxChoice, "options">): World
{
    return { name, seed, bed: off.includes("lakebed") ? "001" : water.bed ?? "001", dense: name === "forest" && options.stretch === "dense" };
}

/** Builds the terrain of a world, the same on the page and in every worker. */
export function createWorld(world: World): WorldTerrain
{
    return { ...terrains[world.name](world), world };
}

/** Names a world, the same for equal descriptions. */
export function worldKey({ name, seed, bed, dense }: World): string
{
    return [name, seed, bed, dense ? "dense" : "plain"].join("/");
}

/** Builds a worker's terrain on the first request and keeps it. Throws for another world, so that the page's fallback takes over instead of the wrong ground. */
export function keepWorld(): (world: World) => WorldTerrain
{
    let kept: WorldTerrain | undefined;
    return world =>
    {
        kept ??= createWorld(world);
        const [has, wants] = [worldKey(kept.world), worldKey(world)];
        if (has !== wants) {throw new Error(`This worker holds ${has}, not ${wants}.`);}
        return kept;
    };
}
