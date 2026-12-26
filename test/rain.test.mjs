import assert from "node:assert/strict";
import { test } from "node:test";

import { airflow } from "../src/breeze.ts";
import { createWeather } from "../src/precipitation.ts";
import { box, cycle, dropCount, eyeMotion, mostDrops, rainDrops } from "../src/rain-motion.ts";
import { readSettings, viewSearch } from "../src/settings.ts";

// Rain follows from the seed, the scene time and the address alone, so a copied link shows the same
// drops, and its intensity is there for other layers to read.

test("links start dry and carry the rain", () =>
{
    const settings = readSettings("?view=lake");
    assert.equal(settings.precipitation.kind, "off");
    assert.equal(viewSearch("?view=lake", settings), "?view=lake");
    for (const search of ["?precipitation=rain", "?precipitation=rain:0.3", "?light=rainy&precipitation=rain:1"])
    {
        assert.equal(viewSearch(search, readSettings(search)), search);
    }
    assert.deepEqual(readSettings("?precipitation=rain:7").precipitation, { kind: "rain", intensity: 1 });
    assert.deepEqual(readSettings("?precipitation=rain:x").precipitation, { kind: "rain", intensity: 0.6 });
    assert.equal(readSettings("?precipitation=frogs").precipitation.kind, "off");
});

test("readers hear of every change, and dry weather rains 0", () =>
{
    const weather = createWeather({ kind: "off", intensity: 0.6 });
    const heard = [];
    weather.watch(() => { heard.push(weather.rain()); });
    weather.choose({ kind: "rain", intensity: 0.6 });
    weather.choose({ kind: "rain", intensity: 0.6 });
    weather.choose({ kind: "rain", intensity: 0.2 });
    weather.choose({ kind: "off", intensity: 0.2 });
    assert.deepEqual(heard, [0, 0.6, 0.2, 0]);
});

test("drops follow from the seed and fall 3 to 9 m/s in whole boxes per cycle, finest first", () =>
{
    const drops = rainDrops(1);
    assert.deepEqual(drops, rainDrops(1));
    assert.notDeepEqual(drops, rainDrops(2));
    const speed = Array.from({ length: mostDrops }, (_, i) =>
    {
        const boxes = drops[i * 4 + 3];
        assert.ok(Number.isInteger(boxes));
        return boxes * box.height / cycle;
    });
    assert.ok(Math.min(...speed) >= 2.8 && Math.max(...speed) <= 9.2);
    const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
    assert.ok(mean(speed.slice(0, dropCount(0.2))) < 0.7 * mean(speed));
    assert.equal(dropCount(0), 0);
    assert.equal(dropCount(1), mostDrops);
    assert.ok(dropCount(0.05) > 500 && dropCount(0.05) < 0.03 * mostDrops);
});

test("the air's drift is the sum of its velocity, and it always blows downwind", () =>
{
    const step = 0.001;
    for (const time of [0, 3.7, 41, 3600])
    {
        const { velocity, drift } = airflow(time);
        const later = airflow(time + step);
        for (const axis of ["x", "z"])
        {
            assert.ok(velocity[axis] > 0.1);
            assert.ok(Math.abs((later.drift[axis] - drift[axis]) / step - velocity[axis]) < 0.01, `${axis} at ${time}`);
        }
    }
});

test("the eye's speed ignores jumps and holds while paused", () =>
{
    const motion = eyeMotion();
    assert.deepEqual(motion([0, 1, 0], 5, [0, 0, -9]), [0, 0, -9], "opened at the wheel");
    assert.deepEqual(motion([0, 1, 0], 5), [0, 0, -9], "paused");
    const [x] = motion([0.2, 1, 0], 5.02);
    assert.ok(Math.abs(x - 10) < 1e-6);
    assert.ok(Math.abs(motion([0.2, 1, 0], 5.02)[0] - 10) < 1e-6, "paused while moving");
    assert.deepEqual(motion([50, 1, 0], 5.04), [0, 0, 0], "a jump");
    assert.deepEqual(motion([51, 1, 0], 5.04), [0, 0, 0], "moved while paused");
});
