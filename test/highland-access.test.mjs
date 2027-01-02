import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { wagon } from "../src/car.ts";
import { chooseVehicle, createDriving } from "../src/driving.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { placeStones } from "../src/gravel.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { groundSamples } from "../src/ground-samples.ts";
import { isPosed } from "../src/hud.ts";
import { vehicleRecovery } from "../src/recovery.ts";
import { namedViews, startPose, stationPose, viewNames, viewsIn } from "../src/route.ts";
import { sceneSearch } from "../src/scenes.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { streamWorld } from "../src/stream.ts";
import { released } from "../src/vehicle.ts";
import { chooseWorld, createWorld } from "../src/world.ts";
import { tileAt } from "../src/world-tile.ts";

// `?world=highland` starts a drive on the highland road, on streamed ground far from the resident
// walk, and nothing in it leads back to the forest's places.

const highland = createWorld({ name: "highland", seed: 1, bed: "001", dense: false });
const forest = createWorld({ name: "forest", seed: 1, bed: "001", dense: false });
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("the address picks a world and a start, and anything unknown falls back", () =>
{
    const read = search =>
    {
        const { world, start, view, route } = readSettings(search);
        return [world, start, view, route];
    };
    assert.deepEqual(read("?world=highland"), ["highland", "highland-road", undefined, undefined]);
    assert.deepEqual(read("?world=highland&start=mirror-lake"), ["highland", "mirror-lake", undefined, undefined]);
    assert.deepEqual(read("?world=highland&start=nowhere"), ["highland", "highland-road", undefined, undefined]);
    for (const search of ["?world=mars&start=golden-peaks&view=bend", "?start=golden-peaks&view=bend", "?view=bend"])
    {
        assert.deepEqual(read(search), ["forest", undefined, "bend", undefined]);
    }
    for (const view of viewNames)
    {
        const kept = view === "lake" || view === "shore";
        assert.deepEqual(read(`?world=highland&view=${view}&route`), ["highland", "highland-road", kept ? view : undefined, undefined]);
    }
    const choose = (search, stretch) => chooseWorld(readSettings(search), { options: { stretch } });
    assert.deepEqual(choose("?world=highland&seed=2", "dense"), { name: "highland", seed: 2, bed: choose("?seed=2").bed, dense: false, shores: false });
    assert.equal(choose("?world=mars", "dense").name, "forest");
    assert.equal(choose("?world=mars", "dense").dense, true);
});

test("a forest view in the address still gives the drive its 4×4 and HUD, and a scene leaves the highlands", () =>
{
    const search = "?world=highland&view=bend";
    const settings = readSettings(search);
    assert.equal(chooseVehicle(search, settings).kind, "offroad");
    assert.equal(isPosed(search, settings), false);
    assert.equal(viewSearch("?world=highland&start=golden-peaks", readSettings("?world=highland")), "?world=highland&start=golden-peaks");
    assert.equal(sceneSearch("?world=highland&start=golden-peaks&hud=minimal", "forest"), "?scene=forest&hud=minimal");
});

test("every station has the 4×4 on the road and the walker beside it, and the forest starts as before", () =>
{
    assert.equal(stationPose(forest), undefined);
    assert.deepEqual(startPose(forest, "golden-peaks"), startPose(forest));
    assert.deepEqual(viewsIn("forest"), viewNames);
    assert.deepEqual(startPose(highland), startPose(highland, "highland-road"));
    for (const { key, along } of highland.stations)
    {
        const vehicle = stationPose(highland, key);
        const walker = startPose(highland, key);
        assert.ok(Math.abs(highland.roadAt(vehicle.x, vehicle.z).along - along) < 0.01);
        assert.ok(Math.abs(apart(vehicle, walker) - 2) < 1e-9);
        assert.ok(highland.roadAt(walker.x, walker.z).edge < 0);
        const views = namedViews(highland, key);
        assert.ok(apart(views.bend, walker) < 1e-9 && apart(views.spruces, walker) < 1e-9);
        assert.ok(apart(views.shore, highland.home) < highland.home.radius * 1.5);
    }
});

test("loose stones lie only on the resident part of the highland road", () =>
{
    const { core } = highland;
    const { meshHeight } = groundGrid(highland);
    const stones = placeStones(highland, meshHeight);
    assert.ok(stones.length > 1000);
    for (const { x, z } of stones) {assert.ok(Math.max(Math.abs(x - core.x), Math.abs(z - core.z)) < core.radius);}
});

test("road recovery finds a place close by all along the road, in the direction of travel", () =>
{
    const start = stationPose(highland);
    let furthest = 0;
    for (let along = 60; along < highland.road.end - 60; along += 50)
    {
        for (const turn of [0, Math.PI])
        {
            const { x, z, yaw } = highland.roadPoint(along);
            const here = { x: x + 5 * Math.cos(yaw), z: z - 5 * Math.sin(yaw), yaw: yaw + turn, pitch: 0 };
            const at = vehicleRecovery(highland, [], start, wagon).destination(here, true);
            assert.ok(at && highland.roadAt(at.x, at.z).distance < 0.01);
            assert.ok(Math.cos(at.yaw - here.yaw) > 0);
            furthest = Math.max(furthest, apart(at, here));
        }
    }
    assert.ok(furthest < 30, `${furthest} m`);
});

test("the 4×4 starts, drives onto the resident ground and recovers without leaving the road's ground", async t =>
{
    const jolt = await initJolt();
    const { Worker } = globalThis;
    // Without a worker's answers, only `ensure` brings tiles.
    globalThis.Worker = class extends EventTarget { postMessage() { /* Never answers. */ } };
    t.after(() => { globalThis.Worker = Worker; });
    const physics = createForestPhysics(jolt, highland, [], groundSamples(highland));
    const stream = streamWorld(highland, false, [], [], physics, { add: () => () => undefined }, { trees: true, deadwood: true, boulders: true });
    const { core } = highland;
    const inside = along =>
    {
        const { x, z } = highland.roadPoint(along);
        return tileAt(highland, x, z).core;
    };
    let edge = 800;
    while (!inside(edge)) {edge++;}
    const spots = [stationPose(highland), { ...highland.roadPoint(edge - 25), pitch: 0 }];
    for (const start of spots)
    {
        const driver = createDriving(physics, highland, [], "offroad", start, [], { start, ensure: stream.ensure });
        const grounded = label =>
        {
            const { x, y, z, wheels } = driver.state();
            assert.ok(Math.abs(y - highland.height(x, z)) < 1.5, `${label}: ${y} over ${highland.height(x, z)}`);
            assert.ok(wheels.some(({ travel }) => travel > 0), `${label}: in the air`);
        };
        assert.ok(driver.enter(driver.frame(), true));
        grounded("start");
        driver.drive(0);
        for (let i = 0; i < 60 * 13; i++)
        {
            driver.advance(1 / 60, released);
            // A fresh rig settles first.
            if (i % 30 === 29) {grounded(`second ${i / 60}`);}
        }
        const end = driver.state();
        const { along, distance } = highland.roadAt(end.x, end.z);
        assert.ok(distance < 2, `${distance} m off the road`);
        assert.ok(along - highland.roadAt(start.x, start.z).along > 40);
        driver.right(true);
        const back = driver.state();
        assert.ok(apart(back, end) < 10);
        for (let i = 0; i < 60; i++) {driver.advance(1 / 60, { ...released, brake: 1 });}
        grounded("recovered");
        driver.dispose();
    }
    const reached = highland.roadPoint(edge + 5);
    assert.ok(Math.max(Math.abs(reached.x - core.x), Math.abs(reached.z - core.z)) < core.radius);
    physics.dispose();
});
