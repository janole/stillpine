import { smoothstep } from "./noise.ts";
import type { Circle } from "./terrain.ts";
import type { TreeSpot } from "./tree-placement.ts";

// How much of the rain the crowns keep off the ground, from zero in the open to nearly one beside a
// trunk. It asks for each tile's trees once, with the tiles around it, so that both sides of a seam
// agree. Pure, for the Node tests.

/** Metres from the stem to the drip line for a prototype's trunk radius in `dimensions`. */
const crowns = { pine: 2.6 / 0.24, birch: 2.6 / 0.15, spruce: 2.1 / 0.17, young: 0.9 / 0.055 } as const;
/** The rain that a crown lets through at its stem. */
const through = 0.15;
const cell = 4;
// Enough for a long drive's surroundings. A stand is quick to grow again.
const mostTiles = 900;

/** Builds the lookup for tiles of `span` metres aligned to `core`, whose own trees come from `walk`. */
export function shelterField(span: number, core: Circle, standAt: (x: number, z: number) => readonly TreeSpot[] | undefined, walk: () => readonly TreeSpot[])
{
    const cells = new Map<string, { x: number; z: number; reach: number }[]>();
    const asked = new Set<string>();
    const ready = new Set<string>();
    let walked = false;
    const add = (trees: readonly TreeSpot[]): void =>
    {
        for (const { x, z, radius, young, kind } of trees)
        {
            const reach = radius * (young ? crowns.young : crowns[kind]) * 1.2;
            for (let i = Math.floor((x - reach) / cell); i <= (x + reach) / cell; i++)
            {
                for (let j = Math.floor((z - reach) / cell); j <= (z + reach) / cell; j++)
                {
                    const key = i + "," + j;
                    const crown = { x, z, reach };
                    const known = cells.get(key);
                    if (known) {known.push(crown);}
                    else {cells.set(key, [crown]);}
                }
            }
        }
    };
    const ask = (i: number, j: number): void =>
    {
        const key = i + "," + j;
        if (asked.has(key)) {return;}
        asked.add(key);
        const trees = standAt(core.x + (i + 0.5) * span, core.z + (j + 0.5) * span);
        if (trees) {add(trees);}
        else if (!walked)
        {
            walked = true;
            add(walk());
        }
    };
    let lastTile = "";
    let lastCell = "";
    let here: { x: number; z: number; reach: number }[] | undefined;
    return (x: number, z: number): number =>
    {
        const i = Math.floor((x - core.x) / span);
        const j = Math.floor((z - core.z) / span);
        const tile = i + "," + j;
        if (tile !== lastTile)
        {
            lastTile = tile;
            if (!ready.has(tile))
            {
                if (asked.size > mostTiles)
                {
                    for (const kept of [cells, asked, ready]) {kept.clear();}
                    walked = false;
                }
                ready.add(tile);
                for (let a = -1; a <= 1; a++) {for (let b = -1; b <= 1; b++) {ask(i + a, j + b);}}
            }
            lastCell = "";
        }
        const at = Math.floor(x / cell) + "," + Math.floor(z / cell);
        if (at !== lastCell)
        {
            lastCell = at;
            here = cells.get(at);
        }
        let open = 1;
        for (const crown of here ?? [])
        {
            const distance = Math.hypot(crown.x - x, crown.z - z);
            open *= 1 - (1 - through) * smoothstep(crown.reach, crown.reach * 0.35, distance);
        }
        return 1 - open;
    };
}
