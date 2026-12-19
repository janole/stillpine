import assert from "node:assert/strict";
import { test } from "node:test";

import { lilyPads, rootedPlants } from "../src/aquatic-placement.ts";
import { placeLakebed, shoreRocks } from "../src/lakebed-placement.ts";
import { namedViews } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater, waterSearch } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

test("aquatic comparisons supply missing bed and optics and survive slider edits", () =>
{
    for (const mode of ["sparse", "full"])
    {
        assert.equal(readWater(`aquatic:${mode}`).aquatic, mode);
        const water = readWater(`water:001,aquatic:${mode}`);
        assert.equal(water.bed, "shelf");
        assert.equal(water.shallows, "alpha");
        water.wind = 0.6;
        water.clarity = 1.4;
        assert.deepEqual(readWater(waterSearch(water)), water);
    }
    assert.deepEqual(readWater("water:001,aquatic:unknown"), readWater("water:001"));
    assert.equal(waterSearch(readWater("aquatic:off")), "aquatic:off");
    assert.equal(waterSearch(readWater("water:001,bed:001,aquatic:full,shallows:opaque")), "water:001,shallows:opaque,bed:001,aquatic:full");
});

const terrain = createTerrain(1, "shelf");
const water = createWaterSampler(terrain);
const stones = [...shoreRocks(terrain, water), ...placeLakebed(terrain, [], terrain.height, water.fetch).stones];
const approach = namedViews(terrain).shore;

test("sparse plants repeat a subset of full colonies, rooted below the surface in their own zones", () =>
{
    const place = sparse => rootedPlants(terrain, water, terrain.height, stones, sparse);
    const roots = place(false);
    const sparse = place(true);
    assert.deepEqual(roots, place(false));
    assert.ok(sparse.length > 0 && sparse.length < roots.length / 2);
    const full = new Set(roots.map(r => r.x));
    assert.ok(sparse.every(r => full.has(r.x)));
    assert.deepEqual(new Set(roots.map(r => r.kind)), new Set(["shoreweed", "quillwort", "pondweed", "milfoil"]));
    for (const { x, y, z, kind, height } of roots)
    {
        assert.equal(y, terrain.height(x, z));
        assert.ok(height > 0 && height + y < water.meanLevel);
        assert.equal(-terrain.shore(x, z) < terrain.shelfWidth(x, z), kind === "shoreweed" || kind === "quillwort");
        assert.ok(stones.every(s => (x - s.x) ** 2 + (z - s.z) ** 2 > (s.radius + 0.045) ** 2));
    }
});

test("lily rafts need shelter and leave room for both kinds of flower", () =>
{
    const place = (sampler, sparse) => lilyPads(terrain.seed, sampler, approach, stones, sparse).pads;
    const pads = place(water, false);
    assert.deepEqual(place(water, false), pads);
    assert.deepEqual(place({ ...water, fetch: () => 50 }, false), []);
    assert.ok(place(water, true).length < pads.length);
    assert.deepEqual(new Set(pads.map(p => p.flower)), new Set(["white", "yellow", undefined]));
    for (const { x, z, radius } of pads)
    {
        const { depth } = water.sample(x, z);
        assert.ok(depth >= 0.38 && depth <= 1.25 && water.fetch(x, z) <= 12);
        assert.ok(stones.every(s => (x - s.x) ** 2 + (z - s.z) ** 2 > (s.radius + radius) ** 2));
    }
});
