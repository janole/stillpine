import { groundSamples } from "./ground-samples.ts";
import type { BedProfile } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";

// Samples the physics ground for a seed off the main thread, while the page builds the scene.

addEventListener("message", (event: MessageEvent<{ seed: number; bed: BedProfile }>) =>
{
    const samples = groundSamples(createTerrain(event.data.seed, event.data.bed));
    postMessage(samples, { transfer: [samples.heights.buffer] });
});
