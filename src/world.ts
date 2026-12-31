import { beachField } from "./beaches.ts";
import type { FxChoice } from "./fx.ts";
import { highlandTerrain } from "./highland-terrain.ts";
import type { Settings } from "./settings.ts";
import { needsScans } from "./techniques.ts";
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
    /** Whether gravel, peat and sandy beaches cover the lakes' banks (`?water=gravel:shores`). The ground is the same either way. */
    shores: boolean;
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
    const forest = name === "forest";
    const bare = off.includes("lakebed");
    // The scanned ground has no texture left for the banks.
    const shores = forest && !bare && water.gravel === "shores" && !needsScans({ options });
    return { name, seed, bed: bare ? "001" : water.bed ?? "001", dense: forest && options.stretch === "dense", shores };
}

/** Builds the terrain of a world, the same on the page and in every worker. */
export function createWorld(world: World): WorldTerrain
{
    const terrain = terrains[world.name](world);
    return { ...terrain, world, sand: world.shores ? beachField(terrain) : undefined };
}

/** Names a world, the same for equal descriptions. */
export function worldKey({ name, seed, bed, dense, shores }: World): string
{
    return [name, seed, bed, dense ? "dense" : "plain", ...shores ? ["shores"] : []].join("/");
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
