import assert from "node:assert/strict";
import { test } from "node:test";

import { createDisturbances, prescribeDisturbances } from "../src/disturbances.ts";
import { createFoam, foamCapacity, rockWash } from "../src/foam.ts";
import { shoreRocks } from "../src/lakebed-placement.ts";
import { namedViews } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater, waterSearch } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

const patch = (x, z) => ({ wet: x > 0 && x < 3 && Math.abs(z) < 2, flow: [0.25, -0.5] });
const drop = { x: 1, z: 0, start: 0, radius: 0.2, strength: 0.32 };

function at(foam, time, wind = 0)
{
    const points = [];
    foam.update(time, wind, point => points.push(point));
    return points;
}

test("a release spreads, drifts with the patch and decays independently of its source", () =>
{
    const events = createDisturbances(patch);
    events.add({ ...drop, motion: { speed: 1, direction: [1, 0] } });
    const foam = createFoam(true, patch, events);
    const first = at(foam, 0.2).at(-1);
    const later = at(foam, 1.2).at(-1);
    assert.ok(Math.abs(later.x - first.x - 0.25) < 1e-10);
    assert.ok(Math.abs(later.z - first.z + 0.5) < 1e-10);
    assert.ok(later.radius > first.radius && later.strength < first.strength);
    assert.ok(at(foam, 2.5).length > 0);
    assert.deepEqual(at(foam, 4), []);
    const local = createFoam(false, patch, events);
    assert.equal(local.bytes, 0);
    assert.ok(at(local, 1).length > 0);
    assert.deepEqual(at(local, 2.5), []);
});

test("wet clipping, weak events and the history limit", () =>
{
    const events = createDisturbances(patch);
    const foam = createFoam(true, patch, events);
    events.add({ ...drop, strength: 0.05 });
    assert.deepEqual(at(foam, 1), []);
    events.add({ ...drop, x: 2.85 });
    assert.ok(at(foam, 0.3).length > 0);
    assert.deepEqual(at(foam, 1), []);
    for (let i = 0; i < 16; i++) {events.add(drop);}
    assert.equal(at(foam, 0.9).length, foamCapacity);
    assert.equal(foam.bytes, foamCapacity * 7 * Float64Array.BYTES_PER_ELEMENT);
});

test("the shore probe replays across pause, frame rates and jumps", () =>
{
    const terrain = createTerrain(1);
    const water = createWaterSampler(terrain, readWater("water:001,disturbances:wakes"));
    prescribeDisturbances(water.disturbances, namedViews(terrain).shore, true);
    const foam = createFoam(true, water.sample, water.disturbances);
    for (let i = 0; i < 90; i++) {at(foam, i / 60);}
    const wake = at(foam, 1.5);
    assert.ok(wake.length > 10);
    assert.deepEqual(at(foam, 1.5), wake);
    assert.deepEqual(at(foam, 20), []);
    assert.deepEqual(at(foam, 1.5), wake);
    assert.deepEqual(at(foam, 0), []);
});

test("only exposed rocks in strong wind produce wash and the bank clears again", () =>
{
    const terrain = createTerrain(1);
    const water = createWaterSampler(terrain);
    const wash = rockWash(shoreRocks(terrain, water), water);
    const foam = createFoam(true, water.sample, undefined, wash);
    assert.deepEqual(at(foam, 1, 1), []);
    const points = at(foam, 1.2, 1.5);
    assert.ok(points.length > 0 && points.every(({ x, z }) => water.sample(x, z).wet));
    for (let i = 13; i < 35; i++) {at(foam, i / 10);}
    assert.deepEqual(at(foam, 3.5), []);
});

test("foam is off in the recommended lake and its comparisons survive shared links", () =>
{
    for (const mode of ["off", "local", "history"])
    {
        const query = `water:001,disturbances:wakes,foam:${mode},wind:0`;
        assert.equal(waterSearch(readWater(query)), query);
    }
    for (const value of [null, "foam:bad"]) {assert.equal(readWater(value).foam, "off");}
    assert.equal(readWater("water:001").foam, undefined);
});
