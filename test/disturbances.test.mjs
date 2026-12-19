import assert from "node:assert/strict";
import { test } from "node:test";

import { createDisturbances, disturbanceCapacity, prescribeDisturbances } from "../src/disturbances.ts";
import { namedViews } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater, waterSearch } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

const drop = { x: 1, z: 2, start: 1, radius: 0.1, strength: 0.2 };
const column = x => ({ wet: x > 0, flow: [0.25, -0.5] });

test("rings drift, expand and damp on scene time, including pause and rewind", () =>
{
    const events = createDisturbances(column);
    events.add(drop);
    assert.deepEqual(events.at(0), []);
    const first = events.at(2);
    assert.deepEqual(events.at(2), first);
    assert.equal(first[0].x, 1.25);
    assert.equal(first[0].z, 1.5);
    const [later] = events.at(3);
    assert.ok(later.front > first[0].front);
    assert.ok(later.strength > 0 && later.strength < first[0].strength);
    assert.deepEqual(events.at(5), []);
    assert.deepEqual(events.at(2), first);
});

test("dry impulses take no slots and overflow evicts the oldest submission", () =>
{
    const events = createDisturbances(column);
    for (let x = 1; x <= disturbanceCapacity + 1; x++) {events.add({ ...drop, x });}
    events.add({ ...drop, x: -1 });
    const active = events.at(2);
    assert.equal(active.length, disturbanceCapacity);
    assert.equal(active[0].x, 2.25);
    assert.equal(active.at(-1).x, disturbanceCapacity + 1.25);
});

test("the moving head and trailing end drift together in a current", () =>
{
    const events = createDisturbances(column);
    events.add({ ...drop, motion: { direction: [0, -4], speed: 2 } });
    const [wake] = events.at(3);
    assert.equal(wake.x, 1.5);
    assert.equal(wake.z, -3);
    assert.equal(wake.trail, 4);
    assert.equal(wake.x - wake.ux * wake.trail, 1.5);
    assert.equal(wake.z - wake.uz * wake.trail, 1);
});

test("shore probes overlap, then settle even on a calm lake", () =>
{
    const terrain = createTerrain(1);
    for (const mode of ["rings", "wakes"])
    {
        const query = `water:001,disturbances:${mode},wind:0`;
        const settings = readWater(query);
        assert.equal(waterSearch(settings), query);
        const { disturbances } = createWaterSampler(terrain, settings);
        prescribeDisturbances(disturbances, namedViews(terrain).shore, mode === "wakes");
        const active = disturbances.at(1.5);
        assert.equal(active.length, mode === "wakes" ? 3 : 2);
        const [a, b] = active;
        assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < a.front + b.front);
        assert.equal(active.some(packet => packet.trail > 0), mode === "wakes");
        assert.deepEqual(disturbances.at(4.55), []);
    }
    for (const query of [null, "disturbances:off", "water:001,disturbances:unknown", "water:001"])
    {
        assert.equal(createWaterSampler(terrain, readWater(query)).disturbances, undefined);
    }
});
