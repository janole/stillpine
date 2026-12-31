import assert from "node:assert/strict";
import { test } from "node:test";

import { createWeather } from "../src/precipitation.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { driftParts, flakeCount, mostFlakes, snowBox, snowCycle, snowFlakes } from "../src/snow-motion.ts";

// Snow shares the rain's selector and follows from the seed, the scene time and the address alone.

test("links carry the snow and leave puddles to the rain", () =>
{
    for (const search of ["?precipitation=snow", "?precipitation=snow:0.3", "?precipitation=snow&puddles=off"])
    {
        assert.equal(viewSearch(search, readSettings(search)), search);
    }
    const settings = readSettings("?precipitation=snow");
    assert.deepEqual(settings.precipitation, { kind: "snow", intensity: 0.6 });
    assert.equal(settings.puddles, true, "wanted with the next rain, as on a dry page");
});

test("only one kind falls at a time, and snow soaks nothing", () =>
{
    const weather = createWeather({ kind: "rain", intensity: 0.8 });
    const heard = [];
    weather.watch(() => { heard.push([weather.rain(), weather.snow(), weather.soaking()]); });
    weather.choose({ kind: "snow", intensity: 0.8 });
    weather.vary(0.5);
    weather.choose({ kind: "off", intensity: 0.8 });
    assert.deepEqual(heard, [[0.8, 0, 0.8], [0, 0.8, 0], [0, 0.4, 0], [0, 0, 0]]);
});

test("flakes follow from the seed and repeat after a cycle", () =>
{
    const { places, looks } = snowFlakes(1);
    assert.deepEqual(snowFlakes(1), { places, looks });
    assert.notDeepEqual(snowFlakes(2).places, places);
    const speeds = new Set();
    for (let i = 0; i < mostFlakes; i++)
    {
        const boxes = places[i * 4 + 3];
        const [size, follows, own, flutters] = looks.subarray(i * 4, i * 4 + 4);
        const speed = boxes * snowBox.height / snowCycle;
        speeds.add(boxes);
        assert.ok([boxes, follows, flutters].every(Number.isInteger));
        assert.ok(speed > 0.55 && speed < 1.55);
        assert.ok(size >= 0 && size <= 1 && own >= 0 && own < 1);
        assert.ok(follows >= driftParts / 2 && follows <= driftParts * 1.5);
    }
    assert.ok(speeds.size > 20, "many speeds");
    assert.equal(flakeCount(0), 0);
    assert.equal(flakeCount(1), mostFlakes);
    assert.ok(flakeCount(0.05) > 500 && flakeCount(0.05) < 0.06 * mostFlakes);
});
