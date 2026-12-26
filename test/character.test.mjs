import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { characterShape, physicsWalker } from "../src/character.ts";
import { walkGround } from "../src/walk-ground.ts";
import { placeFloor } from "../src/floor-placement.ts";
import { placeStones } from "../src/gravel.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { namedViews, startPose, viewNames } from "../src/route.ts";
import { floorStoneSolids, roadStoneSolids, trunkSolids } from "../src/forest-solids.ts";
import { createTerrain } from "../src/terrain.ts";
import { lakeSightlines, placeTrees } from "../src/tree-placement.ts";
import { eyeHeight } from "../src/walker.ts";

// The physics walker is a Jolt character in the page's world: it walks the road at walking pace,
// steps onto low stones, stops at tall ones, slides along trunks, slides back down the bank's steep
// face and still stops at the waterline. Placed poses hold exactly, so views and reset reproduce.

const jolt = await initJolt();
const terrain = createTerrain(1);
const height = (x, z) => terrain.height(x, z);
const views = namedViews(terrain);
const trees = placeTrees(terrain, Object.values(views).map(pose => ({ x: pose.x, z: pose.z, radius: 2.5 })), lakeSightlines(terrain));
const trunks = trunkSolids(trees, height);
const solids = [...roadStoneSolids(placeStones(terrain, height)), ...floorStoneSolids(placeFloor(terrain, trees, height)), ...trunks];
const physics = createForestPhysics(jolt, terrain, solids);
const forward = { forward: 1, strafe: 0, turn: 0, run: false };
const still = { forward: 0, strafe: 0, turn: 0, run: false };
// Collision is tested at full speed at once and with the eye on the feet; the gait has its own tests.
const instant = { momentum: false, bob: 0, ease: false };
const noLook = { yaw: 0, pitch: 0 };
// The height field is sampled every 0.5 m, so it lies within a few centimetres of the sampler.
const groundTolerance = 0.06;

/** Walks for `seconds` at 60 frames a second and returns every eye position. */
function walk(walker, seconds, input = forward)
{
    const path = [];
    for (let i = 0; i < Math.round(seconds * 60); i++)
    {
        walker.move(noLook, input, 1 / 60);
        path.push(walker.eye());
    }
    return path;
}

test("the character walks the road at walking pace with the eye at eye height", () =>
{
    const start = startPose(terrain);
    const walker = physicsWalker(physics, walkGround(terrain), start, instant);
    assert.deepEqual(walker.pose(), start);
    const path = walk(walker, 5);
    const end = walker.pose();
    const covered = Math.hypot(end.x - start.x, end.z - start.z);
    assert.ok(covered > 1.4 * 5 * 0.97 && covered <= 1.4 * 5 + 1e-6, `covered ${covered} m in 5 s`);
    assert.ok(Math.abs(end.x - start.x) < 0.05, `drifted ${end.x - start.x} m sideways`);
    for (const [x, y, z] of path) {assert.ok(Math.abs(y - eyeHeight - terrain.height(x, z)) < groundTolerance, `eye off the ground at ${x}, ${z}`);}
    walker.dispose();
});

test("placed poses hold while standing, and the same walk ends at the same spot", () =>
{
    const walker = physicsWalker(physics, walkGround(terrain), startPose(terrain), instant);
    const placed = [];
    // The north road lies on streamed ground, which this world has none of.
    for (const name of viewNames.filter(view => view !== "spruces"))
    {
        walker.place(views[name]);
        const here = { pose: walker.pose(), eye: walker.eye() };
        walk(walker, 1, still);
        assert.deepEqual({ pose: walker.pose(), eye: walker.eye() }, here, `${name} moved while standing`);
        assert.deepEqual(here.pose, views[name]);
        assert.ok(Math.abs(here.eye[1] - eyeHeight - terrain.height(here.pose.x, here.pose.z)) < groundTolerance);
        placed.push(here);
    }
    walk(walker, 2);
    const stopped = walk(walker, 0.1, still).at(-1);
    assert.deepEqual(walk(walker, 1, still).at(-1), stopped, "kept moving after the keys were let go");
    walker.place(startPose(terrain));
    const first = walk(walker, 3).at(-1);
    walker.place(startPose(terrain));
    assert.deepEqual(walk(walker, 3).at(-1), first);
    walker.dispose();
});

/** A world with one slab of stone across the road three metres ahead of the start, standing `rise` above the ground. */
function ledge(rise)
{
    // The unit icosahedron's top vertices are this high; the slab is thin, so its faces are steeper than the slope limit.
    const top = 0.851;
    const stone = { kind: "stone", x: 0, y: terrain.height(0, -3), z: -3, scale: [1.5, rise / top, 0.1], rotation: [0, 0, 0] };
    return { stone, world: createForestPhysics(jolt, terrain, [stone]) };
}

test("the character steps onto a 20 cm stone and walks on", () =>
{
    const { stone, world } = ledge(0.2);
    const walker = physicsWalker(world, walkGround(terrain), startPose(terrain), instant);
    const path = walk(walker, 5);
    const lift = Math.max(...path.map(([x, y, z]) => y - eyeHeight - terrain.height(x, z)));
    assert.ok(lift > 0.15, `never rose onto the stone (${lift} m)`);
    assert.ok(walker.pose().z < stone.z - 1, "stuck at the stone");
    walker.dispose();
    world.dispose();
});

test("a 45 cm stone is too tall to step onto, so the character goes round it", () =>
{
    const { stone, world } = ledge(0.45);
    const walker = physicsWalker(world, walkGround(terrain), startPose(terrain), instant);
    const path = walk(walker, 5);
    const lift = Math.max(...path.map(([x, y, z]) => y - eyeHeight - terrain.height(x, z)));
    assert.ok(lift < characterShape.stepUp, `climbed ${lift} m`);
    // The slab is 2.5 m wide and 17 cm deep; the body's centre never comes within its radius of it.
    const inside = path.find(([x, , z]) => Math.abs(x - stone.x) < 1 && Math.abs(z - stone.z) < characterShape.radius);
    assert.equal(inside, undefined, "walked through the stone");
    walker.dispose();
    world.dispose();
});

test("walking almost straight into a trunk slides around it and never passes through", () =>
{
    const trunk = trunks.find(solid =>
    {
        const road = terrain.roadAt(solid.x, solid.z);
        return solid.bottomRadius > 0.2 && road.distance > 4 && road.distance < 20 && road.along > 0 && road.along < 50;
    });
    const walker = physicsWalker(physics, walkGround(terrain), { x: trunk.x + 2, z: trunk.z + 0.05, yaw: Math.PI / 2, pitch: 0 }, instant);
    const path = walk(walker, 4);
    const closest = Math.min(...path.map(([x, , z]) => Math.hypot(x - trunk.x, z - trunk.z)));
    assert.ok(closest >= trunk.bottomRadius + characterShape.radius - 0.02, `came within ${closest} m of the trunk`);
    assert.ok(walker.pose().x < trunk.x - 1, "stuck at the trunk instead of sliding past");
    walker.dispose();
});

test("the bank's steep face is too steep to climb and the character slides back", () =>
{
    // Below the face that hides the lake, facing up it (+z).
    const walker = physicsWalker(physics, walkGround(terrain), { x: 14, z: -25, yaw: Math.PI, pitch: 0 }, instant);
    const path = walk(walker, 8);
    const heights = path.map(([, y]) => y - eyeHeight);
    const top = Math.max(...heights);
    assert.ok(top < terrain.height(14, -21) - 1, `climbed to ${top} m`);
    assert.ok(heights.at(-1) < top - 0.2, "did not slide back");
    walker.dispose();
});

test("the character stops at the waterline", () =>
{
    const { home: lake } = terrain;
    const walker = physicsWalker(physics, walkGround(terrain), { x: lake.x - lake.radius - 25, z: lake.z, yaw: -Math.PI / 2, pitch: 0 }, instant);
    walk(walker, 60, { ...forward, run: true });
    const shore = terrain.shore(walker.pose().x, walker.pose().z);
    assert.ok(shore >= 0.3 && shore < 1, `stopped ${shore} m from the water`);
    walker.dispose();
});

test("over a step the eye glides after the feet instead of jumping with them", () =>
{
    // A thin slab with a sharp top edge, the quickest rise a stone gives the round foot.
    const stone = { kind: "stone", x: 0, y: terrain.height(0, -3), z: -3, scale: [1.5, 0.2 / 0.851, 0.03], rotation: [0, 0, 0] };
    const world = createForestPhysics(jolt, terrain, [stone]);
    const rises = {};
    for (const ease of [false, true])
    {
        const walker = physicsWalker(world, walkGround(terrain), startPose(terrain), { ...instant, ease });
        const path = walk(walker, 4);
        rises[ease] = Math.max(...path.slice(1).map(([, y], i) => y - path[i][1]));
        const [x, y, z] = path.at(-1);
        assert.ok(Math.abs(y - eyeHeight - terrain.height(x, z)) < groundTolerance, "the eye did not settle back onto the feet");
        walker.dispose();
    }
    assert.ok(rises.false > 0.03, `the feet rose only ${rises.false} m in one frame`);
    assert.ok(rises.true < rises.false * 0.75, `eased, the eye still rose ${rises.true} m in one frame against ${rises.false} m`);
    world.dispose();
});
