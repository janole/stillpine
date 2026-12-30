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
            assert.deepEqual(at(x, z, 0), { clearing: 0, blue: false, rain: 1 });
        }
        assert.deepEqual(at(40, -640, 0), { clearing: 1, blue: false, rain: 0 });
        assert.ok(at(40, -800, 0).clearing < 0.1 && at(40, -800, 0).rain > 0.8);
        // Either way from the junction leads under a blue sky.
        for (const x of [-450, 530]) {assert.deepEqual(at(x, -800, 0), { clearing: 1, blue: true, rain: 0 });}
    }
});

test("the weather turns gradually at 50 km/h, everywhere", () =>
{
    for (const seed of seeds)
    {
        const at = weatherByPlace({ seed });
        let clear = 0;
        let blue = 0;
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
                    // The sky only chooses another sun while none shows.
                    if (there.blue !== here.blue) {assert.ok(Math.max(there.clearing, here.clearing) < 0.1);}
                    assert.ok(Math.abs(there.rain - here.rain) < 1 / 30, `${String(x)}, ${String(z)}`);
                }
                clear += here.clearing;
                blue += here.blue ? here.clearing : 0;
                count++;
            }
        }
        assert.ok(clear / count > 0.1 && clear / count < 0.5, String(clear / count));
        assert.ok(blue / clear > 0.25 && blue / clear < 0.75, String(blue / clear));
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
    sky.hold({ clearing: 1, blue: true, rain: 0 });
    sky.update(0, 0, 0);
    assert.equal(conditions.current().daylight.blue, true);
    sky.hold({ clearing: 0, rain: 0.5 });
    sky.update(0, 0, 0);
    assert.equal(weather.rain(), 0.4);
    assert.equal(conditions.current().daylight.cleared, 0);
    sky.hold(undefined);
    conditions.choose("overcast");
    sky.update(0, 0, 0);
    assert.equal(weather.rain(), 0.8);
});
