import assert from "node:assert/strict";
import { test } from "node:test";

import { createTerrain } from "../src/terrain.ts";
import { walkGround } from "../src/walk-ground.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

test("the mean water column follows each seeded bank from land to the deep floor", () =>
{
    for (const seed of [1, 2])
    {
        const terrain = createTerrain(seed);
        const water = createWaterSampler(terrain);
        const { x, z, radius } = terrain.home;
        // On this bearing the outline varies only with the seed.
        const bank = x + radius - terrain.shore(x + radius, z);
        for (const [offset, depth] of [[2, 0], [0, 0], [-1, 0.4], [-10, 3]])
        {
            const point = bank + offset;
            const column = water.sample(point, z);
            assert.equal(column.meanLevel, terrain.home.level);
            assert.equal(column.bed, terrain.height(point, z));
            assert.equal(column.bankDistance, water.bankDistance(point, z));
            assert.ok(Math.abs(column.bankDistance - offset) < 1e-10);
            assert.ok(Math.abs(column.depth - depth) < 1e-10);
            assert.deepEqual(column.flow, [0, 0]);
            if (offset === 0) {assert.ok(Math.abs(column.bed - column.meanLevel) < 1e-10);}
            assert.equal(column.wet, offset < 0);
            if (offset >= 0) {assert.equal(column.depth, 0);}
        }
        assert.ok(walkGround(terrain).canStand(bank + 0.301, z));
        assert.ok(!walkGround(terrain).canStand(bank + 0.299, z));
    }
});

test("shading ripples leave floating contacts level through time and replay", () =>
{
    const terrain = createTerrain(1);
    const water = createWaterSampler(terrain);
    const { x, z } = terrain.home;
    for (const time of [0, 1.25, 30, 0])
    {
        assert.deepEqual(water.surface(x, z, time), { height: terrain.home.level, normal: [0, 1, 0] });
    }
});
