import assert from "node:assert/strict";
import { test } from "node:test";

import { gravelPixels } from "../src/gravel.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { bankExposure, placeLakebed, shorePebbles } from "../src/lakebed-placement.ts";
import { windFetch } from "../src/shoaling.ts";
import { createTerrain } from "../src/terrain.ts";
import { lakeSightlines, placeTrees } from "../src/tree-placement.ts";
import { readWater, waterSearch } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

test("the shelf persists across slider edits and the original lake keeps the ramp", () =>
{
    const options = readWater("water:001,bed:shelf");
    options.wind = 0.6;
    assert.equal(waterSearch(options), "water:001,bed:shelf,wind:0.6");
    assert.equal(readWater(null).bed, "shelf");
    assert.equal(readWater("water:001").bed, undefined);
    assert.deepEqual(readWater("water:001,bed:unknown"), readWater("water:001"));
});

test("seeded shelves keep the bank and descend to a deep floor around the basin", () =>
{
    for (const seed of [1, 2])
    {
        const original = createTerrain(seed);
        const terrain = createTerrain(seed, "shelf");
        const { home: lake, shore, shelfWidth } = terrain;
        const { sample } = createWaterSampler(terrain);
        const widths = [];
        for (let i = 0; i < 128; i++)
        {
            const dx = Math.cos(i * Math.PI / 64);
            const dz = Math.sin(i * Math.PI / 64);
            const radius = lake.radius - shore(lake.x + dx * lake.radius, lake.z + dz * lake.radius);
            const at = d => [lake.x + dx * (radius - d), lake.z + dz * (radius - d)];
            const width = shelfWidth(...at(0));
            widths.push(width);
            assert.ok(width >= 4 && width <= 10);
            assert.equal(sample(...at(0)).wet, false);
            for (const d of [-3, -0.3, 0.5]) {assert.equal(terrain.height(...at(d)), original.height(...at(d)));}
            const depth = d => sample(...at(d)).depth;
            assert.ok(Math.abs(depth(0.75) - 0.3) < 1e-10);
            assert.ok(depth(2) > 0.3 && depth(2) < 1.1);
            assert.ok(Math.abs(depth(width) - 1.1) < 1e-10);
            assert.ok(depth(width + 5.5) > 3.5);
            assert.ok(depth(width + 11) >= 6 && depth(width + 11) <= 10);
        }
        assert.ok(Math.max(...widths) - Math.min(...widths) > 3);
        const middle = sample(lake.x, lake.z);
        assert.ok(middle.depth >= 6 && middle.depth <= 10);
    }
});

test("stones and bank timber repeat and meet the submerged triangles", () =>
{
    const terrain = createTerrain(1, "shelf");
    const { meshHeight } = groundGrid(terrain);
    const trees = placeTrees(terrain, [], lakeSightlines(terrain));
    const fetch = windFetch(terrain.home);
    const place = () => placeLakebed(terrain, trees, meshHeight, { lake: terrain.home, fetch });
    const { stones, logs } = place();
    assert.deepEqual(place(), { stones, logs });
    assert.ok(stones.some(s => s.radius > 0.4));
    assert.ok(logs.length > 0);
    for (const { x, y, z, radius } of stones)
    {
        assert.equal(y, meshHeight(x, z));
        assert.ok(y + radius < terrain.home.level);
    }
    for (const { start, end, radius } of logs)
    {
        for (const { x, y, z } of [start, end])
        {
            assert.equal(y, meshHeight(x, z));
            assert.ok(y + 2 * radius < terrain.home.level);
        }
    }
});

test("shore chips keep the gravel brightness and slopes and pack relief in place of tint", () =>
{
    const road = gravelPixels(1, 64);
    const shore = gravelPixels(1, 64, "height");
    const channels = (_, i) => i % 4 !== 3;
    assert.deepEqual(shore.filter(channels), road.filter(channels));
    const heights = shore.filter((_, i) => i % 4 === 3);
    assert.ok(heights.includes(0));
    assert.ok(Math.max(...heights) > 200);
});

test("dry deposits inherit the exposure of the first metre offshore", () =>
{
    const terrain = createTerrain(1, "shelf");
    const { home: lake, shore } = terrain;
    const fetch = windFetch(terrain.home);
    const exposures = [];
    for (let i = 0; i < 32; i++)
    {
        const dx = Math.cos(i * Math.PI / 16);
        const dz = Math.sin(i * Math.PI / 16);
        const r = lake.radius - shore(lake.x + dx * lake.radius, lake.z + dz * lake.radius);
        const at = d => [lake.x + dx * (r + d), lake.z + dz * (r + d)];
        const open = Math.min(1, fetch(...at(-1)) / lake.radius);
        exposures.push(open);
        for (const d of [-0.5, 0, 1.8])
        {
            assert.ok(Math.abs(bankExposure({ lake, fetch }, ...at(d), d) - open) < 1e-8);
        }
    }
    assert.ok(Math.max(...exposures) > 0.9 && Math.min(...exposures) < 0.1);
});

test("pebbles stay embedded across the waterline and off the causeway on both profiles", () =>
{
    for (const bed of ["001", "shelf"])
    {
        const terrain = createTerrain(1, bed);
        const water = createWaterSampler(terrain);
        const { meshHeight } = groundGrid(terrain);
        const place = () => shorePebbles(terrain, water, meshHeight);
        const pebbles = place();
        assert.deepEqual(place(), pebbles);
        assert.ok(pebbles.length < 2000);
        const depths = [];
        for (const { x, y, z, radius } of pebbles)
        {
            const ground = meshHeight(x, z);
            assert.ok(y < ground && y + 0.3 * radius > ground);
            assert.ok(terrain.roadAt(x, z).edge > radius);
            depths.push(terrain.home.level - ground);
        }
        assert.ok(depths.some(d => d < -0.1));
        assert.ok(depths.some(d => Math.abs(d) < 0.02));
        assert.ok(depths.some(d => d > 0.3));
        assert.ok(Math.max(...depths) < 0.75);
    }
});
