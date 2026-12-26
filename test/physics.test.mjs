import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { placeFloor } from "../src/floor-placement.ts";
import { placeStones } from "../src/gravel.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { namedViews } from "../src/route.ts";
import { floorStoneSolids, roadStoneSolids, trunkSolids } from "../src/forest-solids.ts";
import { eulerQuaternion } from "../src/solids.ts";
import { createTerrain } from "../src/terrain.ts";
import { lakeSightlines, placeTrees } from "../src/tree-placement.ts";

// The physics world is built from the same seeded terrain and colliders as the page, so two builds
// agree, and the ground it collides with is the sampler's.

const jolt = await initJolt();

function build(seed)
{
    const terrain = createTerrain(seed);
    const height = (x, z) => terrain.height(x, z);
    const keepClear = Object.values(namedViews(terrain)).map(pose => ({ x: pose.x, z: pose.z, radius: 2.5 }));
    const trees = placeTrees(terrain, keepClear, lakeSightlines(terrain));
    const solids = [
        ...roadStoneSolids(placeStones(terrain, height)),
        ...floorStoneSolids(placeFloor(terrain, trees, height)),
        ...trunkSolids(trees, height),
    ];
    return { terrain, solids, physics: createForestPhysics(jolt, terrain, solids) };
}


// A spot in the right wheel track a few metres in, clear of every stone.
function roadSpot(terrain, solids)
{
    for (let along = 4; along < 40; along += 0.5)
    {
        const point = terrain.roadPoint(along);
        const x = point.x + Math.cos(point.yaw) * 0.85;
        const z = point.z - Math.sin(point.yaw) * 0.85;
        if (solids.every(solid => Math.hypot(solid.x - x, solid.z - z) > 0.6)) {return { x, z };}
    }
    throw new Error("No clear spot on the road.");
}

function settle(physics, x, z)
{
    const probe = physics.drop(x, z, 1);
    const path = [];
    for (let i = 0; i < 240; i++)
    {
        physics.step();
        path.push(...probe.position());
    }
    return { probe, path };
}

test("seed 1 builds the same world twice", () =>
{
    const first = build(1);
    const second = build(1);
    assert.equal(first.physics.ground.count, second.physics.ground.count);
    assert.deepEqual(first.physics.ground.heights, second.physics.ground.heights);
    assert.equal(first.physics.bodies, second.physics.bodies);
    assert.equal(first.physics.solids, second.physics.solids);
    assert.deepEqual(first.solids, second.solids);
    assert.ok(first.physics.solids > 5000, `only ${first.physics.solids} colliders`);

    const { x, z } = roadSpot(first.terrain, first.solids);
    assert.deepEqual(settle(first.physics, x, z).path, settle(second.physics, x, z).path);
    first.physics.dispose();
    second.physics.dispose();
});

test("the ground samples are the sampler's heights", () =>
{
    const { physics, terrain } = build(1);
    const { count, heights, origin, spacing } = physics.ground;
    for (const [i, j] of [[0, 0], [count - 1, count - 1], [340, 420], [261, 501]])
    {
        const x = origin.x + i * spacing;
        const z = origin.z + j * spacing;
        assert.equal(heights[i + j * count], Math.fround(terrain.height(x, z)));
    }
    assert.ok(origin.x + (count - 1) * spacing >= terrain.core.x + terrain.core.radius);
    physics.dispose();
});

test("a box dropped on the road comes to rest at the sampler's height", () =>
{
    const { physics, terrain, solids } = build(1);
    const { x, z } = roadSpot(terrain, solids);
    const { probe } = settle(physics, x, z);
    for (let i = 0; i < 120 && !probe.resting(); i++) {physics.step();}
    const [px, py, pz] = probe.position();
    assert.ok(probe.resting(), "the box should have gone to sleep");
    assert.ok(Math.hypot(px - x, pz - z) < 0.05, "the box should not slide off");
    // The box is 20 cm, so its centre sits 10 cm above the ground.
    assert.ok(Math.abs(py - 0.1 - terrain.height(px, pz)) < 0.01, `rests at ${py - 0.1}, ground ${terrain.height(px, pz)}`);
    physics.dispose();
});

test("the fixed step runs whole steps and blends the remainder", () =>
{
    const { physics, terrain } = build(2);
    const start = terrain.roadPoint(10);
    const probe = physics.drop(start.x, start.z, 3);
    const steps = physics.steps();
    physics.advance(physics.stepSeconds * 2.5);
    assert.equal(physics.steps(), steps + 2);
    assert.ok(Math.abs(physics.blend() - 0.5) < 1e-6);
    const blended = probe.position();
    physics.advance(physics.stepSeconds * 0.5);
    assert.equal(physics.steps(), steps + 3);
    assert.ok(physics.blend() < 1e-6);
    assert.ok(probe.position()[1] < blended[1], "a falling box keeps falling between frames");
    physics.advance(10);
    assert.equal(physics.steps(), steps + 9, "a long stall takes at most six steps");
    physics.dispose();
});

test("each dropped body keeps its own position", () =>
{
    const { physics, terrain } = build(3);
    const point = terrain.roadPoint(20);
    const low = physics.drop(point.x - 1, point.z, 0.5);
    const high = physics.drop(point.x + 1, point.z, 4);
    for (let i = 0; i < 10; i++) {physics.step();}
    assert.ok(Math.abs(low.position()[0] - (point.x - 1)) < 0.01);
    assert.ok(Math.abs(high.position()[0] - (point.x + 1)) < 0.01);
    assert.ok(high.position()[1] > low.position()[1] + 2);
    physics.dispose();
});

test("stone rotations match three.js's YXZ Euler order", () =>
{
    const [x, y, z, w] = eulerQuaternion([0, Math.PI / 2, 0]);
    assert.ok(Math.abs(y - Math.SQRT1_2) < 1e-12 && Math.abs(w - Math.SQRT1_2) < 1e-12 && x === 0 && z === 0);
    const q = eulerQuaternion([0.2, -1.1, 0.15]);
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-12);
});
