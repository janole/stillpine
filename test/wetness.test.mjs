import assert from "node:assert/strict";
import { test } from "node:test";

import { readSettings } from "../src/settings.ts";
import { shelterField } from "../src/shelter.ts";
import { createTerrain } from "../src/terrain.ts";
import { createWetness, soakedBy } from "../src/wetness.ts";
import { buildTile, span, tileAt } from "../src/world-tile.ts";

// The ground keeps its water apart from the rain, and the crowns keep some of it off.

test("rain soaks the ground within a minute and it dries slowly, whatever the frame rate", () =>
{
    const wetness = createWetness(0);
    assert.equal(wetness.level(), 0);
    for (let i = 0; i < 600; i++) {wetness.advance(0.1, 1);}
    assert.ok(wetness.level() > 0.95, "a downpour soaks it in a minute");
    const coarse = createWetness(0);
    for (let i = 0; i < 60; i++) {coarse.advance(1, 1);}
    assert.ok(Math.abs(coarse.level() - wetness.level()) < 1e-9);

    wetness.advance(30, 0);
    assert.ok(wetness.level() > 0.8, "the road stays wet after the rain");
    wetness.advance(300, 0);
    assert.equal(wetness.level(), 0);
});

test("a lighter rain lets a soaked ground dry to its own level, and stopping is not a reset", () =>
{
    const wetness = createWetness(1);
    assert.equal(wetness.level(), 1);
    wetness.advance(1000, 0.2);
    assert.equal(wetness.level(), soakedBy(0.2));
    assert.ok(soakedBy(0.05) > 0.35 && soakedBy(0.05) < soakedBy(0.5));
    wetness.advance(1, 0);
    assert.ok(wetness.level() > 0.5);
    wetness.settle(0);
    assert.equal(wetness.level(), 0);
});

test("a held level ignores the weather until it is let go", () =>
{
    const wetness = createWetness(1, readSettings("?wetness=0.4").wetness);
    wetness.advance(60, 1);
    wetness.settle(0);
    assert.equal(wetness.level(), 0.4);
    wetness.hold(undefined);
    assert.equal(wetness.level(), 0.4);
    wetness.advance(400, 0);
    assert.equal(wetness.level(), 0);
    assert.equal(readSettings("?wetness=7").wetness, 1);
    assert.equal(readSettings("?wetness=wet").wetness, undefined);
});

test("crowns shelter the ground beneath them, across the edge of a tile too", () =>
{
    const pine = { x: 9.5, z: 5, radius: 0.24, young: false, kind: "pine" };
    const shelter = shelterField(10, { x: 0, z: 0, radius: 10 }, x => x > 0 && x < 10 ? [pine] : [], () => []);
    assert.equal(shelter(2, 5), 0);
    assert.ok(shelter(9.5, 5) > 0.8);
    assert.ok(Math.abs(shelter(9.999, 5) - shelter(10.001, 5)) < 0.01);
    assert.ok(shelter(11, 5) > 0.3);
});

test("neighbouring tiles agree on lanes and shelter along their seam", () =>
{
    const terrain = createTerrain(1, "shelf");
    const tile = tileAt(terrain, 57, -230);
    const tiles = [tile, tileAt(terrain, 57, -230 - span)].map(at => buildTile(terrain, at));
    const [a, b] = tiles.map(({ grid }) =>
    {
        const found = new Map();
        for (let k = 0; k < grid.positions.length / 3; k++)
        {
            found.set(`${grid.positions[k * 3].toFixed(3)},${grid.positions[k * 3 + 2].toFixed(3)}`, [...grid.lanes.slice(k * 3, k * 3 + 3)]);
        }
        return found;
    });
    const shared = [...a.keys()].filter(key => b.has(key));
    assert.ok(shared.length > 10, `${shared.length} shared points`);
    for (const key of shared) {assert.deepEqual(a.get(key), b.get(key));}
    assert.ok([...a.values()].some(([,, shelter]) => shelter > 0.5));
    assert.ok([...a.values()].every(([,, shelter]) => shelter >= 0 && shelter <= 1));
});
