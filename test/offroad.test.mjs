import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createDriving, driverCamera } from "../src/driving.ts";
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

// A straight run on the same half-metre height field as the road. Coast over
// the obstacle after three seconds at full throttle (about 46 km/h).
function ride(t, height, controls = () => released)
{
    const ground = {
        ...flat, core: { x: 0, z: 0, radius: 70 }, height,
        roadPoint: () => ({ x: 0, z: 30, yaw: 0 }), bog: () => 0,
    };
    const physics = createPhysics(jolt, ground, []);
    const driver = createDriving(physics, ground, [], "offroad");
    t.after(() =>
    {
        driver.dispose();
        physics.dispose();
    });
    assert.ok(driver.enter({ x: 0, z: 30 }));
    driver.switchCamera();
    for (let i = 0; i < 240; i++) {driver.advance(physics.stepSeconds, { ...released, throttle: i < 60 ? 0 : 1 });}
    assert.ok(Math.abs(driver.state().speed - 12.9) < 0.1);
    return Array.from({ length: 300 }, (_, i) =>
    {
        driver.advance(physics.stepSeconds, controls(i));
        const frame = driver.frame();
        const rigid = driverCamera(ground, frame, false);
        const steady = driverCamera(ground, frame);
        assert.deepEqual(steady.eye, rigid.eye);
        assert.equal(steady.look.yaw, frame.yaw);
        assert.equal(rigid.look.pitch, frame.pitch - 0.06);
        assert.equal(rigid.roll, frame.roll);
        assert.ok(frame.wheels.every(w => w.surface !== "air"));
        return { ...frame, gaze: steady.look.pitch + 0.06, bank: steady.roll };
    });
}

test("the driver looks where the seat travels on a straight and evenly to either side in bends", t =>
{
    // Degrees from the gaze to the path of the eye, positive to the left.
    const drift = steer =>
    {
        const frames = ride(t, flat.height, () => ({ ...released, throttle: 0.32, steer })).slice(-61);
        const eyes = frames.map(frame => driverCamera(flat, { ...frame, camera: "cockpit" }).eye);
        return frames.slice(1).map(({ yaw }, i) =>
        {
            const heading = Math.atan2(eyes[i][0] - eyes[i + 1][0], eyes[i][2] - eyes[i + 1][2]);
            return wrapAngle(heading - yaw) * 180 / Math.PI;
        });
    };
    assert.ok(drift(0).every(angle => Math.abs(angle) < 0.05));
    // Ahead of the rear axle the seat moves further into the bend than the body points.
    const right = drift(0.5).at(-1);
    const left = drift(-0.5).at(-1);
    t.diagnostic(`Eye path from gaze: right ${right.toFixed(2)}, left ${left.toFixed(2)} degrees`);
    assert.ok(right < -0.5 && right > -4 && Math.abs(right + left) < 0.2);
});

test("a 12 cm bump compresses the springs and settles after a single rebound", t =>
{
    const frames = ride(t, (_, z) => Math.abs(z) < 1.5 ? 0.06 * (1 + Math.cos(Math.PI * z / 1.5)) : 0);
    const rest = frames.at(-1);
    const peak = Math.max(...frames.map(f => f.pitch));
    assert.ok(peak > 0.03 && Math.min(...frames.map(f => f.pitch)) < -0.02);
    assert.ok(Math.max(...frames.map(f => f.gaze)) < peak * 0.85);
    assert.ok(frames.some(f => f.wheels[0].travel > 0.16));
    const clear = frames.findIndex(f => f.z < -3.2);
    assert.ok(clear > 0 && clear < 100);
    assert.ok(frames.slice(clear + 24).every(f => Math.abs(f.y - rest.y) < 0.005 && Math.abs(f.pitch - rest.pitch) < 0.00175));
});

test("uneven washboard keeps tyre contact and softens quick changes of pitch", t =>
{
    const frames = ride(t, (x, z) => z <= 6 && z >= -14 ? 0.035 * Math.sin(Math.PI * z) * (1 + 0.3 * Math.sign(x)) : 0);
    const crossed = frames.filter(f => f.z < 4 && f.z > -12);
    assert.ok(crossed.length > 60);
    const change = key => crossed.slice(1).reduce((sum, f, i) => sum + Math.abs(f[key] - crossed[i][key]), 0);
    assert.ok(change("pitch") > 0.05 && change("gaze") < change("pitch") * 0.7);
    const roll = Math.max(...crossed.map(f => Math.abs(f.roll)));
    assert.ok(roll < 0.035);
    assert.ok(Math.max(...crossed.map(f => Math.abs(f.bank))) < roll * 0.4);
});

test("the driver holds the horizon through a long flat turn and settles on exit", t =>
{
    const frames = ride(t, flat.height, i => ({ ...released, throttle: 0.32, steer: i < 180 ? 0.5 : 0 }));
    for (const { roll, bank } of frames.slice(60, 180))
    {
        assert.ok(roll > 0.03 && bank > 0 && bank < roll * 0.4);
    }
    assert.ok(frames.slice(210).every(f => Math.abs(f.bank) < 0.00175));
});

test("alternating turns leave a smaller bank in both directions", t =>
{
    const frames = ride(t, flat.height, i => ({ ...released, throttle: 0.32, steer: i < 216 ? 0.72 * Math.sign(Math.sin(Math.PI * (i + 1) / 72)) : 0 }));
    for (const sign of [-1, 1])
    {
        const peak = Math.max(...frames.map(f => sign * f.roll));
        const bank = Math.max(...frames.map(f => sign * f.bank));
        assert.ok(peak > 0.04 && peak < 0.06);
        assert.ok(bank > peak * 0.2 && bank < peak * 0.4);
    }
});

test("the driver still sees the cross slope on an 18% bank", t =>
{
    const frames = ride(t, (x, z) => 0.18 * x * Math.max(0, Math.min(1, (6 - z) / 8, (z + 16) / 8)));
    const slope = frames.filter(f => f.z < -4 && f.z > -8);
    assert.ok(slope.length > 12);
    assert.ok(slope.every(f => f.roll > 0.15 && f.bank > f.roll * 0.55 && f.bank < f.roll));
});

test("hard braking keeps the nose dive visible and releases it at rest", t =>
{
    const frames = ride(t, flat.height, i => ({ ...released, brake: i < 115 ? 1 : 0 }));
    const stopped = frames.findIndex(f => f.speed < 0.1);
    assert.ok(stopped > 60 && stopped < 110);
    assert.ok(frames[60].pitch < -0.03 && frames[60].gaze < -0.03);
    assert.ok(frames.slice(stopped + 36).every(f => Math.abs(f.gaze - frames.at(-1).pitch) < 0.002));
});
