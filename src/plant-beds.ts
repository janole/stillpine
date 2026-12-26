import type { PlantBatch, PlantKind } from "./plant-placement.ts";
import type { Verge } from "./roadside-planting.ts";
import type { BedProfile, Terrain } from "./terrain.ts";
import type { Tile } from "./world-tile.ts";
import { distanceTo, span, tileAt } from "./world-tile.ts";

// The mixed plants of the tiles around the eye, placed in a worker. Apart from world-worker.ts, so
// that the ground and trunks a fast drive waits for never queue behind plants.

/** A plant as the 4×4 finds it. */
export interface PlantClump
{
    id: string;
    x: number;
    z: number;
    kind: PlantKind;
}

/** The plants of one tile. */
export interface PlantBed
{
    /** Starts the ids of its clumps. */
    key: string;
    batches: readonly PlantBatch[];
    spots: readonly PlantClump[];
}

const ahead = 6;
const hysteresis = 12;

function keyOf({ x, z }: Tile): string
{
    return x + "," + z;
}

/** Names a plant by its tile, batch and place in it. */
export function clumpId(key: string, batch: number, index: number): string
{
    return "p" + key + ":" + batch + ":" + index;
}

/** Keeps the beds within reach. `build` places a tile on the page where the worker can't. */
export function plantBeds(terrain: Terrain, bed: BedProfile, build: (tile: Tile, verge: Verge) => PlantBatch[])
{
    const live = new Map<string, PlantBed>();
    let queue: Tile[] = [];
    let wanted = new Set<string>();
    let verge: Verge = "001";
    let asked: string | undefined;
    let worker: Worker | undefined;
    let failed = false;
    let version = 0;
    let buildMs = 0;
    let last = { x: Infinity, z: Infinity, reach: 0 };

    const settle = (tile: Tile, batches: readonly PlantBatch[]): void =>
    {
        const key = keyOf(tile);
        if (!wanted.has(key)) {return;}
        // Named by the planting too, so that no plant lies flat for one of the other verge.
        const name = verge + "/" + key;
        const spots = batches.flatMap(({ kind, roots }, b) => Array.from({ length: roots.length / 4 }, (_, i) =>
            ({ id: clumpId(name, b, i), x: roots[4 * i] ?? 0, z: roots[4 * i + 2] ?? 0, kind })));
        live.set(key, { key: name, batches, spots });
        version++;
    };
    const start = (): Worker =>
    {
        const started = new Worker(new URL("./plants-worker.ts", import.meta.url), { type: "module" });
        started.addEventListener("message", ({ data }: MessageEvent<{ tile: Tile; verge: Verge; batches: PlantBatch[]; buildMs: number }>) =>
        {
            asked = undefined;
            ({ buildMs } = data);
            if (data.verge === verge) {settle(data.tile, data.batches);}
            else {last = { ...last, x: Infinity };}
            pump();
        });
        started.addEventListener("error", () =>
        {
            started.terminate();
            failed = true;
            asked = undefined;
            last = { x: Infinity, z: Infinity, reach: 0 };
        });
        return started;
    };
    const pump = (): void =>
    {
        if (failed || asked) {return;}
        const tile = queue.shift();
        if (!tile) {return;}
        asked = keyOf(tile);
        worker ??= start();
        worker.postMessage({ seed: terrain.seed, bed, dense: terrain.dense, verge, tile });
    };
    const plan = (x: number, z: number, reach: number): void =>
    {
        last = { x, z, reach };
        wanted = new Set();
        queue = [];
        const steps = Math.ceil((reach + ahead + hysteresis) / span);
        for (let i = -steps; i <= steps; i++)
        {
            for (let j = -steps; j <= steps; j++)
            {
                const tile = tileAt(terrain, x + i * span, z + j * span);
                const key = keyOf(tile);
                const distance = distanceTo(tile, x, z);
                if (distance > reach + ahead + (live.has(key) ? hysteresis : 0)) {continue;}
                wanted.add(key);
                if (!live.has(key) && asked !== key) {queue.push(tile);}
            }
        }
        queue.sort((a, b) => distanceTo(a, x, z) - distanceTo(b, x, z));
        for (const key of live.keys())
        {
            if (wanted.has(key)) {continue;}
            live.delete(key);
            version++;
        }
    };
    return {
        live: live as ReadonlyMap<string, PlantBed>,
        /** Changes whenever a bed comes or goes. */
        version: () => version,
        update: (x: number, z: number, reach: number, wanted: Verge): void =>
        {
            if (wanted !== verge)
            {
                verge = wanted;
                live.clear();
                version++;
                last = { x: Infinity, z: Infinity, reach: 0 };
            }
            if (Math.hypot(x - last.x, z - last.z) >= 2 || reach !== last.reach) {plan(x, z, reach);}
            if (failed)
            {
                const tile = queue.shift();
                if (tile) {settle(tile, build(tile, verge));}
                return;
            }
            pump();
        },
        stats: () => ({ tiles: live.size, waiting: queue.length + (asked ? 1 : 0), buildMs }),
    };
}
