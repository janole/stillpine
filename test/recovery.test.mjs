import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createDriving } from "../src/driving.ts";
import { createPhysics } from "../src/physics.ts";
import { createTerrain } from "../src/terrain.ts";
import { gearLabel, released } from "../src/vehicle.ts";

const jolt = await initJolt();
const terrain = createTerrain(1, "shelf");
const gas = { ...released, throttle: 1 };
const brake = { ...released, brake: 1 };
const start = { x: 0, z: 0, yaw: 0, pitch: 0 };

function setup(t, trunks = [], yaw = 0, slope = 0)
{
    const ground = {
        ...terrain, core: { x: 0, z: 0, radius: 32 },
        roadPoint: along => ({ ...start, z: 3.5 - along, yaw }),
        height: x => slope * x, shore: () => 10,
        surface: () => terrain.surface(0, 700),
    };
    const physics = createPhysics(jolt, ground, trunks.map(({ x, z, radius }) => ({
        kind: "trunk", x, z, y: 0, length: 10, bottomRadius: radius, topRadius: radius,
    })));
    const driver = createDriving(physics, ground, trunks, "offroad");
    t.after(() =>
    {
        driver.dispose();
        physics.dispose();
    });
    assert.ok(driver.enter(start));
    function run(controls, steps)
    {
        for (let i = 0; i < steps; i++) {driver.advance(physics.stepSeconds, controls);}
        return driver.state();
    }
    return { driver, physics, run };
}

test("braking to a stop, releasing and using the handbrake cannot arm reverse", t =>
{
    const { run } = setup(t);
    assert.ok(run(gas, 100).speed > 2);
    let stopped = run(brake, 1);
    for (let i = 0; i < 120 && stopped.speed > 0.1; i++) {stopped = run(brake, 1);}
    assert.ok(stopped.speed < 0.1);
    assert.equal(run(brake, 25).input.throttle, 0);
    run(released, 1);
    assert.equal(run(brake, 25).input.throttle, 0);
    const held = run({ ...brake, handbrake: true }, 90);
    assert.equal(held.input.handbrake, true);
    assert.ok(held.gear >= 0);
    assert.equal(run(brake, 36).input.throttle, 0);
    const backing = run(brake, 60);
    assert.equal(gearLabel(backing.gear), "R");
    assert.ok(backing.z > held.z + 0.4);
    // Spinning rear tyres can still push for a few steps. Require the brake
    // immediately and a drop in speed within the first tenth of a second.
    for (let i = 0; i < 6; i++)
    {
        const slowing = run(gas, 1);
        assert.deepEqual(slowing.input, brake);
        if (i === 5) {assert.ok(slowing.speed < backing.speed - 0.2);}
    }
    const forward = run(gas, 120);
    assert.ok(forward.gear > 0 && forward.z < backing.z);
});

for (const angle of [0, 0.18])
{
    test("reverse under power from a trunk at yaw " + angle, t =>
    {
        const { run } = setup(t, [{ x: 0, z: -7, radius: 0.45 }], angle);
        const hit = run(gas, 132);
        t.diagnostic(`contact z ${hit.z}, speed ${hit.speed}, yaw ${hit.yaw}`);
        assert.ok(hit.z < -4 && hit.z > -5);
        const away = run(brake, 132);
        t.diagnostic(`reverse z ${away.z}, speed ${away.speed}, gear ${away.gear}`);
        assert.ok(away.gear < 0 && away.z > hit.z + 1);
    });
}

test("one tap frees a wagon wedged between trunks, then a hold returns it to the road", t =>
{
    const { driver, run } = setup(t, [-1.25, 1.25].map(x => ({ x, z: -10, radius: 0.45 })));
    const hit = run(gas, 180);
    driver.right();
    const reset = driver.state();
    t.diagnostic(`wedged z ${hit.z}, recovered z ${reset.z}`);
    assert.ok(hit.z < -7 && reset.z > hit.z + 0.75 && reset.z < -4);
    assert.deepEqual(reset.input, released);
    assert.ok(!reset.pitch && !reset.roll && !reset.speed);
    assert.ok(run(released, 60).speed < 0.01);
    assert.ok(run(brake, 120).z > reset.z + 1);
    driver.right(true);
    assert.equal(driver.state().z, 0);
    assert.deepEqual(driver.state().input, released);
    assert.ok(run(gas, 90).z < -1);
});

test("recovery works on entry and after a rollover on a slope", t =>
{
    const { driver, physics, run } = setup(t, [], 0, 0.08);
    driver.right();
    assert.ok(Math.abs(driver.state().z) < 0.01);
    const before = run(gas, 120);
    assert.ok(Math.abs(before.roll) > 0.05);
    const system = physics.world.GetPhysicsSystem();
    const ids = new jolt.BodyIDVector();
    system.GetActiveBodies(jolt.EBodyType_RigidBody, ids);
    const inverted = new jolt.Quat(0, 0, 1, 0);
    system.GetBodyInterface().SetRotation(ids.at(0), inverted, jolt.EActivation_Activate);
    jolt.destroy(inverted);
    jolt.destroy(ids);
    assert.ok(Math.abs(driver.state().roll) > 3);
    driver.right();
    const recovered = driver.state();
    assert.ok(!recovered.roll && !recovered.pitch && !recovered.speed);
    assert.ok(Math.abs(recovered.z - before.z) < 1 && recovered.z < -2);
    assert.ok(run(released, 60).wheels.every(w => w.travel > 0));
});

test("a newly obstructed checkpoint and a blocked start send the whole body to clear road", t =>
{
    const trunks = [];
    const { driver, run } = setup(t, trunks);
    const before = run(gas, 160);
    assert.ok(before.z < -10);
    // Obstruct a rear corner, leaving the centre and wheel centres clear.
    trunks.push({ x: 1.15, z: before.z + 2.4, radius: 0.25 }, { x: 0, z: 0, radius: 0.5 });
    driver.right();
    assert.equal(driver.state().z, -6.5);
    assert.deepEqual(driver.state().input, released);
});

test("rolling backward in neutral still requires a stop before reverse", t =>
{
    const { physics, run } = setup(t);
    const system = physics.world.GetPhysicsSystem();
    const ids = new jolt.BodyIDVector();
    system.GetActiveBodies(jolt.EBodyType_RigidBody, ids);
    const rollback = new jolt.Vec3(0, 0, 2);
    system.GetBodyInterface().SetLinearVelocity(ids.at(0), rollback);
    jolt.destroy(rollback);
    jolt.destroy(ids);
    assert.deepEqual(run(brake, 1).input, brake);
});
