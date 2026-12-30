import type { GridSamples } from "./distance-grid.ts";
import { distanceGrid, gridMiddle, gridStep } from "./distance-grid.ts";
import type { VistaRequest } from "./vista-worker.ts";
import type { WorldTerrain } from "./world.ts";

// Keeps the samples of the coarse landscape in step with the eye. A step takes about 10 ms, which
// would cost a frame every 32 m, so a worker does it. A jump cannot wait and samples on the page.

// Metres from the middle on either axis that a worker is never behind by: the vehicles need a second for them.
const jump = 1.5 * gridStep;

/** Follows the eye. `update` gives new samples when there are any; the first call always does. */
export function vistaFeed(terrain: WorldTerrain)
{
    const grid = distanceGrid(terrain);
    const worker = new Worker(new URL("./vista-worker.ts", import.meta.url), { type: "module" });
    let shown: GridSamples | undefined;
    let ready: GridSamples | undefined;
    let waiting = false;
    let failed = false;
    const stats = { steps: 0, jumps: 0 };
    worker.addEventListener("message", ({ data }: MessageEvent<GridSamples>) =>
    {
        waiting = false;
        ready = data;
    });
    worker.addEventListener("error", () =>
    {
        worker.terminate();
        failed = true;
        waiting = false;
    });
    const far = ({ middle }: GridSamples, x: number, z: number) => Math.max(Math.abs(x - middle.x), Math.abs(z - middle.z)) > jump;
    const update = (x: number, z: number): GridSamples | undefined =>
    {
        const next = ready;
        ready = undefined;
        // An answer from before a jump comes too late.
        const fresh = next && !far(next, x, z) ? next : undefined;
        shown = fresh ?? shown;
        const middle = gridMiddle(x, z);
        if (!shown || far(shown, x, z) || failed && !same(shown, middle))
        {
            stats.jumps++;
            shown = grid.sample(middle, shown);
            return shown;
        }
        if (!waiting && !failed && !same(shown, middle))
        {
            waiting = true;
            stats.steps++;
            worker.postMessage({ world: terrain.world, middle } satisfies VistaRequest);
        }
        return fresh;
    };
    return { count: grid.count, indices: grid.indices, update, stats: () => ({ ...stats, failed, middle: shown?.middle }) };
}

function same({ middle }: GridSamples, { x, z }: { x: number; z: number }): boolean
{
    return middle.x === x && middle.z === z;
}
