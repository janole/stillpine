import assert from "node:assert/strict";
import { test } from "node:test";

import { createConditions } from "../src/conditions.ts";
import { stretchLength, stretchPoint } from "../src/dense-stretch.ts";
import { createWeather } from "../src/precipitation.ts";
import { createTerrain } from "../src/terrain.ts";
import { driveWeather, weatherByPlace } from "../src/weather-state.ts";

// The north road goes from rain into sun and back, and no place changes the weather abruptly.

const seeds = [1, 2, 7];

test("the dense stretch stays dark, the sun breaks through behind it and the rain returns", () =>
{
    for (const seed of seeds)
    {
        const terrain = createTerrain(seed);
        const at = weatherByPlace(terrain);
        for (let u = 0; u < stretchLength - 45; u += 5)
        {
            const { x, z } = stretchPoint(terrain, u);
            assert.deepEqual(at(x, z, 0), { clearing: 0, rain: 1 });
        }
        assert.deepEqual(at(40, -640, 0), { clearing: 1, rain: 0 });
        assert.ok(at(40, -800, 0).clearing < 0.1 && at(40, -800, 0).rain > 0.8);
    }
});

test("the weather turns gradually at 50 km/h, everywhere", () =>
{
    for (const seed of seeds)
    {
        const at = weatherByPlace({ seed });
        let clear = 0;
        let count = 0;
        for (let x = -840; x <= 840; x += 12)
        {
            for (let z = -840; z <= 840; z += 12)
            {
                const here = at(x, z, 0);
                for (const there of [at(x + 1, z, 0), at(x, z + 1, 0)])
                {
                    // At the steepest, a quarter of the way in a second.
                    assert.ok(Math.abs(there.clearing - here.clearing) < 1 / 60, `${String(x)}, ${String(z)}`);
                    assert.ok(Math.abs(there.rain - here.rain) < 1 / 30, `${String(x)}, ${String(z)}`);
                }
                clear += here.clearing;
                count++;
            }
        }
        assert.ok(clear / count > 0.1 && clear / count < 0.5, String(clear / count));
    }
});

test("only the changing light follows the state, and the ground stays wet in a dry gap", () =>
{
    const conditions = createConditions("rainy", () => ({}));
    const weather = createWeather({ kind: "rain", intensity: 0.8 });
    const sky = driveWeather(conditions, weather, () => ({ clearing: 1, rain: 0 }));
    sky.update(0, 0, 0);
    assert.equal(weather.rain(), 0.8);
    conditions.choose("changing");
    sky.update(0, 0, 0);
    assert.equal(weather.rain(), 0);
    assert.equal(weather.soaking(), 0.4);
    assert.equal(conditions.current().daylight.cleared, 1);
    sky.hold({ clearing: 0, rain: 0.5 });
    sky.update(0, 0, 0);
    assert.equal(weather.rain(), 0.4);
    assert.equal(conditions.current().daylight.cleared, 0);
    sky.hold(undefined);
    conditions.choose("overcast");
    sky.update(0, 0, 0);
    assert.equal(weather.rain(), 0.8);
});
