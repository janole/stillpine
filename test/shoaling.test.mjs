import assert from "node:assert/strict";
import { test } from "node:test";

import { breeze } from "../src/breeze.ts";
import { namedViews } from "../src/route.ts";
import { bendWeight, shelf, windFetch } from "../src/shoaling.ts";
import { windHeading } from "../src/spectrum.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

test("fetch ends at the first headland and swaps sides when the breeze reverses", () =>
{
    const fetch = windFetch({
        lake: { x: 0, z: 0, radius: 10 },
        shore: (x, z) => Math.max(Math.hypot(x, z) - 10, 1 - Math.abs(x)),
    });
    assert.ok(Math.abs(fetch(3, 0, 0) - 2) <= 0.25);
    assert.ok(Math.abs(fetch(3, 0, Math.PI) - 7) <= 0.25);
    assert.ok(Math.abs(fetch(-3, 0, Math.PI) - 2) <= 0.25);
    assert.equal(fetch(0, 0, 0), 0);
    assert.equal(fetch(-40, 0, 0), 0);
});

test("only long crests crowd together on the shelf and growth ends at the bank", () =>
{
    assert.deepEqual(shelf(3), { advance: 0, gain: 1 });
    assert.equal(shelf(0).gain, 0);
    assert.ok(shelf(0.6).gain > 1);
    assert.equal(bendWeight(2 * Math.PI / 0.14), 0);
    assert.ok(bendWeight(2 * Math.PI / 2.6) > bendWeight(2 * Math.PI / 0.3));
    for (let i = 1; i <= 130; i++)
    {
        const a = shelf((i - 1) / 100);
        const b = shelf(i / 100);
        assert.ok(a.advance >= b.advance && a.advance - b.advance < 0.007);
        assert.ok(b.gain >= 0 && b.gain <= 1.18);
    }
});

const terrain = createTerrain(1);
const { x, z, yaw } = namedViews(terrain).shore;
const px = x - 3 * Math.sin(yaw);
const pz = z - 3 * Math.cos(yaw);

function probe(grid)
{
    const { uv, shoreField } = grid.geometry.attributes;
    for (let i = 0; i < uv.count; i++)
    {
        if (Math.hypot(uv.getX(i) - px, uv.getY(i) - pz) < 0.04)
        {
            return [shoreField.getX(i), shoreField.getY(i), shoreField.getZ(i), shoreField.getW(i)];
        }
    }
    assert.fail("missing shelf vertex");
}

test("a wind turn refreshes exposure at frozen time without moving the phase field", () =>
{
    const water = createWaterSampler(createTerrain(1, "shelf"), readWater("water:001,waves:spectrum,shore:shoal,displacement:mesh"));
    const { grid } = water;
    const heading = windHeading();
    assert.ok(water.fetch(px, pz) < 3);
    assert.ok(water.fetch(px, pz, heading + Math.PI) > 85);
    grid.update(0.5);
    const [gain, ...phase] = probe(grid);
    const initial = grid.geometry.attributes.position.array.slice();
    const original = { ...breeze };
    try
    {
        breeze.x *= -1;
        breeze.z *= -1;
        grid.update(0.5);
        const [exposed, ...reversed] = probe(grid);
        assert.ok(exposed > 4 * gain);
        assert.deepEqual(phase, reversed);
    }
    finally
    {
        Object.assign(breeze, original);
    }
    grid.update(0.5);
    assert.deepEqual(grid.geometry.attributes.position.array, initial);
});

test("the bed profile controls travel independently of distance and fetch", () =>
{
    const shallow = { ...terrain, height: (a, b) => (terrain.waterLevel + terrain.height(a, b)) / 2 };
    const grid = (basin, shore) => createWaterSampler(basin, readWater(`water:001,displacement:mesh,shore:${shore}`)).grid;
    assert.equal(grid(terrain, "fade").geometry.attributes.shoreField, undefined);
    assert.deepEqual(probe(grid(terrain, "fetch")), probe(grid(shallow, "fetch")));
    const [, advance, gx, gz] = probe(grid(terrain, "shoal"));
    assert.ok(advance > 0 && Math.hypot(gx, gz) > 0);
    assert.ok(probe(grid(shallow, "shoal"))[1] > advance);
    assert.ok(probe(grid(createTerrain(1, "shelf"), "shoal"))[1] > advance);
});
