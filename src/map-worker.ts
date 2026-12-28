import { surveyWorld } from "./map-survey.ts";
import type { World } from "./world.ts";
import { createWorld } from "./world.ts";

// Samples the base map off the main thread, once per page.
addEventListener("message", ({ data }: MessageEvent<World>) =>
{
    const survey = surveyWorld(createWorld(data));
    postMessage(survey, { transfer: [survey.pixels, ...survey.lakes.flatMap(({ shore, deep }) => [...shore, ...deep])].map(({ buffer }) => buffer) });
});
