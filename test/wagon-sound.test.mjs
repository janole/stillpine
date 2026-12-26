import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createDriving } from "../src/driving.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { createTerrain } from "../src/terrain.ts";
import { released } from "../src/vehicle.ts";
import { wagonCues } from "../src/wagon-sound.ts";

const jolt = await initJolt();
const terrain = createTerrain(1, "shelf");
const gas = { ...released, throttle: 1 };

function setup(t, trunks = [], height = () => 0)
{
    const ground = {
        ...terrain, core: { x: 0, z: 0, radius: 64 }, height, shore: () => 10,
        roadPoint: along => ({ x: 0, z: 3.5 - along, yaw: 0 }),
        surface: () => terrain.surface(0, 700),
    };
    const physics = createForestPhysics(jolt, ground, trunks.map(({ x, z, radius }) => ({
        kind: "trunk", x, z, y: 0, length: 10, bottomRadius: radius, topRadius: radius,
    })));
    const driver = createDriving(physics, ground, trunks, "offroad");
    t.after(() =>
    {
        driver.dispose();
        physics.dispose();
    });
    assert.ok(driver.enter({ x: 0, z: 0 }));
    const cues = wagonCues(trunks);
    const run = (steps, dt = 1 / 60) => Array.from({ length: steps }, () =>
    {
        driver.advance(dt, gas);
        const frame = driver.frame();
        return { ...frame, ...cues(frame) };
    });
    return { driver, run };
}

test("the automatic unloads both voices while it shifts and pulls again in second", t =>
{
    const { run } = setup(t);
    const frames = run(305);
    const shift = frames.findIndex(f => f.shifting && f.gear === 2);
    assert.ok(shift > 0);
    const before = frames[shift - 1];
    const during = frames[shift];
    const after = frames.at(-1);
    assert.ok(before.whine > 0 && after.whine > 0);
    assert.ok(during.engine < before.engine / 2 && during.whine === 0);
    assert.ok(after.engine > during.engine && after.rate < before.rate);
    assert.ok(frames.every(f => !f.bump && !f.hit));
});

test("stationary wheelspin scrubs without rolling, airborne wheels make no tyre noise", t =>
{
    const { run } = setup(t);
    const [frame] = run(1);
    const cues = wagonCues([]);
    const contact = (surface, speed, scrub) => cues({
        ...frame, speed, wheels: frame.wheels.map(wheel => ({ ...wheel, surface, scrub })),
    });
    const spin = contact("smooth gravel", 0, 6);
    const coast = contact("smooth gravel", 8, 0);
    assert.ok(spin.scrub > 0 && !spin.gravel && !spin.rolling);
    assert.ok(!coast.scrub && coast.gravel && coast.rolling);
    assert.ok(contact("wet gravel", 8, 0).gravel < coast.gravel);
    assert.equal(contact("moss", 8, 0).gravel, 0);
    const air = contact("air", 8, 8);
    assert.ok(!air.scrub && !air.gravel && !air.rolling);
});

for (const hz of [30, 60, 120])
{
    test("one trunk strike despite sustained wheelspin at " + hz + " Hz", t =>
    {
        const { run } = setup(t, [{ x: 0, z: -7, radius: 0.45 }]);
        const frames = run(3 * hz, 1 / hz);
        assert.equal(frames.filter(f => f.hit).length, 1);
        assert.ok(frames.some(f => f.scrub > 0.2 && !f.rolling));
    });
}

test("washboard compressions give separated thumps without a collision", t =>
{
    const { run } = setup(t, [], (_, z) => z < -6 ? 0.045 * Math.sin(z * 3.93) : 0);
    const frames = run(240);
    const bumps = frames.filter(f => f.bump);
    assert.ok(bumps.length > 2);
    assert.ok(bumps.every((f, i) => !i || f.seconds - bumps[i - 1].seconds >= 0.219));
    assert.ok(frames.every(f => !f.hit));
});

test("recovery and replay start fresh, and the script parks while still occupied", t =>
{
    const { driver } = setup(t);
    const first = driver.frame();
    driver.right();
    assert.notEqual(driver.frame().run, first.run);
    driver.drive(14);
    const end = driver.frame();
    assert.ok(end.occupied && !end.running);
    driver.drive(3);
    assert.ok(driver.frame().running && driver.frame().run !== end.run);
    driver.park();
    assert.equal(driver.frame().running, false);
});
