import assert from "node:assert/strict";
import { test } from "node:test";

import { headings, ridgeTops } from "../src/far-forest.ts";

const degrees = slope => Math.atan(slope) * 180 / Math.PI;

test("the forest on the horizon follows from the seed", () =>
{
    assert.deepEqual(ridgeTops(1), ridgeTops(1));
    assert.notDeepEqual(ridgeTops(1), ridgeTops(2));
});

test("some ridge covers the horizon in every heading and none stands high in the sky", () =>
{
    for (const seed of [1, 2, 7])
    {
        const tops = ridgeTops(seed);
        for (let i = 0; i < headings; i++)
        {
            const highest = degrees(Math.max(...tops.subarray(i * 4, i * 4 + 4)));
            assert.ok(highest > 1.2 && highest < 9, `seed ${seed}, heading ${i}: ${highest}°`);
        }
    }
});

test("the ridges close around the compass", () =>
{
    const tops = ridgeTops(1);
    for (let r = 0; r < 4; r++)
    {
        const jump = Math.abs(degrees(tops[r]) - degrees(tops[(headings - 1) * 4 + r]));
        assert.ok(jump < 2, `ridge ${r} jumps by ${jump}°`);
    }
});
