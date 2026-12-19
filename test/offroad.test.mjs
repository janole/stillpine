import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { driverCamera } from "../src/driving.ts";
import { createPhysics } from "../src/physics.ts";
import { createTerrain } from "../src/terrain.ts";
import { createVehicle, released, vehicles } from "../src/vehicle.ts";
import { wrapAngle } from "../src/walker.ts";
import { buildTile, span, tileAt } from "../src/world-tile.ts";

const jolt = await initJolt();
const terrain = createTerrain(1, "shelf");
const flat = {
    ...terrain, core: { x: 0, z: 0, radius: 10 },
    height: () => 0, surface: () => terrain.surface(0, 700),
};

function setup(t, ground, x = 0, z = 0, yaw = 0)
{
    const physics = createPhysics(jolt, ground, []);
    const wagon = createVehicle(physics, ground, "offroad", { x, z, yaw, pitch: 0 });
    t.after(() =>
    {
        wagon.dispose();
        physics.dispose();
    });
    function step(throttle = 0, steer = 0)
    {
        wagon.input({ ...released, throttle, steer });
        physics.step();
    }
    return { wagon, step, physics };
}

test("level wagon fits the body, arch and seated eye dimensions", t =>
{
    const { wagon, step } = setup(t, flat);
    for (let i = 0; i < 120; i++) {step();}
    const state = wagon.state();
    const { height, radius, tyreWidth, minLength, maxLength } = vehicles.offroad;
    assert.ok(Math.abs(state.y - height / 2 - 0.40) < 0.005);
    assert.equal(tyreWidth, 0.32);
    assert.equal(radius, 0.46);
    assert.deepEqual([minLength, maxLength], [0.50, 0.827]);
    for (const [i, wheel] of state.wheels.entries())
    {
        const { x, y, z } = wheel.centre;
        assert.ok(Math.abs(x - (i % 2 ? 0.91 : -0.91)) < 1e-5);
        assert.ok(Math.abs(z - (i < 2 ? -1.70 : 1.60)) < 1e-5);
        assert.ok(Math.abs(state.y + y - radius) < 0.005);
    }
    const { eye } = driverCamera(flat, { ...state, camera: "cockpit" });
    assert.ok(Math.abs(eye[0] + 0.65) < 0.005 && Math.abs(eye[1] - 1.60) < 0.005 && Math.abs(eye[2] + 0.25) < 0.005);
    for (let i = 0; i < 120; i++) {step(0, 1);}
    assert.ok(wagon.state().wheels.slice(0, 2).every(w => Math.abs(w.steer + 0.52) < 0.001));
});

test("both rears push on gravel while the fronts spin in mud", t =>
{
    const { wagon, step } = setup(t, {
        ...flat, bog: (_, z) => z < 0 ? 1 : 0,
        surface: (_, z) => z < 0 ? terrain.surface(295, 370) : terrain.surface(0, 700),
    });
    for (let i = 0; i < 90; i++) {step();}
    let pulling = 0;
    for (let i = 0; i < 45; i++)
    {
        step(1);
        const { wheels } = wagon.state();
        if (wheels.slice(0, 2).every(w => w.surface === "mud" && w.slip > 0.2) &&
            wheels.slice(2).every(w => w.surface === "smooth gravel" && w.impulse > 10)) {pulling++;}
    }
    t.diagnostic(`Rear traction during front slip: ${pulling} steps`);
    assert.ok(pulling >= 5);
});

test("the wagon climbs the washboard on streamed tiles", t =>
{
    const { wagon, step, physics } = setup(t, terrain, -420, -155, Math.PI);
    for (let z = -159; z < -35; z += span)
    {
        physics.addTile(buildTile(terrain, tileAt(terrain, -420, z)).grid.samples, []);
    }
    let ticks = 0;
    for (; ticks < 1200 && wagon.pose().z < -65; ticks++)
    {
        const { x, yaw } = wagon.pose();
        const error = wrapAngle(yaw - Math.PI) + (x + 420) / 8;
        step(1, Math.max(-1, Math.min(1, 3 * error)));
    }
    assert.ok(wagon.pose().z >= -65 && Math.abs(wagon.pose().x + 420) < 1);
    t.diagnostic(`90 m climb: ${(ticks / 60).toFixed(2)} s`);
});

test("the wagon traverses the side slope without rolling over", t =>
{
    const slope = setup(t, { ...terrain, core: { x: -420, z: -109, radius: 45 } }, -444, -109, -Math.PI / 2);
    let roll = 0;
    for (let i = 0; i < 240; i++)
    {
        slope.step(0.55);
        roll = Math.max(roll, Math.abs(slope.wagon.pose().roll));
    }
    t.diagnostic(`Side slope: peak roll ${(roll * 180 / Math.PI).toFixed(1)} degrees`);
    assert.ok(roll > 0.4 && roll < 1 && slope.wagon.pose().x > -430);
});

test("all four tyres wade the ford and regain wet gravel", t =>
{
    // Drive 55 cm lakeward of the road centre so even the outboard pair gets wet.
    const { x, z } = terrain.lake;
    const ford = setup(t, terrain, x - 24, z + 46.7, -Math.PI / 2);
    const wet = new Set();
    for (let i = 0; i < 600 && ford.wagon.pose().x < x + 24; i++)
    {
        const state = ford.wagon.state();
        for (const w of state.wheels) {if (w.surface === "water") {wet.add(w.label);}}
        const error = state.yaw + Math.PI / 2 - (state.z - z - 46.7) / 6;
        ford.step(0.26, Math.max(-1, Math.min(1, 3 * error)));
    }
    assert.ok(wet.size === 4 && ford.wagon.pose().x >= x + 24);
    assert.ok(ford.wagon.state().wheels.every(w => w.surface === "wet gravel"));
});
