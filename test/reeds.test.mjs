import assert from "node:assert/strict";
import { test } from "node:test";

import { placeLakebed, shoreRocks } from "../src/lakebed-placement.ts";
import { placeReeds } from "../src/reed-placement.ts";
import { namedViews } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { overcast, readWater, waterSearch } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

test("reed comparisons survive slider edits and yield to the original preset", () =>
{
    for (const mode of ["off", "cards", "dense"])
    {
        const options = readWater(`reeds:${mode}`);
        options.wind = 0.5;
        assert.equal(waterSearch(options), `reeds:${mode},wind:0.5`);
        assert.deepEqual(readWater(`reeds:${mode},water:001`), overcast);
    }
    assert.deepEqual(readWater("reeds:unknown"), overcast);
});

test("rooted stands repeat in sheltered shallows and clear stones and the approach", () =>
{
    for (const bed of ["001", "shelf"])
    {
        const terrain = createTerrain(1, bed);
        const water = createWaterSampler(terrain);
        const approach = namedViews(terrain).shore;
        const stones = [...shoreRocks(terrain, water)];
        if (bed === "shelf") {stones.push(...placeLakebed(terrain, [], terrain.height, water.fetch).stones);}
        const place = sampler => placeReeds(terrain, sampler, terrain.height, approach, stones);
        const plants = place(water);
        assert.deepEqual(place(water), plants);
        assert.deepEqual(place({ ...water, fetch: () => 50 }), []);
        assert.deepEqual(new Set(plants.map(p => p.kind)), new Set(["reed", "sedge", "clubrush", "horsetail"]));
        for (const { x, y, z, kind, height } of plants)
        {
            const { depth, bed: ground } = water.sample(x, z);
            assert.equal(y, ground);
            assert.ok(depth <= 1.5);
            if (kind === "reed") {assert.ok(height >= 1.5 && height <= 3);}
            if (kind === "clubrush") {assert.ok(depth > 0.48);}
            if (kind === "horsetail" || kind === "sedge") {assert.ok(depth < 0.24);}
            const across = (x - approach.x) * Math.cos(approach.yaw) - (z - approach.z) * Math.sin(approach.yaw);
            assert.ok(Math.abs(across) >= 2.4 || Math.hypot(x - approach.x, z - approach.z) >= 16);
            assert.ok(stones.every(s => (x - s.x) ** 2 + (z - s.z) ** 2 >= (s.radius + 0.18) ** 2));
        }
    }
});
