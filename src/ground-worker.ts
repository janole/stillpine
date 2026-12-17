import { groundSamples } from "./ground-samples.ts";
import { createTerrain } from "./terrain.ts";

// Samples the physics ground for a seed off the main thread, while the page builds the scene.

addEventListener("message", (event: MessageEvent<number>) =>
{
    const samples = groundSamples(createTerrain(event.data));
    postMessage(samples, { transfer: [samples.heights.buffer] });
});
