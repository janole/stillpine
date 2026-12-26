import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createForestPhysics } from "../src/forest-physics.ts";
import { createTerrain } from "../src/terrain.ts";
import { createVehicle, released } from "../src/vehicle.ts";
import { buildTile, span, tileAt } from "../src/world-tile.ts";

const jolt = await initJolt();
const terrain = createTerrain(1);
const full = { ...released, throttle: 1 };
const brake = { ...released, brake: 1 };

test("60 km/h stops on the straight and the wet marsh road, and peak speed before the bend", t =>
{
    const physics = createForestPhysics(jolt, terrain, []);
    t.after(() => physics.dispose());
    const add = (x, z) => physics.addTile(buildTile(terrain, tileAt(terrain, x, z)).grid.samples, []);
    for (let z = 130; z < 800; z += span) {add(0, z);}
    for (let x = 40; x < 160; x += span) {add(x, 360);}

    function stop(kind, x, z, yaw, surface)
    {
        const car = createVehicle(physics, terrain, kind, { x, z, yaw, pitch: 0 });
        for (let i = 0; i < 900 && car.speed() < 60 / 3.6; i++)
        {
            car.input(full);
            physics.step();
        }
        const start = car.state();
        assert.ok(start.speed * 3.6 >= 60 && start.speed * 3.6 < 60.3);
        for (let i = 0; i < 360 && car.speed() > 0.1; i++)
        {
            assert.ok(car.state().wheels.every(w => w.surface === surface));
            car.input(brake);
            physics.step();
        }
        const end = car.state();
        assert.ok(end.speed <= 0.1);
        car.dispose();
        return Math.hypot(end.x - start.x, end.z - start.z);
    }

    const dry = stop("car", 0, 790, 0, "smooth gravel");
    const wet = stop("car", 45, 360, -Math.PI / 2, "wet gravel");
    t.diagnostic(`Estate 60 km/h to rest: dry ${dry.toFixed(2)} m, wet ${wet.toFixed(2)} m`);
    assert.ok(dry > 16 && dry < 23);
    assert.ok(wet > dry * 1.2 && wet < 34);

    // The wagon stops in about 16.5 or 19 m depending on where along the road it brakes. Average several starts.
    const stops = Array.from({ length: 12 }, (_, i) => stop("offroad", 0, 790 - 1.7 * i, 0, "smooth gravel"));
    const wagonDry = stops.reduce((sum, metres) => sum + metres, 0) / stops.length;
    const wagonWet = stop("offroad", 45, 360, -Math.PI / 2, "wet gravel");
    t.diagnostic(`Wagon 60 km/h to rest: dry mean ${wagonDry.toFixed(2)} m, wet ${wagonWet.toFixed(2)} m`);
    assert.ok(wagonDry > 17 && wagonDry < 22);
    assert.ok(wagonWet > wagonDry * 1.1 && wagonWet < 30);

    const car = createVehicle(physics, terrain, "car", { x: 0, z: 790, yaw: 0, pitch: 0 });
    let peak = 0;
    let gear = 0;
    for (let i = 0; i < 2700 && car.pose().z > 10; i++)
    {
        // Follow x = 0 through the crown and cross roads at full throttle.
        const { x, yaw, speed, gear: current } = car.state();
        assert.ok(Math.abs(x) < 1);
        const error = yaw - Math.atan2(x, Math.max(7, speed * 0.6));
        car.input({ ...full, steer: Math.max(-1, Math.min(1, error * 3)) });
        physics.step();
        peak = Math.max(peak, car.speed());
        gear = Math.max(gear, current);
    }
    t.diagnostic(`790 to 10 m along z: peak ${(peak * 3.6).toFixed(1)} km/h, gear ${gear}`);
    assert.ok(car.pose().z <= 10 && gear >= 3);
    assert.ok(peak * 3.6 > 100 && peak * 3.6 < 130);
    car.dispose();
});

// Hold grade and surface constant to isolate the tyres from ruts and relief.
function level(t, x, z)
{
    const ground = {
        ...terrain, core: { x: 0, z: 0, radius: 65 }, height: () => 0,
        surface: () => terrain.surface(x, z), bog: () => terrain.bog(x, z),
    };
    const physics = createForestPhysics(jolt, ground, []);
    const car = createVehicle(physics, ground, "car", { x: 0, z: 50, yaw: 0, pitch: 0 });
    t.after(() =>
    {
        car.dispose();
        physics.dispose();
    });
    function step(input)
    {
        car.input(input);
        physics.step();
    }
    return { car, step };
}

test("front tyres pull away progressively slower on wet gravel, moss and mud", t =>
{
    function launch(x, z, surface)
    {
        const { car, step } = level(t, x, z);
        for (let i = 0; i < 120; i++) {step(full);}
        const { wheels, speed } = car.state();
        assert.ok(wheels.every(w => w.surface === surface));
        assert.ok(wheels.slice(2).every(w => Math.abs(w.slip) < 0.05));
        if (surface === "mud") {assert.ok(wheels.slice(0, 2).every(w => w.slip > 1));}
        return speed;
    }
    const dry = launch(0, 700, "smooth gravel");
    const wet = launch(100, 360, "wet gravel");
    const moss = launch(12, 700, "moss");
    const mud = launch(295, 370, "mud");
    assert.ok(dry > wet && wet > moss && moss > mud && mud > 0);
});

test("hard steering rolls the estate and runs wide, a short handbrake pull rotates it and recovers", t =>
{
    function corner(slide)
    {
        const { car, step } = level(t, 0, 700);
        for (let i = 0; i < 600 && car.speed() < 15; i++) {step(full);}
        assert.ok(car.speed() >= 15);
        for (let i = 0; i < 60; i++)
        {
            step({ ...released, throttle: 0.25, steer: 1, handbrake: slide && i >= 20 && i < 44 });
            if (slide && i === 40) {assert.ok(car.state().wheels.slice(2).every(w => w.slip < -0.9));}
        }
        const turn = car.state();
        const before = car.pose();
        step(released);
        const after = car.pose();
        const sideslip = Math.atan2(after.x - before.x, before.z - after.z) + before.yaw;
        for (let i = 0; i < 90; i++) {step(released);}
        const settled = car.pose();
        assert.ok(Math.abs(settled.roll) < 0.01 && Math.abs(settled.yaw) < 1);
        return { turn, sideslip, yawRate: (before.yaw - after.yaw) * 60 };
    }
    const normal = corner(false);
    const slide = corner(true);
    const { wheels, roll, speed } = normal.turn;
    assert.ok(roll > 0.05 && roll < 0.2 && wheels[0].travel > wheels[1].travel);
    const wheelbase = wheels[2].centre.z - wheels[0].centre.z;
    const idealRate = speed * Math.tan(-wheels[0].steer) / wheelbase;
    assert.ok(normal.yawRate > 0 && normal.yawRate < idealRate * 0.8);
    assert.ok(slide.turn.yaw < normal.turn.yaw - 0.04);
    assert.ok(slide.sideslip < -0.02 && slide.sideslip > -0.15);
});
