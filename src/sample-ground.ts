import type { GroundSamples } from "./physics.ts";
import type { BedProfile } from "./terrain.ts";

// Starts the ground worker (`ground-worker.ts`), which samples while Jolt downloads.

/** Samples the physics ground for a seed in a worker. */
export function sampleGround(seed: number, bed: BedProfile): Promise<GroundSamples>
{
    return new Promise((resolve, reject) =>
    {
        const worker = new Worker(new URL("./ground-worker.ts", import.meta.url), { type: "module" });
        worker.addEventListener("message", (event: MessageEvent<GroundSamples>) =>
        {
            worker.terminate();
            resolve(event.data);
        });
        worker.addEventListener("error", event =>
        {
            worker.terminate();
            reject(new Error(`The ground worker failed: ${event.message}`));
        });
        worker.postMessage({ seed, bed });
    });
}
