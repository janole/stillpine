import assert from "node:assert/strict";
import { test } from "node:test";

import { patchPixels, patchSize, reliefPixels, reliefSize } from "../src/ground-cover.ts";
import { createNoise2 } from "../src/noise.ts";
import { patchNoise } from "../src/plant-placement.ts";

test("the relief tile repeats, averages out and has no seam", () =>
{
    const pixels = reliefPixels(1);
    assert.deepEqual(pixels, reliefPixels(1));
    assert.notDeepEqual(pixels, reliefPixels(2));
    const texels = pixels.length / 4;
    // A mean off the middle would tint the far ground, or tilt all of it one way.
    for (const channel of [0, 1, 2])
    {
        let sum = 0;
        for (let k = 0; k < texels; k++) {sum += pixels[4 * k + channel];}
        assert.ok(Math.abs(sum / texels - 127.5) < 1, `channel ${channel}`);
    }
    const step = (from, to) =>
    {
        let sum = 0;
        for (let j = 0; j < reliefSize; j++) {sum += Math.abs(pixels[4 * (from + j * reliefSize)] - pixels[4 * (to + j * reliefSize)]);}
        return sum / reliefSize;
    };
    assert.ok(step(reliefSize - 1, 0) < 1.5 * step(200, 201));
});

test("the ground's patches lie where the plants grow, also beyond the tile's edge", () =>
{
    const seed = 1;
    const pixels = patchPixels(seed);
    // Reads the tile between its texels, as the shader does.
    const read = (u, v, channel) =>
    {
        const [x, y] = [u * patchSize - 0.5, v * patchSize - 0.5];
        const [i, j] = [Math.floor(x), Math.floor(y)];
        const wrap = a => (a % patchSize + patchSize) % patchSize;
        const at = (a, b) => pixels[4 * (wrap(a) + wrap(b) * patchSize) + channel];
        const row = b => at(i, b) * (i + 1 - x) + at(i + 1, b) * (x - i);
        return (row(j) * (j + 1 - y) + row(j + 1) * (y - j)) / 127.5 - 1;
    };
    for (const [channel, kind] of ["heather", "lingonberry", "bracken"].entries())
    {
        const { salt, size } = patchNoise[kind];
        const noise = createNoise2(seed + salt);
        let [apart, spread, count] = [0, 0, 0];
        for (let x = -2100; x < 2100; x += 41.3)
        {
            for (let z = -2100; z < 2100; z += 43.7)
            {
                const planted = noise(x / size, z / size);
                apart += (read(x / (256 * size), z / (256 * size), channel) - planted) ** 2;
                spread += planted ** 2;
                count++;
            }
        }
        assert.ok(Math.sqrt(apart / count) < 0.25 * Math.sqrt(spread / count), kind);
    }
});
