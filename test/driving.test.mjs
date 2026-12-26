import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { cameraLens, chooseVehicle, createDriving, driveDuration, driverCamera, exitPose, vehicleKind } from "../src/driving.ts";
import { fxSearch } from "../src/fx.ts";
import { placeStones } from "../src/gravel.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { startPose } from "../src/route.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { roadStoneSolids } from "../src/forest-solids.ts";
import { techniques } from "../src/techniques.ts";
import { createTerrain } from "../src/terrain.ts";
import { released, vehicles } from "../src/vehicle.ts";

// Match the production lakebed. Height-field quantisation depends on the full height range.
const terrain = createTerrain(1, "shelf");
const jolt = await initJolt();
const stones = roadStoneSolids(placeStones(terrain, terrain.height));
const start = startPose(terrain);

function setup(t, kind = "car")
{
    const physics = createForestPhysics(jolt, terrain, stones);
    const driver = createDriving(physics, terrain, [], kind);
    t.after(() =>
    {
        driver.dispose();
        physics.dispose();
    });
    return { physics, driver };
}

test("only known vehicle names opt into driving", () =>
{
    for (const kind of Object.keys(vehicles)) {assert.equal(vehicleKind(kind), kind);}
    for (const other of [null, "", "bus", "toString"]) {assert.equal(vehicleKind(other), undefined);}
});

test("the opening walk gets the 4×4, named views and the scripted walk do not", () =>
{
    const choose = search => chooseVehicle(search, readSettings(search));
    for (const search of ["", "?seed=2", "?fov=50&walk=roll:off", "?preset=low", "?renderer=webgl"])
    {
        assert.deepEqual(choose(search), { kind: "offroad", opening: true });
        // The panel and the switchboard rewrite the address without changing the choice.
        for (const link of [viewSearch(search, { ...readSettings(search), fov: 60 }), fxSearch(techniques, search, { preset: "high", options: {}, bands: {} })])
        {
            assert.ok(!link.includes("vehicle"));
            assert.deepEqual(choose(link), choose(search));
        }
    }
    for (const search of ["?view=bend", "?route", "?route=back", "?off=vehicle", "?off=vehicle&vehicle=car", "?vehicle=bus"])
    {
        assert.equal(choose(search), undefined);
        assert.equal(choose(viewSearch(search, { ...readSettings(search), fov: 60 })), undefined);
    }
    assert.deepEqual(choose("?vehicle=car&view=bend"), { kind: "car", opening: false });
    assert.deepEqual(choose("?vehicle=offroad"), { kind: "offroad", opening: false });
});

test("enter near the parked body, switch cameras, park and re-enter", t =>
{
    const { physics, driver } = setup(t);
    assert.equal(driver.enter({ ...start, z: -30 }), false);
    assert.equal(driver.occupied(), false);
    assert.ok(driver.enter(start));
    const chase = driverCamera(terrain, driver.frame());
    driver.switchCamera();
    const cockpit = driverCamera(terrain, driver.frame());
    assert.ok(chase.eye[2] - cockpit.eye[2] > 4);
    assert.ok(chase.eye[1] > cockpit.eye[1]);
    const exit = driver.leave();
    assert.ok(exit);
    assert.equal(driver.occupied(), false);
    const parked = driver.state();
    for (let i = 0; i < 60; i++) {physics.step();}
    assert.deepEqual(driver.state(), parked);
    assert.ok(driver.enter(exit));
    assert.deepEqual(driver.state().input, released);
});

test("walking, chase and the wagon seat retain their own lenses through switches and links", t =>
{
    const { driver } = setup(t, "offroad");
    const settings = readSettings("?cockpitFov=91&chaseFov=10");
    const lens = () => cameraLens(driver.frame());
    assert.equal(settings[cameraLens()], 75);
    assert.equal(settings[cameraLens({ occupied: true, kind: "car", camera: "cockpit" })], 75);
    settings[lens()] = 65;
    assert.ok(driver.enter(start));
    assert.equal(settings[lens()], 75);
    settings[lens()] = 80;
    driver.switchCamera();
    assert.equal(settings[lens()], 55);
    settings[lens()] = 75;
    const saved = readSettings(viewSearch("?vehicle=offroad", settings));
    const exit = driver.leave();
    assert.equal(saved[lens()], 65);
    assert.ok(exit && driver.enter(exit));
    assert.equal(saved[lens()], 75);
    driver.switchCamera();
    assert.equal(saved[lens()], 80);
    driver.switchCamera();
    assert.equal(saved[lens()], 75);
    for (const search of ["?fov=50", "?fov=75", "?fov=65&cockpitFov=55&chaseFov=75"])
    {
        const original = readSettings(search);
        assert.equal(original.cockpitFov, search.includes("cockpitFov") ? 55 : original.fov);
        assert.deepEqual(readSettings(viewSearch(search, original)), original);
    }
});

test("the wagon driver can exit, re-enter and reset in place", t =>
{
    const { driver } = setup(t, "offroad");
    assert.ok(driver.enter(start));
    const exit = driver.leave();
    assert.ok(exit && driver.enter(exit));
    driver.drive(8);
    const before = driver.state();
    driver.right();
    const reset = driver.state();
    assert.equal(reset.x, before.x);
    assert.equal(reset.z, before.z);
    assert.ok(!reset.pitch && !reset.roll && !reset.speed);
    for (let i = 0; i < 5; i++) {driver.advance(0.1, released);}
    assert.ok(driver.state().wheels.every(w => w.travel > 0));
});

test("a tree by the first door sends the walker to the other side", () =>
{
    const tree = { x: 1.75, z: 0, radius: 0.4 };
    assert.ok(exitPose(terrain, [tree], start, "car").x < 0);
    assert.equal(exitPose(terrain, [{ ...tree, radius: 10 }], start, "car"), undefined);
});

test("the scripted driver can hand over, brake and reset upright in place", t =>
{
    const { driver } = setup(t);
    driver.drive(5);
    const before = driver.state();
    driver.advance(0.1, { ...released, brake: 1, steer: -1, handbrake: true });
    const after = driver.state();
    assert.equal(after.driveTime, undefined);
    assert.ok(after.speed < before.speed);
    assert.ok(after.wheels[0].steer > 0);
    assert.ok(after.wheels[2].slip < -0.5);
    driver.right();
    const reset = driver.state();
    assert.equal(reset.x, after.x);
    assert.equal(reset.z, after.z);
    assert.ok(Math.abs(reset.yaw - after.yaw) < 1e-6);
    assert.ok(!reset.pitch && !reset.roll && !reset.speed);
    assert.deepEqual(reset.input, released);
});

for (const kind of Object.keys(vehicles))
{
    test(kind + " follows the bend and replays across frame rates with live wheel contacts", t =>
    {
        const { driver } = setup(t, kind);
        driver.drive(4);
        assert.ok(driver.state().gear > 0);
        driver.drive(8);
        const moving = driver.state();
        assert.ok(moving.speed > 3 && Number.isInteger(moving.gear) && moving.rpm > 0);
        assert.ok(moving.x > 5 && moving.z < -30);
        assert.ok(moving.wheels.every(w => w.travel > 0 && Number.isFinite(w.slip) && w.surface.includes("gravel")));
        driver.drive(driveDuration);
        const stopped = driver.state();
        assert.ok(stopped.speed < 0.1);
        if (kind === "offroad" || kind === "car")
        {
            const [x, z] = kind === "car" ? [29.740, -46.592] : [34.935, -51.405];
            assert.ok(Math.hypot(stopped.x - x, stopped.z - z) < 0.02);
            t.diagnostic(`8 s: ${moving.speed.toFixed(2)} m/s, 14 s: (${stopped.x.toFixed(3)}, ${stopped.y.toFixed(3)}, ${stopped.z.toFixed(3)}), yaw ${stopped.yaw.toFixed(4)}`);
        }
        assert.ok(terrain.roadAt(stopped.x, stopped.z).edge < 0);
        driver.drive();
        for (let i = 0; i < 8 * 30; i++) {driver.advance(1 / 30, released);}
        assert.deepEqual(driver.state(), moving);
        for (let i = 0; i < (driveDuration - 8) * 120; i++) {driver.advance(1 / 120, released);}
        assert.deepEqual(driver.state(), stopped);
        driver.advance(0.1, released);
        assert.equal(driver.state().driveTime, driveDuration);
        driver.advance(0.1, { ...released, throttle: 1 });
        assert.equal(driver.state().driveTime, undefined);
        assert.ok(driver.state().speed > 0);
    });
}

test("righting an inverted chassis clears rotation and replaces exactly one body", t =>
{
    const { physics, driver } = setup(t);
    driver.drive(3);
    const system = physics.world.GetPhysicsSystem();
    const count = system.GetNumBodies();
    const active = new jolt.BodyIDVector();
    system.GetActiveBodies(jolt.EBodyType_RigidBody, active);
    assert.equal(active.size(), 1);
    const inverted = new jolt.Quat(0, 0, 1, 0);
    system.GetBodyInterface().SetRotation(active.at(0), inverted, jolt.EActivation_Activate);
    jolt.destroy(inverted);
    jolt.destroy(active);
    assert.ok(Math.abs(driver.state().roll) > 3);
    driver.right();
    assert.ok(!driver.state().roll && !driver.state().pitch);
    assert.equal(system.GetNumBodies(), count);
    driver.advance(0.1, { ...released, throttle: 1 });
    assert.ok(driver.state().wheels.every(w => w.travel > 0));
});

test("hub travel, steering and rolling phase follow the same half step through wrap", t =>
{
    const { driver, physics } = setup(t, "offroad");
    driver.drive(8);
    const step = physics.stepSeconds;
    const turn = { ...released, steer: 1 };
    driver.advance(step / 2, turn);
    let wrapped = false;
    for (let i = 0; i < 50; i++)
    {
        const before = driver.state().wheels[0];
        driver.advance(step, turn);
        const after = driver.state().wheels[0];
        const shown = driver.frame().wheels[0];
        for (const key of ["travel", "steer"])
        {
            assert.ok(Math.abs(shown[key] - (before[key] + after[key]) / 2) < 1e-7);
        }
        assert.ok(Math.abs(shown.centre.y - shown.travel + vehicles.offroad.maxLength) < 1e-7);
        const delta = after.spin - before.spin;
        if (delta < -Math.PI) {wrapped = true;}
        const forward = shown.spin - before.spin;
        assert.ok(forward > 0 && forward < 0.3);
        assert.ok(Math.abs(Math.sin(2 * forward - delta)) < 1e-7);
    }
    assert.ok(wrapped);
    driver.right();
    assert.ok(driver.frame().wheels.every(w => w.spin === 0));
});

test("wagon tilt survives camera switches and seeks but clears on recovery", t =>
{
    const { driver, physics } = setup(t, "offroad");
    driver.drive(8);
    driver.switchCamera();
    const seated = driverCamera(terrain, driver.frame());
    const rigid = driverCamera(terrain, driver.frame(), false);
    assert.deepEqual(seated.eye, rigid.eye);
    assert.notEqual(seated.roll, rigid.roll);
    driver.switchCamera();
    assert.deepEqual(driverCamera(terrain, driver.frame()), driverCamera(terrain, driver.frame(), false));
    driver.drive();
    for (let i = 0; i < 240; i++) {driver.advance(1 / 30, released);}
    driver.switchCamera();
    // At zero blend the camera shows the previous step.
    driver.advance(physics.stepSeconds, released);
    assert.deepEqual(driverCamera(terrain, driver.frame()), seated);
    driver.right();
    assert.deepEqual(driverCamera(terrain, driver.frame()), driverCamera(terrain, driver.frame(), false));
});
