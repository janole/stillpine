import assert from "node:assert/strict";
import { test } from "node:test";

import { DataUtils } from "three/webgpu";

import { groundGrid } from "../src/ground-grid.ts";
import { bedDepths } from "../src/lake-data.ts";
import { createTerrain } from "../src/terrain.ts";

test("the optical grid follows the rendered shelf across the bank and into deep water", () =>
{
    const terrain = createTerrain(1, "shelf");
    const { meshHeight } = groundGrid(terrain);
    const { x, z } = terrain.home;
    const { data, size, perMetre } = bedDepths(terrain.home, meshHeight);
    const centre = (size - 1) / 2;
    for (const [dx, dz] of [[0, 0], [3, -45.25], [-42.5, 6], [55, 10]])
    {
        const sample = data[(centre + perMetre * dz) * size + centre + perMetre * dx];
        const expected = terrain.home.level - meshHeight(x + dx, z + dz);
        assert.ok(Math.abs(DataUtils.fromHalfFloat(sample) - expected) < 0.01);
    }
});
