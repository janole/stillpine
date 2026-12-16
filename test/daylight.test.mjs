import assert from "node:assert/strict";
import { test } from "node:test";

import { snapToTexels, sunDirection, sunElevation } from "../src/daylight.ts";
import { activeLayers } from "../src/layer.ts";

// The sun stands where the shadows were tuned for, the shadow box moves only in whole texels, and
// the layer switches leave in exactly the layers asked for.

const texel = 0.04;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

test("the sun is a unit vector about 40° up", () =>
{
    assert.ok(Math.abs(Math.hypot(...sunDirection) - 1) < 1e-12);
    assert.ok(sunElevation() > 35 && sunElevation() < 45, `elevation ${String(sunElevation())}`);
});

test("snapping keeps the distance along the sun and moves less than a texel across it", () =>
{
    for (const point of [[0, 1.65, 0], [12.3, 4.1, -27.9], [-80.01, 0.5, 33.333]])
    {
        const snapped = snapToTexels(point, texel);
        const offset = sub(snapped, point);
        assert.ok(Math.abs(dot(offset, sunDirection)) < 1e-9);
        assert.ok(Math.hypot(...offset) <= texel * Math.SQRT1_2 + 1e-9);
    }
});

test("small steps keep the snapped centre, and it only ever moves by whole texels", () =>
{
    const start = snapToTexels([3, 2, -5], texel);
    const nudged = snapToTexels([start[0] + texel * 0.1, start[1], start[2] - texel * 0.1], texel);
    const shift = sub(nudged, start);
    // Only the distance along the sun follows the nudge; across it the centre stays put.
    assert.ok(Math.hypot(...sub(shift, sunDirection.map(v => v * dot(shift, sunDirection)))) < 1e-9);
    for (let step = 0; step < 200; step++)
    {
        const moved = snapToTexels([3 + step * 0.013, 2, -5 - step * 0.007], texel);
        const across = sub(sub(moved, start), sunDirection.map(v => v * dot(sub(moved, start), sunDirection)));
        const right = [sunDirection[2], 0, -sunDirection[0]].map(v => v / Math.hypot(sunDirection[0], sunDirection[2]));
        const texelsRight = dot(across, right) / texel;
        assert.ok(Math.abs(texelsRight - Math.round(texelsRight)) < 1e-6, `step ${String(step)}: ${String(texelsRight)} texels`);
    }
});

test("off leaves layers out and on adds opt-in ones, in listed order", () =>
{
    const layers = [{ name: "light" }, { name: "ground" }, { name: "probes", optIn: true }, { name: "lake" }];
    const names = settings => activeLayers(layers, settings).map(layer => layer.name);
    assert.deepEqual(names({ on: [], off: [] }), ["light", "ground", "lake"]);
    assert.deepEqual(names({ on: ["probes"], off: ["ground"] }), ["light", "probes", "lake"]);
    assert.deepEqual(names({ on: ["probes"], off: ["probes"] }), ["light", "ground", "lake"]);
});
