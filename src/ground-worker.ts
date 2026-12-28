import { groundSamples } from "./ground-samples.ts";
import type { World } from "./world.ts";
import { createWorld } from "./world.ts";

// Samples the physics ground of a world off the main thread, while the page builds the scene.

addEventListener("message", ({ data }: MessageEvent<World>) =>
{
    const samples = groundSamples(createWorld(data));
    postMessage(samples, { transfer: [samples.heights.buffer] });
});
