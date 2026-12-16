import assert from "node:assert/strict";
import { test } from "node:test";

import { gravelPixels, placeStones } from "../src/gravel.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { createTerrain } from "../src/terrain.ts";
import { eyeHeight, eyePosition } from "../src/walker.ts";

const terrain = createTerrain(1);
const grid = groundGrid(terrain);

test("the walker crosses two compressed tracks with intermittent damp pockets", () =>
{
    for (const side of [-1, 1])
    {
        const moisture = [];
        const edges = [];
        for (let along = 0; along <= 50; along += 0.25)
        {
            const point = terrain.roadPoint(along);
            const at = distance => ({
                x: point.x + Math.cos(point.yaw) * side * distance,
                z: point.z - Math.sin(point.yaw) * side * distance,
            });
            const pose = at(0.82);
            const [, y] = eyePosition(terrain, pose);
            const road = terrain.roadAt(pose.x, pose.z);
            assert.ok(road.track > 0.65 && road.growth < 0.02);
            assert.ok(y < point.y + eyeHeight - 0.035);
            assert.ok(Math.abs(y - eyeHeight - grid.roadHeight(pose.x, pose.z)) < 0.01);
            const edge = at(terrain.roadHalfWidth);
            const verge = terrain.roadAt(edge.x, edge.z);
            assert.ok(verge.growth > road.growth && verge.damp === 0);
            edges.push(verge.edge);
            moisture.push(road.damp);
        }
        assert.ok(Math.max(...edges) - Math.min(...edges) > 0.45);
        assert.ok(Math.min(...moisture) === 0 && Math.max(...moisture) > 0.85);
    }
});

test("seeded gravel repeats and stones intersect the rendered triangles", () =>
{
    const stones = placeStones(terrain, grid.roadHeight);
    assert.deepEqual(stones, placeStones(createTerrain(1), grid.roadHeight));
    assert.notDeepEqual(stones[0], placeStones(createTerrain(2), grid.roadHeight)[0]);
    assert.deepEqual(gravelPixels(1, 64), gravelPixels(1, 64));
    assert.notDeepEqual(gravelPixels(1, 64), gravelPixels(2, 64));
    assert.ok(stones.length > 1000);
    for (const stone of stones)
    {
        const soil = grid.roadHeight(stone.x, stone.z);
        assert.ok(stone.y < soil && stone.y + 0.75 * stone.rise > soil);
    }
});
