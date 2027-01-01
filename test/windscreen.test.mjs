import assert from "node:assert/strict";
import { test } from "node:test";

import { Box3, PerspectiveCamera, Vector3 } from "three/webgpu";

import { createBoard, readFx } from "../src/fx.ts";
import { createDrops } from "../src/glass-drops.ts";
import { createWeather } from "../src/precipitation.ts";
import { techniques } from "../src/techniques.ts";
import { createWagon } from "../src/wagon.ts";
import { spruce } from "../src/wagon-look.ts";
import { createWipers, passes, wiperBlade, wiperPace, wiperPivots, wiperTurns } from "../src/wipers.ts";

// The wipers' timing and reach, how drops land, run, dry and are wiped, and the 4×4 that carries them.

const pane = { left: -0.9, right: 0.9, bottom: -0.224, top: 0.23, wiped: true, catches: 1, lean: 0, air: x => [0.6 * x, 1] };
const step = 1 / 60;

/** Lets it rain for some seconds, with or without wipers. */
function pour(drops, seconds, { rain = 1, speed = 0, wipers } = {})
{
    for (let i = 0; i < Math.round(seconds / step); i++)
    {
        const from = wipers?.angle() ?? 0;
        wipers?.advance(step, rain);
        drops.advance(step, { rain, speed, blades: wipers && { from, to: wipers.angle() } });
    }
}

/** What is drawn: x, y, radius, seed. */
function drawn(drops)
{
    const places = new Float32Array(5000 * 4);
    drops.write(places, new Float32Array(5000 * 4));
    return Array.from({ length: drops.count() }, (_, i) => places.slice(i * 4, i * 4 + 4));
}

test("the wipers rest in drizzle, keep going in rain, hurry in a downpour and finish their sweep", () =>
{
    assert.ok(wiperPace(0.05).rest > wiperPace(0.3).rest && wiperPace(0.5).rest === 0);
    assert.ok(wiperPace(1).sweep < wiperPace(0.5).sweep);
    const sweeps = load =>
    {
        const wipers = createWipers();
        for (let i = 0; i < 60 / step; i++) {wipers.advance(step, load);}
        return wipers.sweeps();
    };
    assert.equal(sweeps(0), 0);
    assert.ok(sweeps(0.1) > 5 && sweeps(0.1) < 15 && sweeps(0.5) > 40 && sweeps(1) > 60);
    const wipers = createWipers();
    while (wipers.angle() < 1.5) {wipers.advance(step, 0.6);}
    let far = 0;
    for (let i = 0; i < 2 / step; i++)
    {
        wipers.advance(step, 0);
        far = Math.max(far, wipers.angle());
    }
    assert.ok(far > wiperTurns.far - 0.01);
    assert.equal(wipers.angle(), wiperTurns.parked);
    assert.equal(wipers.sweeps(), 1);
});

test("the blades stay on the glass, clear of the pillars and of each other", () =>
{
    const tips = angle => wiperPivots.map(pivot => [pivot + Math.cos(angle) * wiperBlade.to, wiperBlade.foot + Math.sin(angle) * wiperBlade.to]);
    for (let angle = wiperTurns.parked; angle <= wiperTurns.far; angle += 0.01)
    {
        const [left, right] = tips(angle);
        for (const [x, y] of [left, right]) {assert.ok(Math.abs(x) < pane.right && y > pane.bottom && y < pane.top, `${angle}`);}
        // Parallel blades keep their distance across, which is largest where they lie flat.
        assert.ok((wiperPivots[1] - wiperPivots[0]) - (wiperBlade.to - wiperBlade.from) * Math.abs(Math.cos(angle)) > 0.05);
    }
});

test("a blade takes the drops it passes and leaves those outside its arc", () =>
{
    const drops = createDrops(pane, 1, 5000);
    const [corner, middle] = [[0.88, 0.2], [wiperPivots[0], 0]];
    drops.land(...corner, 0.0015);
    drops.land(...middle, 0.0015);
    assert.ok(passes(...middle, 1.5, 1.6) && passes(...middle, 1.6, 1.5) && !passes(...middle, 1, 1.5) && !passes(...corner, 0, Math.PI));
    drops.advance(step, { rain: 0, speed: 0, blades: { from: 1.5, to: 1.6 } });
    const left = drawn(drops).filter(([, , radius]) => radius > 0.001);
    assert.equal(left.length, 1);
    assert.ok(Math.abs(left[0][0] - corner[0]) < 1e-6);
});

test("small drops stick, large ones run down and leave a trail, and speed drives them up and outwards", () =>
{
    const still = createDrops(pane, 1, 5000);
    still.land(0.3, 0.1, 0.0012);
    still.land(0.5, 0.1, 0.0052);
    pour(still, 0.5, { rain: 0 });
    const after = drawn(still);
    assert.ok(after.some(([x, y]) => Math.abs(x - 0.3) < 1e-6 && Math.abs(y - 0.1) < 1e-6));
    const beads = after.filter(([x]) => Math.abs(x - 0.5) < 0.1);
    assert.ok(beads.length > 3 && Math.min(...beads.map(([, y]) => y)) < 0.08);
    const moved = speed =>
    {
        const drops = createDrops(pane, 1, 5000);
        drops.land(0.5, 0, 0.0056);
        pour(drops, 0.3, { rain: 0, speed });
        const [x, y] = drawn(drops).sort((a, b) => b[2] - a[2])[0];
        return [x - 0.5, y];
    };
    assert.ok(moved(6)[1] > moved(0)[1]);
    assert.ok(moved(50 / 3.6)[1] > 0.003 && moved(50 / 3.6)[0] > 0.001);
});

test("drops that meet become one", () =>
{
    const drops = createDrops(pane, 1, 5000);
    drops.land(0, 0, 0.0015);
    drops.land(0.001, 0, 0.0015);
    assert.equal(drops.count(), 1);
    assert.ok(Math.abs(drawn(drops)[0][2] - 0.0015 * Math.cbrt(2)) < 1e-7);
});

test("rain follows its seed, thins out in the arcs, stays in bounds and dries", () =>
{
    const fresh = () =>
    {
        const drops = createDrops(pane, 7, 5000);
        pour(drops, 6, { wipers: createWipers() });
        return drops;
    };
    const drops = fresh();
    assert.deepEqual(drawn(drops), drawn(fresh()));
    const all = drawn(drops);
    assert.ok(all.every(([x, y, radius]) => x >= pane.left && x <= pane.right && y >= pane.bottom && y <= pane.top && radius < 0.007));
    // The same size of patch in the driver's arc and in the corner beyond it.
    const water = (x, y) => all.filter(at => Math.abs(at[0] - x) < 0.04 && Math.abs(at[1] - y) < 0.04).reduce((sum, at) => sum + at[2] ** 2, 0);
    assert.ok(water(-0.65, 0) < 0.5 * water(-0.85, 0.185), `${water(-0.65, 0)} ${water(-0.85, 0.185)}`);
    pour(drops, 300, { rain: 0 });
    assert.equal(drops.count(), 0);
    drops.clear();
    pour(drops, 6, { wipers: createWipers() });
    assert.deepEqual(drawn(drops), all);
});

test("the 4×4 rains on from the seat alone, wipes in every view and clears for a new run", () =>
{
    const model = createWagon({ paint: spruce, seed: 1 }, true);
    const fx = createBoard(techniques, readFx(techniques, ""), "webgpu");
    const weather = createWeather({ kind: "off", intensity: 0.8 });
    const glass = model.glass({ camera: new PerspectiveCamera(), fx, sceneCopy: () => undefined, weather });
    let time = 5;
    const vehicle = { occupied: true, camera: "cockpit", speed: 0, run: 0 };
    const pass = (seconds, change = {}) =>
    {
        Object.assign(vehicle, change);
        for (let i = 0; i < Math.round(seconds * 60); i++) {glass.update(vehicle, time += step);}
        return glass.state();
    };
    const total = ({ drops }) => drops.reduce((sum, count) => sum + count, 0);
    assert.deepEqual([total(pass(2)), pass(0).wiper.sweeps], [0, 0]);
    weather.choose({ kind: "rain", intensity: 0.8 });
    const wet = pass(3);
    assert.ok(wet.drops.every(count => count > 0) && wet.wiper.sweeps > 1);
    glass.update(vehicle, time);
    assert.deepEqual(glass.state(), wet, "a paused frame repeats");
    const { sweeps } = wet.wiper;
    const chase = pass(3, { camera: "chase" });
    assert.ok(chase.wiper.sweeps > sweeps);
    assert.deepEqual(chase.drops, wet.drops);
    assert.ok(total(pass(1 / 60, { camera: "cockpit", run: 1 })) < 60);
    assert.equal(pass(0).wiper.sweeps, 0);
    fx.set("windscreen", "off");
    const wipers = [];
    model.body.traverse(object => { if (object.name === "Wiper") {wipers.push(object);} });
    assert.ok(wipers.length === 2 && wipers.every(({ visible }) => !visible));
});

test("the turning arms clear the bonnet, the pillars and the roof", () =>
{
    const { body } = createWagon({ paint: spruce, seed: 1 }, false, { sculpted: true });
    body.updateMatrixWorld(true);
    const wipers = [];
    body.traverse(object => { if (object.name === "Wiper") {wipers.push(object);} });
    const corner = new Vector3();
    for (let angle = wiperTurns.parked; angle <= wiperTurns.far; angle += 0.05)
    {
        for (const wiper of wipers)
        {
            wiper.rotation.z = angle;
            wiper.updateMatrixWorld(true);
            const points = wiper.geometry.getAttribute("position");
            const box = new Box3();
            for (let i = 0; i < points.count; i++) {box.expandByPoint(corner.fromBufferAttribute(points, i).applyMatrix4(wiper.matrixWorld));}
            assert.ok(box.min.x > -0.909 && box.max.x < 0.909, `pillar ${angle}`);
            assert.ok(box.min.y > 0.15 && box.max.y < 0.65, `bonnet and roof ${angle} ${box.min.y}`);
        }
    }
});
