import { boulderSolids } from "./boulder-shape.ts";
import { deadwoodSolids } from "./deadwood.ts";
import { boulderCircles } from "./dense-stretch.ts";
import type { ForestPhysics } from "./forest-physics.ts";
import { trunkSolids } from "./forest-solids.ts";
import type { BedProfile, Terrain } from "./terrain.ts";
import type { TrunkList } from "./trunk-list.ts";
import type { Tile, TileData } from "./world-tile.ts";
import { buildTile, distanceTo, horizon, span, tileAt, tileHeight } from "./world-tile.ts";

/** Each enabled layer attaches its part and returns the matching release. */
export type TileLayer = (data: TileData) => (() => void) | undefined;

/** Keep the packed roots until the undergrowth band approaches. */
export type TileCover = (data: Pick<TileData, "tile" | "roots">) => () => void;

function key(tile: Tile)
{
    return tile.x + "," + tile.z;
}

// Request ahead of the haze and retire a little later to avoid churn on reversals.
const ahead = 28;
const hysteresis = 12;

/** Keep rendering and collision in lockstep as the eye moves or a check jumps. */
export function streamWorld(terrain: Terrain, bed: BedProfile, gravel: boolean, layers: TileLayer[], cover: TileCover[], physics: ForestPhysics | undefined, trunks: Pick<TrunkList, "add">, drawn: { trees: boolean; deadwood: boolean; boulders: boolean })
{
    const worker = new Worker(new URL("./world-worker.ts", import.meta.url), { type: "module" });
    const live = new Map<string, { tile: Tile; plant: (distance: number) => void; release: () => void }>();
    const pending = new Set<string>();
    const ready: TileData[] = [];
    let queue: Tile[] = [];
    let wanted = new Set<string>();
    let lastX = Infinity;
    let lastZ = Infinity;
    let lastReach = 0;
    let failed = false;
    const stats = { loads: 0, unloads: 0, bytes: 0, peakBytes: 0, buildMs: 0, attachMs: 0, worstAttachMs: 0 };
    function planting(tile: Tile, roots: TileData["roots"])
    {
        let remove: (() => void)[] | undefined;
        const bytes = roots.length / 7 * 19 * 4;
        return (distance: number) =>
        {
            if (!cover.length) {return;}
            if (!remove && distance <= lastReach - 12)
            {
                remove = cover.map(add => add({ tile, roots }));
                stats.bytes += bytes;
                stats.peakBytes = Math.max(stats.peakBytes, stats.bytes);
            }
            if (remove && distance > lastReach)
            {
                for (const release of remove) {release();}
                remove = undefined;
                stats.bytes -= bytes;
            }
        };
    }

    const attach = (data: TileData) =>
    {
        const start = performance.now();
        const { grid, tile, roots } = data;
        const releases = layers.map(layer => layer(data)).filter((release): release is () => void => !!release);
        let bytes = 0;
        if (grid)
        {
            const { positions, samples, surface, lanes, damp, exposure } = grid;
            bytes = positions.byteLength * 2 + surface.byteLength + lanes.byteLength + damp.byteLength + exposure.byteLength + (span * 2) ** 2 * 6 * 2;
            const height = (x: number, z: number) => tileHeight(tile, positions, x, z);
            const solids = drawn.trees ? trunkSolids(data.trees, height) : [];
            const rocks = drawn.boulders ? data.rocks : [];
            releases.push(trunks.add([...solids.map(({ id, x, z, bottomRadius }) => ({ id, x, z, radius: bottomRadius })), ...rocks.flatMap(boulderCircles)]));
            if (physics) {releases.push(physics.addTile(samples, [...solids, ...drawn.deadwood ? deadwoodSolids(data.deadwood) : [], ...boulderSolids(rocks, terrain.seed, height)]));}
        }
        // Estimate resident buffer capacity, excluding shared prototypes and WASM.
        if (drawn.trees) {bytes += data.trees.length * 3 * 19 * 4;}
        bytes += roots.byteLength;
        const plant = planting(tile, roots);
        plant(distanceTo(tile, lastX, lastZ));
        stats.bytes += bytes;
        stats.peakBytes = Math.max(stats.peakBytes, stats.bytes);
        live.set(key(tile), { tile, plant, release: () =>
        {
            plant(Infinity);
            for (const release of releases) {release();}
            stats.bytes -= bytes;
            stats.unloads++;
        } });
        stats.loads++;
        stats.buildMs = data.buildMs;
        stats.attachMs = performance.now() - start;
        stats.worstAttachMs = Math.max(stats.worstAttachMs, stats.attachMs);
    };

    const pump = () =>
    {
        while (!failed && queue.length && pending.size + ready.length < 4)
        {
            const tile = queue.shift();
            if (!tile) {break;}
            pending.add(key(tile));
            worker.postMessage({ seed: terrain.seed, bed, dense: terrain.dense, gravel, tile });
        }
    };
    worker.addEventListener("message", (event: MessageEvent<TileData>) =>
    {
        const id = key(event.data.tile);
        pending.delete(id);
        if (wanted.has(id) && !live.has(id)) {ready.push(event.data);}
        pump();
    });
    worker.addEventListener("error", () =>
    {
        worker.terminate();
        failed = true;
        pending.clear();
        lastX = Infinity;
    });

    // A check can jump beyond the active window. Put ground under the capsule
    // before StickToFloor runs. Continuous travel has this tile long in advance.
    const ensure = (x: number, z: number) =>
    {
        const here = tileAt(terrain, x, z);
        if (!here.core && !live.has(key(here)))
        {
            lastX = Infinity;
            attach(buildTile(terrain, here, gravel));
        }
    };
    const plan = (x: number, z: number, reach: number) =>
    {
        lastX = x;
        lastZ = z;
        lastReach = reach;
        const centre = tileAt(terrain, x, z);
        wanted = new Set();
        queue = [];
        const radius = Math.ceil((horizon + ahead) / span);
        const queued = new Set(ready.map(data => key(data.tile)));
        for (let i = -radius; i <= radius; i++)
        {
            for (let j = -radius; j <= radius; j++)
            {
                const tile = tileAt(terrain, centre.x + i * span, centre.z + j * span);
                if (distanceTo(tile, x, z) > (tile.core ? reach : horizon + ahead)) {continue;}
                const id = key(tile);
                wanted.add(id);
                if (!live.has(id) && !pending.has(id) && !queued.has(id)) {queue.push(tile);}
            }
        }
        queue.sort((a, b) => distanceTo(a, x, z) - distanceTo(b, x, z));
        for (const [id, entry] of live)
        {
            const distance = distanceTo(entry.tile, x, z);
            entry.plant(distance);
            if (distance <= (entry.tile.core ? reach : horizon + ahead) + hysteresis) {continue;}
            entry.release();
            live.delete(id);
        }
        pump();
    };
    const update = (x: number, z: number, floor: number) =>
    {
        const reach = Math.min(floor, horizon) + ahead;
        if (Math.hypot(lastX - x, lastZ - z) >= 4 || reach !== lastReach) {plan(x, z, reach);}
        const fallback = failed ? queue.shift() : undefined;
        if (fallback) {ready.push(buildTile(terrain, fallback, gravel));}
        while (ready.length)
        {
            const data = ready.shift();
            if (!data || !wanted.has(key(data.tile)) || live.has(key(data.tile))) {continue;}
            attach(data);
            break;
        }
        pump();
    };
    return { ensure, update, stats: () => ({ ...stats, tiles: live.size, waiting: pending.size + queue.length + ready.length, failed }) };
}
