import assert from "node:assert/strict";
import { test } from "node:test";

import { placeFloor } from "../src/floor-placement.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { namedViews } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { lakeSightlines, placeTrees } from "../src/tree-placement.ts";

const terrain = createTerrain(1);
const grid = groundGrid(terrain);
const views = Object.values(namedViews(terrain)).map(pose => ({ ...pose, radius: 2.5 }));
const trees = placeTrees(terrain, views, lakeSightlines(terrain));
const patches = placeFloor(terrain, trees, grid.meshHeight);

test("the seed repeats every clump, rotation and thinning distance", () =>
{
    assert.deepEqual(patches, placeFloor(createTerrain(1), trees, grid.meshHeight));
    const other = createTerrain(2);
    assert.notDeepEqual(patches[0], placeFloor(other, trees, groundGrid(other).meshHeight)[0]);
});

test("the verge has mixed cover that clears wheel tracks, trunks and water", () =>
{
    const verge = patches.filter(p => p.x > 2 && p.x < 5 && Math.abs(p.z + 12) < 2);
    assert.deepEqual(new Set(verge.map(p => p.kind)), new Set(["grass", "bilberry", "twig", "stone"]));
    const trunks = trees.filter(t => t.x > -32 && t.x < 62 && t.z > -78 && t.z < 32);
    for (const { x, y, z } of patches)
    {
        assert.equal(terrain.roadAt(x, z).track, 0);
        assert.ok(terrain.shore(x, z) > 0.6);
        assert.equal(y, grid.meshHeight(x, z));
        assert.ok(trunks.every(t => (t.x - x) ** 2 + (t.z - z) ** 2 > t.radius ** 2));
    }
});

test("ground contact matches triangle centres across fine, coarse and fan cells", () =>
{
    const { indices, positions, meshHeight } = grid;
    for (let i = 0; i < indices.length; i += 3)
    {
        const a = indices[i] * 3;
        const b = indices[i + 1] * 3;
        const c = indices[i + 2] * 3;
        const centre = axis => (positions[a + axis] + positions[b + axis] + positions[c + axis]) / 3;
        assert.ok(Math.abs(meshHeight(centre(0), centre(2)) - centre(1)) < 1e-8);
    }
});
