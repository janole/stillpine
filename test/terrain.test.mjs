import assert from "node:assert/strict";
import { test } from "node:test";

import { createTerrain } from "../src/terrain.ts";
import { lakeSightlines, placeTrees } from "../src/tree-placement.ts";

// The shared sampler must agree with itself at the places later layers depend on: the bend, the
// road edge and the waterline. These probe it there, and check one seed always builds one world.

const terrain = createTerrain(1);
const close = (actual, expected, tolerance, label) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} is not within ${tolerance} of ${expected}`);

test("the walk is 50 m of road that bends right", () =>
{
    const { start, end } = terrain.walk;
    assert.equal(end - start, 50);
    let length = 0;
    for (let along = start; along < end; along += 0.5)
    {
        const a = terrain.roadPoint(along);
        const b = terrain.roadPoint(along + 0.5);
        length += Math.hypot(b.x - a.x, b.z - a.z);
    }
    close(length, 50, 0.05, "walked length");
    // A right turn lowers the yaw; the bend turns about 70° between 18 m and 48 m.
    const turn = terrain.roadPoint(48).yaw - terrain.roadPoint(18).yaw;
    close(turn, -30 / 24, 0.01, "turn at the bend");
});

test("on the centreline the road sample points back at the road", () =>
{
    for (const along of [0, 18, 33, 48, 50])
    {
        const point = terrain.roadPoint(along);
        const sample = terrain.roadAt(point.x, point.z);
        close(sample.distance, 0, 1e-6, `distance at ${along} m`);
        close(sample.along, along, 0.01, `along at ${along} m`);
        close(terrain.height(point.x, point.z), point.y, 1e-9, `height at ${along} m`);
    }
});

test("at the bend the side is signed and the crown falls towards both shoulders", () =>
{
    const bend = terrain.roadPoint(33);
    const right = { x: Math.cos(bend.yaw), z: -Math.sin(bend.yaw) };
    const inside = terrain.roadAt(bend.x + right.x * 1.5, bend.z + right.z * 1.5);
    const outside = terrain.roadAt(bend.x - right.x * 1.5, bend.z - right.z * 1.5);
    close(inside.side, 1.5, 0.02, "right of the road");
    close(outside.side, -1.5, 0.02, "left of the road");
    close(inside.along, 33, 0.1, "along beside the bend");
    for (const side of [-2, 2])
    {
        const drop = bend.y - terrain.height(bend.x + right.x * side, bend.z + right.z * side);
        assert.ok(drop > 0.02 && drop < 0.12, "shallow crown");
    }
    const [nx, ny, nz] = terrain.normal(bend.x, bend.z);
    close(Math.hypot(nx, ny, nz), 1, 1e-9, "normal length");
    assert.ok(ny > 0.99, `road at the bend tilts (${ny})`);
});

test("past the road edge the ground blends smoothly into relief", () =>
{
    const point = terrain.roadPoint(10);
    let previous = terrain.height(point.x, point.z);
    for (let side = 0.25; side <= 12; side += 0.25)
    {
        const h = terrain.height(point.x + side, point.z);
        assert.ok(Math.abs(h - previous) < 0.25, `a ${Math.abs(h - previous).toFixed(2)} m step at ${side} m off the road`);
        previous = h;
    }
});

test("the bank on the inside of the bend rises above the road", () =>
{
    const point = terrain.roadPoint(8);
    assert.ok(terrain.height(point.x + 10, point.z) > point.y + 2, "no bank right of the first straight");
});

test("the ground meets the water at the shoreline and the road stays dry", () =>
{
    const { lake, waterLevel } = terrain;
    for (let angle = 0; angle < 2 * Math.PI; angle += Math.PI / 8)
    {
        // Walk in from outside the lake along a ray until the shore distance changes sign.
        let outer = lake.radius + 30;
        let inner = 0;
        for (let i = 0; i < 40; i++)
        {
            const mid = (outer + inner) / 2;
            const shore = terrain.shore(lake.x + Math.cos(angle) * mid, lake.z + Math.sin(angle) * mid);
            if (shore > 0) {outer = mid;}
            else {inner = mid;}
        }
        const x = lake.x + Math.cos(angle) * outer;
        const z = lake.z + Math.sin(angle) * outer;
        close(terrain.height(x, z), waterLevel, 1e-3, `waterline height at ${angle.toFixed(2)} rad`);
        assert.ok(terrain.height(x + Math.cos(angle), z + Math.sin(angle)) > waterLevel, "land above the water");
        assert.ok(terrain.height(x - Math.cos(angle), z - Math.sin(angle)) < waterLevel, "lake bed below the water");
    }
    for (let along = terrain.road.start; along <= terrain.road.end; along += 1)
    {
        const point = terrain.roadPoint(along);
        assert.ok(terrain.shore(point.x, point.z) > 20, `road at ${along} m is near the water`);
    }
});

test("one seed builds one world; another seed changes the relief but not the road", () =>
{
    const again = createTerrain(1);
    const other = createTerrain(2);
    const probes = [[-20, -20], [30, -60], [80, 10], [5, -30]];
    for (const [x, z] of probes)
    {
        assert.equal(again.height(x, z), terrain.height(x, z));
        assert.equal(again.shore(x, z), terrain.shore(x, z));
    }
    assert.ok(probes.some(([x, z]) => other.height(x, z) !== terrain.height(x, z)), "seed 2 has the same relief");
    assert.deepEqual(other.roadPoint(33), terrain.roadPoint(33));

    const keepClear = [{ x: 0, z: -10, radius: 3 }];
    const trees = placeTrees(terrain, keepClear, lakeSightlines(terrain));
    assert.deepEqual(placeTrees(again, keepClear, lakeSightlines(again)), trees);
    assert.ok(trees.length > 1000, `only ${trees.length} trees`);
    for (const tree of trees)
    {
        assert.ok(terrain.roadAt(tree.x, tree.z).distance > terrain.roadHalfWidth + 1, "a tree on the road");
        assert.ok(Math.hypot(tree.x, tree.z + 10) >= 3, "a tree in a kept-clear spot");
    }
});
