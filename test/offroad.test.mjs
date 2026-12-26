import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createDriving, driverCamera } from "../src/driving.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { groundSamples } from "../src/ground-samples.ts";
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
    const physics = createForestPhysics(jolt, ground, []);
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

// Launch along the road and hand over to the controls for five seconds at most.
function overturns(ground, samples, at, launch, steps, controls)
{
    const physics = createForestPhysics(jolt, ground, [], samples);
    const wagon = createVehicle(physics, ground, "offroad", { ...at, pitch: 0 });
    const step = input =>
    {
        wagon.input({ ...released, ...input });
        physics.step();
    };
    for (let i = 0; i < 60; i++) {step();}
    for (let i = 0; i < 1200 && wagon.speed() * 3.6 < launch; i++) {step({ throttle: 1 });}
    let over = false;
    for (let i = 0; i < steps && !over; i++)
    {
        step(controls(i, wagon));
        const { pitch, roll } = wagon.pose();
        over ||= Math.cos(pitch) * Math.cos(roll) < 0;
    }
    wagon.dispose();
    physics.dispose();
    return over;
}

test("full steering reversals slide on washboard instead of tipping", t =>
{
    const ground = { ...terrain, core: { x: -810, z: -65, radius: 118 } };
    const samples = groundSamples(ground);
    let tips = 0;
    let runs = 0;
    for (let speed = 45; speed <= 62; speed += 0.5)
    {
        for (const side of [-1, 1])
        {
            const reversal = i => ({ throttle: 0.3, steer: i < 32 ? side : i < 96 ? -side : 0 });
            tips += Number(overturns(ground, samples, { x: -810, z: 0, yaw: 0 }, speed, 180, reversal));
            runs++;
        }
    }
    t.diagnostic(`${tips} of ${runs} tipped`);
    // The wagon tipped in about one run in eight before its sideways grip was limited.
    assert.ok(tips <= 1);
});

test("leaving the road too fast into the steep bank still rolls the wagon", t =>
{
    const ground = { ...terrain, core: { x: 15, z: -10, radius: 60 } };
    const samples = groundSamples(ground);
    const rolls = [20, 30, 35, 40].filter(speed => overturns(ground, samples, { x: 0, z: 22, yaw: 0 }, speed, 300, (_, wagon) => ({
        throttle: wagon.speed() * 3.6 < speed ? 1 : 0,
        steer: Math.max(-1, Math.min(1, 2 * (wagon.pose().yaw + 0.35))),
    })));
    t.diagnostic(`rolled at ${rolls.join(", ")} km/h`);
    assert.ok(rolls.length > 0 && !rolls.includes(20));
});

test("all four tyres wade the ford and regain wet gravel", t =>
{
    // Drive 55 cm lakeward of the road centre so even the outboard pair gets wet.
    const { x, z } = terrain.home;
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
    const physics = createForestPhysics(jolt, ground, []);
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
        return { ...frame, eye: steady.eye, gaze: steady.look.pitch + 0.06, bank: steady.roll };
    });
}

test("the eye and chassis travel where the cockpit looks on level gravel", t =>
{
    const frames = ride(t, flat.height);
    for (const i of [30, 60, 90])
    {
        const a = frames[i - 1];
        const b = frames[i + 1];
        const centre = Math.atan2(a.x - b.x, a.z - b.z);
        const eye = Math.atan2(a.eye[0] - b.eye[0], a.eye[2] - b.eye[2]);
        for (const heading of [centre, eye])
        {
            assert.ok(Math.abs(wrapAngle(heading - frames[i].yaw)) < Math.PI / 18000);
        }
    }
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
    assert.ok(Math.max(...crossed.map(f => Math.abs(f.roll))) < 0.035);
});

test("alternating turns still bank the cabin in both directions", t =>
{
    const frames = ride(t, flat.height, i => ({ ...released, throttle: 0.32, steer: i < 216 ? 0.72 * Math.sign(Math.sin(Math.PI * (i + 1) / 72)) : 0 }));
    for (const sign of [-1, 1])
    {
        const peak = Math.max(...frames.map(f => sign * f.roll));
        const bank = Math.max(...frames.map(f => sign * f.bank));
        assert.ok(peak > 0.04 && peak < 0.06);
        assert.ok(bank > peak * 0.85 && bank < peak);
    }
});

test("hard braking keeps the nose dive visible and releases it at rest", t =>
{
    const frames = ride(t, flat.height, i => ({ ...released, brake: i < 115 ? 1 : 0 }));
    const stopped = frames.findIndex(f => f.speed < 0.1);
    assert.ok(stopped > 60 && stopped < 110);
    assert.ok(frames[60].pitch < -0.03 && frames[60].gaze < -0.03);
    assert.ok(frames.slice(stopped + 36).every(f => Math.abs(f.gaze - frames.at(-1).pitch) < 0.002));
});
