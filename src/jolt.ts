import type { GroundSamples } from "./ground-samples.ts";
import type { Jolt } from "./physics.ts";
import type { BedProfile } from "./terrain.ts";

// Loads Jolt Physics (https://github.com/jrouwe/JoltPhysics.js, MIT) in the browser: the
// single-threaded WASM build, whose `.wasm` file Vite copies into the site next to the script, so
// the page fetches it from its own files. It is its own chunk, so it downloads while the renderer
// starts, and a worker samples the physics ground meanwhile.

/** Fetches, compiles and starts Jolt. */
export async function loadJolt(): Promise<Jolt>
{
    const { default: initJolt } = await import("jolt-physics/wasm");
    return await initJolt();
}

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
