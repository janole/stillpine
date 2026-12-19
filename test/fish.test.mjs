import assert from "node:assert/strict";
import { test } from "node:test";

import { createDisturbances, prescribeDisturbances } from "../src/disturbances.ts";
import { namedViews } from "../src/route.ts";
import { createShoals } from "../src/shoals.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater, waterSearch } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

function inlet(seed = 1, bed = "shelf")
{
    const terrain = createTerrain(seed, bed);
    const water = createWaterSampler(terrain);
    const shore = namedViews(terrain).shore;
    const edge = { x: shore.x - 0.67 * Math.sin(shore.yaw), z: shore.z - 0.67 * Math.cos(shore.yaw) };
    return { shore, edge, water, ...createShoals(seed, shore, water) };
}

test("fish select only missing shelf and transmission settings and survive live edits", () =>
{
    const water = readWater("water:001,fish:on");
    assert.equal(water.bed, "shelf");
    assert.equal(water.shallows, "alpha");
    water.wind = 0.3;
    water.clarity = 1.4;
    assert.deepEqual(readWater(waterSearch(water)), water);
    assert.equal(readWater(null).fish, "on");
    assert.deepEqual(readWater("water:001,fish:unknown"), readWater("water:001"));
    assert.equal(waterSearch(readWater("fish:off")), "fish:off");
    assert.equal(readWater("water:001,fish:on,shallows:opaque").shallows, "opaque");
    assert.equal(readWater("water:001,bed:001,fish:on").bed, "001");
});

test("shoals stay in the water column during flight and recovery on either bed", () =>
{
    for (const bed of ["shelf", "001"])
    {
        for (const seed of [1, 2, 4])
        {
            const { update, water, count, shore, edge } = inlet(seed, bed);
            assert.ok(count >= 15 && count <= 60);
            for (let i = 0; i < 160; i++)
            {
                const fish = update(i / 10, i < 20 ? shore : edge);
                assert.equal(fish.length, count);
                for (const f of fish)
                {
                    const { bed, meanLevel } = water.sample(f.x, f.z);
                    assert.ok(f.y > bed + f.length * 0.14 && f.y < meanLevel);
                }
            }
        }
    }
});

test("a step to the edge scatters nearby fish once and they return even if the walker stays", () =>
{
    const { shore, edge, update } = inlet();
    const distance = fish => fish.slice(0, 10).reduce((sum, f) => sum + Math.hypot(f.x - edge.x, f.z - edge.z), 0) / 10;
    const before = distance(update(2, shore));
    const burst = distance(update(3, edge));
    assert.ok(burst > before + 0.75);
    assert.ok(distance(update(8, edge)) < before + 0.25);
    const returned = distance(update(9, shore));
    assert.ok(distance(update(10, edge)) > returned + 0.5);
});

test("one surfacing fish emits one ring across pause, seek and replay alongside test wakes", () =>
{
    const { shore, water, update } = inlet();
    const events = createDisturbances(water.sample);
    water.disturbances = events;
    prescribeDisturbances(events, shore, true);
    const [leader] = update(1, shore);
    assert.ok(leader.y + leader.length * 0.135 > water.meanLevel);
    const contact = [leader.x, leader.z];
    const snapshot = structuredClone(update(1.5, shore));
    const packets = events.at(1.5);
    assert.equal(packets.length, 4);
    assert.deepEqual([packets.at(-1).x, packets.at(-1).z], contact);
    assert.deepEqual(update(1.5, shore), snapshot);
    assert.deepEqual(events.at(1.5), packets);
    update(6, shore);
    assert.deepEqual(events.at(6), []);
    update(45, shore);
    update(0, shore);
    assert.equal(events.at(1.5).length, 3);
    assert.deepEqual(update(1.5, shore), snapshot);
    assert.deepEqual(events.at(1.5), packets);
});
