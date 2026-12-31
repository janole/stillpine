import assert from "node:assert/strict";
import { test } from "node:test";

import { cellCount, cellSize, createFeetMap, footReach, offsetSpan, slots, widest } from "../src/feet-map.ts";
import { moundShape } from "../src/mounds.ts";
import { createTerrain } from "../src/terrain.ts";
import { placeWalkTrees } from "../src/tree-placement.ts";

/** The feet a pixel of the ground reads at a place, as the shader does. */
function read(pixels, x, z)
{
    const [i, j] = [Math.floor(x / cellSize), Math.floor(z / cellSize)];
    const wrap = a => a - Math.floor(a / cellCount) * cellCount;
    const found = [];
    for (let slot = 0; slot < slots; slot++)
    {
        const [u, v, root, stone] = pixels.subarray(4 * (wrap(i) * slots + slot + wrap(j) * slots * cellCount)).subarray(0, 4);
        if (!root) {break;}
        const at = (cell, offset) => (cell + 0.5) * cellSize + (offset / 255 - 0.5) * offsetSpan;
        found.push({ x: at(i, u), z: at(j, v), radius: (root / 255) ** 2 * widest, stone: stone === 255 });
    }
    return found;
}

const beside = ({ x, z }, feet) => feet.find(foot => Math.hypot(foot.x - x, foot.z - z) < 0.03);

test("the ground finds every trunk of the walk from all around it", () =>
{
    const trees = placeWalkTrees(createTerrain(1)).map(({ x, z, radius }) => ({ x, z, radius, stone: false }));
    const map = createFeetMap();
    map.add(trees);
    const eye = { x: -20, z: 30 };
    assert.ok(map.update(eye.x, eye.z));
    const seen = trees.filter(({ x, z }) => Math.hypot(x - eye.x, z - eye.z) < 170);
    assert.ok(seen.length > 500);
    for (const tree of seen)
    {
        for (let turn = 0; turn < 8; turn++)
        {
            const out = 0.98 * footReach(tree);
            const found = beside(tree, read(map.pixels, tree.x + out * Math.cos(turn * Math.PI / 4), tree.z + out * Math.sin(turn * Math.PI / 4)));
            assert.ok(found && !found.stone);
            assert.ok(Math.abs(found.radius - tree.radius) < 0.005);
        }
    }
});

test("the square follows the eye and keeps out what only shares a wrapped cell", () =>
{
    const map = createFeetMap();
    const here = { x: 3, z: -5, radius: 0.2, stone: false };
    const far = { x: here.x + cellCount * cellSize, z: here.z, radius: 1.5, stone: true };
    const release = map.add([here]);
    map.add([far]);
    map.update(0, 0);
    assert.equal(read(map.pixels, here.x, here.z).length, 1);
    assert.ok(beside(here, read(map.pixels, here.x, here.z)));
    assert.equal(map.update(5, 5), false);
    assert.ok(map.update(far.x, far.z));
    assert.ok(beside(far, read(map.pixels, far.x, far.z)).stone);
    release();
    map.update(0, 0);
    assert.equal(read(map.pixels, here.x, here.z).length, 0);
});

test("a crowded cell keeps its widest stones, in any order of arrival", () =>
{
    const map = createFeetMap();
    const stones = Array.from({ length: slots + 3 }, (_, i) => ({ x: 1, z: 1, radius: 0.3 + 0.1 * (i * 5 % (slots + 3)), stone: true }));
    map.add(stones);
    map.update(0, 0);
    const kept = read(map.pixels, 1, 1).map(({ radius }) => Math.round(10 * radius));
    assert.deepEqual(kept, stones.map(({ radius }) => Math.round(10 * radius)).sort((a, b) => b - a).slice(0, slots));
    assert.ok(footReach({ radius: 1.78, stone: true }) + cellSize / 2 < offsetSpan / 2);
});

test("a mound rises around the trunk and ends in the ground", () =>
{
    const shape = moundShape(1);
    const { position, normal } = shape.attributes;
    let rim = 0;
    for (let i = 0; i < position.count; i++)
    {
        const out = Math.hypot(position.getX(i), position.getZ(i));
        assert.ok(normal.getY(i) > 0.3);
        if (out < 0.4) {assert.ok(position.getY(i) > 0.08);}
        if (position.getY(i) < -0.05) {rim++;}
        assert.ok(out < footReach({ radius: 0.24, stone: false }));
    }
    assert.equal(rim, 33);
});
