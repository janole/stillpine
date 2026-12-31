import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createDriving } from "../src/driving.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { standingAt } from "../src/standing-spots.ts";
import { createTerrain } from "../src/terrain.ts";
import { released, vehicles } from "../src/vehicle.ts";
import { alive } from "../src/spray-ring.ts";
import { cloudKinds, createWheelSpray, flow, footing, mostClouds, mostFlecks } from "../src/wheel-spray.ts";

const terrain = createTerrain(1, "shelf");
const jolt = await initJolt();
const open = { hollow: () => 0, shelter: () => 0 };
const dry = { level: 0, pools: true, ...open };
const wet = { level: 1, pools: true, ...open };
const gas = { ...released, throttle: 1 };

/** Every point of the first stretch of road, at a lane. */
function* road(lane)
{
    for (let along = 5; along < 60; along += 0.25)
    {
        const { x, z, yaw } = terrain.roadPoint(along);
        yield { x: x + Math.cos(yaw) * lane, z: z - Math.sin(yaw) * lane };
    }
}

/** Drives `kind` along and hands every step to the spray. */
function drive(t, kind, moisture)
{
    const physics = createForestPhysics(jolt, terrain, []);
    const spray = createWheelSpray(1, terrain, vehicles[kind]);
    let latest;
    const driver = createDriving(physics, terrain, [], kind, undefined, [({ read, seconds, stepSeconds, run }) =>
    {
        latest = { state: read(), seconds };
        spray.follow(run, seconds);
        spray.step(latest.state, seconds, stepSeconds, moisture);
    }]);
    t.after(() =>
    {
        driver.dispose();
        physics.dispose();
    });
    return { driver, spray, latest: () => latest, pieces: () => spray.flecks.written + spray.clouds.written };
}

test("dry gravel gives dust, a wet road water and dark grit, a pool a fan", () =>
{
    const rolling = { road: 14, speed: 14, drift: 0 };
    const [at] = road(0.8);
    const dusty = flow(rolling, footing(terrain, at.x, at.z, dry));
    assert.ok(dusty.dust > 0 && dusty.grit > 0);
    assert.equal(dusty.sheets, 0);
    const covered = flow(rolling, footing(terrain, at.x, at.z, { ...dry, snow: 1 }));
    assert.ok(covered.dust === 0 && covered.grit === 0, "snow keeps the gravel down");
    const soaked = [...road(0.8)].map(({ x, z }) => footing(terrain, x, z, wet));
    assert.ok(soaked.every(ground => ground.dust === 0 && ground.film > 0.5));
    // The water in the tracks is broken, not one long strip.
    assert.ok(soaked.some(ground => ground.pool > 0.9) && soaked.some(ground => ground.pool === 0));
    const [pool, bare] = [soaked.find(ground => ground.pool > 0.9), soaked.find(ground => ground.pool === 0)].map(ground => flow(rolling, ground));
    assert.ok(pool.drops > 2 * bare.drops && pool.fan > bare.fan && pool.sheets > 0 && bare.sheets === 0);
    assert.ok(bare.grit > pool.grit);
    // Without the puddles technique no water stands, so none is thrown from it.
    assert.ok([...road(0.8)].every(({ x, z }) => footing(terrain, x, z, { ...wet, pools: false }).pool === 0));
});

test("water stands in the wheel tracks before it stands between them", () =>
{
    const spot = { x: 3, z: 4, along: 20, edge: -1.5, shore: 20, shelter: 0, hollow: 0 };
    let [track, middle] = [0, 0];
    for (let along = 0; along < 100; along++)
    {
        track += standingAt({ ...spot, lane: 0.82, along }, 0.9);
        middle += standingAt({ ...spot, lane: 0, along }, 0.9);
    }
    assert.ok(track > 5 * middle);
    assert.equal(standingAt({ ...spot, lane: 0.82 }, 0), 0);
});

test("a sliding tyre throws more than a rolling one, a resting one nothing", () =>
{
    const [at] = road(0.8);
    for (const ground of [footing(terrain, at.x, at.z, dry), footing(terrain, at.x, at.z, wet)])
    {
        const { fan, ...rest } = flow({ road: 0, speed: 0, drift: 0 }, ground);
        assert.ok(fan > 0 && Object.values(rest).every(rate => rate === 0));
        const [rolls, locks, spins] = [[8, 8], [8, 0], [1, 9]].map(([over, speed]) => flow({ road: over, speed, drift: 0 }, ground).grit);
        assert.ok(locks > rolls && spins > rolls);
    }
});

test("the ford throws from the lake's surface", () =>
{
    let deepest = { ford: 0 };
    for (let x = 80; x < 125; x += 0.5) {for (let z = 14; z < 18; z += 0.5)
    {
        const ground = footing(terrain, x, z, dry);
        if (ground.ford > deepest.ford) {deepest = { ...ground, x, z };}
    }}
    assert.ok(deepest.ford > 0.1, `ford ${deepest.ford}`);
    assert.equal(deepest.dust, 0);
    const spray = createWheelSpray(1, terrain, vehicles.offroad);
    const { x, z } = deepest;
    const tread = { x, y: terrain.height(x, z), z, ax: 1, az: 0, road: 9, speed: 9, drift: 0 };
    spray.step({ wheels: [{ tread }, {}] }, 1, 1 / 60, dry);
    assert.ok(spray.flecks.written > 5);
    for (let i = 0; i < spray.flecks.written; i++) {assert.ok(spray.flecks.origin[i * 4 + 1] >= deepest.waterline);}
});

test("a wheel in the air throws nothing", () =>
{
    const spray = createWheelSpray(1, terrain, vehicles.offroad);
    for (let i = 0; i < 60; i++) {spray.step({ wheels: [{ tread: undefined }, { tread: undefined }] }, i / 60, 1 / 60, wet);}
    assert.equal(spray.flecks.written + spray.clouds.written, 0);
});

for (const kind of ["offroad", "car"])
{
    test(`${kind}: spray follows from the drive alone, dies after a stop and clears on a reset`, t =>
    {
        const runs = [60, 144].map(rate =>
        {
            const run = drive(t, kind, dry);
            assert.ok(run.driver.enter(terrain.roadPoint(terrain.walk.start + 3.5)));
            for (let i = 0; i < 4 * rate; i++) {run.driver.advance(1 / rate, gas);}
            return run;
        });
        const [{ driver, spray, latest, pieces }, other] = runs;
        const shared = Math.min(spray.clouds.written, other.spray.clouds.written, mostClouds) * 4;
        assert.ok(shared > 40);
        assert.deepEqual(spray.clouds.origin.slice(0, shared), other.spray.clouds.origin.slice(0, shared));
        const kinds = new Set(Array.from({ length: shared / 4 }, (_, i) => spray.clouds.air[i * 4]));
        assert.ok(kinds.has(cloudKinds.dust));
        for (let i = 0; i < 10 * 60; i++) {driver.advance(1 / 60, { ...released, brake: driver.state().speed > 0.3 ? 1 : 0, handbrake: true });}
        const seconds = spray.since(latest().seconds);
        assert.equal(alive(spray.flecks, seconds) + alive(spray.clouds, seconds), 0);
        const before = pieces();
        for (let i = 0; i < 60; i++) {driver.advance(1 / 60, { ...released, handbrake: true });}
        assert.equal(pieces(), before);
        driver.right();
        driver.advance(1 / 60, released);
        assert.equal(pieces(), 0);
    });

    test(`${kind}: the scripted drive is the same with and without spray`, t =>
    {
        const { driver } = drive(t, kind, wet);
        const physics = createForestPhysics(jolt, terrain, []);
        const plain = createDriving(physics, terrain, [], kind);
        t.after(() =>
        {
            plain.dispose();
            physics.dispose();
        });
        for (const each of [driver, plain]) {each.drive(14);}
        assert.deepEqual(driver.state(), plain.state());
    });
}

test("two rings bound the spray however hard the wheels throw", () =>
{
    const spray = createWheelSpray(1, terrain, vehicles.offroad);
    const [at] = road(0.8);
    const tread = { x: at.x, y: terrain.height(at.x, at.z), z: at.z, ax: 1, az: 0, road: 30, speed: 60, drift: 5 };
    for (let i = 0; i < 1200; i++) {spray.step({ wheels: [{ tread }, { tread }, { tread }, { tread }] }, i / 60, 1 / 60, wet);}
    assert.ok(spray.flecks.written > mostFlecks);
    assert.ok(alive(spray.flecks, 20) <= mostFlecks && alive(spray.clouds, 20) <= mostClouds);
    assert.ok(spray.flecks.launch.every(Number.isFinite) && spray.clouds.origin.every(Number.isFinite));
});
