import assert from "node:assert/strict";
import { test } from "node:test";

import { createTerrain } from "../src/terrain.ts";
import { back, createVehicleDirt } from "../src/vehicle-dirt.ts";
import { flow, footing } from "../src/wheel-spray.ts";

// Driving leaves dust or mud on the 4×4 by what its wheels run over, and the weather changes it.

const terrain = createTerrain(1, "shelf");
const open = { pools: true, hollow: () => 0, shelter: () => 0 };
const rolling = { road: 12, speed: 12, drift: 0 };
const still = { dust: 0, grit: 0.8, film: 0, pool: 0, ford: 0, waterline: 0, light: 1 };
const puddle = { ...still, film: 1, pool: 1 };
const ford = { ...still, film: 1, ford: 0.3 };

/** Follows the first stretch of road for some seconds, one wheel a step as the 4×4 does. */
function along(dirt, seconds, level)
{
    for (let i = 0; i < seconds * 60; i++)
    {
        const wheel = i % 4;
        const { x, z, yaw } = terrain.roadPoint(10 + i / 5 % 250);
        const lane = wheel % 2 ? 0.91 : -0.91;
        const ground = footing(terrain, x + Math.cos(yaw) * lane, z - Math.sin(yaw) * lane, { level, ...open });
        dirt.throwUp(wheel, 4 / 60, flow(rolling, ground), ground);
        dirt.weather(1 / 60, 0, 12);
    }
    return structuredClone(dirt.state());
}
const weather = (dirt, seconds, rain, step = 1) =>
{
    for (let i = 0; i < seconds / step; i++) {dirt.weather(step, rain, 0);}
    return structuredClone(dirt.state());
};

test("a dry kilometre leaves dust, most of it at the back, and a wet one leaves wet mud", () =>
{
    const dry = along(createVehicleDirt(0), 83, 0);
    assert.ok(dry.mud.every(mud => mud < 0.05), String(dry.mud));
    assert.ok(dry.dust[back] > dry.dust[2] && dry.dust[2] > dry.dust[0] && dry.dust[0] > 0.2, String(dry.dust));
    const wet = along(createVehicleDirt(0), 83, 0.5);
    assert.ok(wet.mud.every(mud => mud > 0.5) && wet.wet.every(amount => amount > 0.8), String(wet.mud));
    assert.ok(wet.dust.every(dust => dust < 0.05), String(wet.dust));
});

test("a puddle under the left wheels dirties only that side and the back", () =>
{
    const dirt = createVehicleDirt(0);
    for (const wheel of [0, 2]) {dirt.throwUp(wheel, 0.4, flow(rolling, puddle), puddle);}
    const { mud, wet } = dirt.state();
    assert.ok(mud[0] > 0.01 && mud[2] > 0.01 && mud[back] > 0 && wet[0] > 0.3);
    assert.deepEqual([mud[1], mud[3], wet[1], wet[3]], [0, 0, 0, 0]);
});

test("mud reaches the bonnet from a fast puddle, mostly on that side, and never from a slow drive", () =>
{
    const through = (speed, ground) =>
    {
        const dirt = createVehicleDirt(0);
        dirt.throwUp(0, 4 / speed, flow({ road: speed, speed, drift: 0 }, ground), ground);
        return [...dirt.state().splash];
    };
    const [left, right] = through(12, puddle);
    assert.ok(left > 0.08 && right > 0 && right < left / 4, `${left} ${right}`);
    for (const ground of [puddle, { ...still, film: 1 }, still]) {assert.deepEqual(through(3.5, ground), [0, 0]);}
    assert.deepEqual(through(12, still), [0, 0], "dry gravel");
    assert.ok(through(12, ford)[0] < left, "lake water is cleaner");
    // Rain clears it before the sides.
    const { splash, mud } = weather(createVehicleDirt(1), 600, 0.5);
    assert.ok(splash[0] < 0.25 && splash[0] / 0.7 < mud[0], `${splash} ${mud}`);
});

test("mud dries while parked, rain washes dust before mud, and a ford rinses both", () =>
{
    const dirt = createVehicleDirt(0);
    const fresh = along(dirt, 40, 0.5);
    const later = weather(dirt, 600, 0);
    assert.ok(later.wet[0] < 0.1);
    assert.deepEqual(later.mud, fresh.mud);

    const washed = weather(createVehicleDirt(1), 300, 0.6);
    assert.ok(washed.wet[0] > 0.9 && washed.film < washed.dust[0] && washed.dust[0] < washed.mud[0] && washed.mud[0] < 1, JSON.stringify(washed));

    const crossing = createVehicleDirt(1);
    for (let wheel = 0; wheel < 4; wheel++) {crossing.throwUp(wheel, 3, flow({ ...rolling, road: 4, speed: 4 }, ford), ford);}
    const { mud, dust, wet } = crossing.state();
    assert.ok(mud[0] < 0.05 && dust[0] < 0.05 && wet[0] > 0.9 && mud[back] < 1);
});

test("the length of the steps makes no difference, and a reset goes back to the start", () =>
{
    const [fine, coarse] = [0.1, 2].map(step => weather(createVehicleDirt(0.7), 120, 0.4, step));
    for (const kind of ["mud", "dust", "wet"]) {assert.ok(Math.abs(fine[kind][0] - coarse[kind][0]) < 1e-9, kind);}
    const dirt = createVehicleDirt(0.3);
    const start = structuredClone(dirt.state());
    along(dirt, 5, 1);
    dirt.reset();
    assert.deepEqual(dirt.state(), start);
});
