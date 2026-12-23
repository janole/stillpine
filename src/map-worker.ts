import { surveyWorld } from "./map-survey.ts";
import type { BedProfile } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";

// Samples the base map off the main thread, once per page.
addEventListener("message", (event: MessageEvent<{ seed: number; bed: BedProfile }>) =>
{
    const survey = surveyWorld(createTerrain(event.data.seed, event.data.bed));
    postMessage(survey, { transfer: [survey.pixels, ...survey.lakes.flatMap(({ shore, deep }) => [...shore, ...deep])].map(({ buffer }) => buffer) });
});
