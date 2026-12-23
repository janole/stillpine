import assert from "node:assert/strict";
import { test } from "node:test";

import { wantsHud } from "../src/hud.ts";
import { hudSize } from "../src/hud-canvas.ts";
import { instrumentsPart, slipping, steadySpeed } from "../src/hud-instruments.ts";
import { nextMode } from "../src/hud-modes.ts";
import { createMotion, stepFade } from "../src/hud-motion.ts";
import { looks } from "../src/looks.ts";
import { readSettings, viewSearch } from "../src/settings.ts";

test("the look and the HUD's mode read from the address and write back without defaults", () =>
{
    const plain = readSettings("?look=neon&hud=huge");
    assert.deepEqual([plain.look, plain.hud], ["blend", "full"]);
    assert.equal(viewSearch("?seed=2&look=rally&hud=off", plain), "?seed=2");
    const chosen = readSettings("?look=hologram&hud=minimal");
    assert.equal(viewSearch("", chosen), "?look=hologram&hud=minimal");
});

test("H steps through full, minimal and off", () =>
{
    assert.deepEqual(["full", "minimal", "off"].map(nextMode), ["minimal", "off", "full"]);
});

test("views, the scripted walk and named vehicles go without the HUD unless asked", () =>
{
    const wants = search => wantsHud(search, readSettings(search));
    assert.ok(wants(""));
    assert.ok(wants("?off=vehicle"));
    for (const search of ["?view=bend", "?route", "?vehicle=offroad", "?vehicle=car&drive"])
    {
        assert.ok(!wants(search), search);
        assert.ok(wants(`${search}&on=hud`), search);
    }
    assert.ok(!wants("?off=hud"));
});

test("HUD units scale with the window", () =>
{
    assert.deepEqual(hudSize(1600, 900, 3), { width: 1600, height: 900, unit: 1, ratio: 2 });
    assert.equal(hudSize(3200, 1800, 1).unit, 2);
    assert.equal(hudSize(1600, 720, 1).unit, 0.8);
    assert.equal(hudSize(320, 240, 1).unit, 0.5);
});

test("instruments sweep in, lean away from braking and cornering, and stay put when still", () =>
{
    const run = still =>
    {
        const motion = createMotion();
        // Braking at 5 m/s² in a left turn.
        for (let i = 0; i <= 120; i++) {motion.step(1 / 60, { speed: 20 - i / 12, yaw: i / 200, seconds: i / 60 }, still);}
        return motion;
    };
    const { x, y } = run(false).sway();
    assert.ok(x > 3 && y > 3, `${x}, ${y}`);
    assert.equal(run(false).sweep(), 1);
    assert.deepEqual(run(true).sway(), { x: 0, y: 0 });
    const parked = run(false);
    parked.step(1 / 60, undefined, false);
    assert.equal(parked.sweep(), 0);
    assert.equal(stepFade(0, true, 0, true), 1);
    assert.ok(stepFade(1, false, 0.05, false) < 1);
});

test("the speed and the slip mark hold steady around a threshold", () =>
{
    assert.equal(steadySpeed(47, 47.6), 47);
    assert.equal(steadySpeed(47, 47.7), 48);
    assert.equal(steadySpeed(1, 0), 0);
    assert.ok(!slipping(false, 1.2));
    assert.ok(slipping(true, 1.2));
});

test("the instruments show only while driving in the chase view", () =>
{
    const drawing = instrumentsPart.create({});
    const wheels = [{ scrub: 0.1 }];
    const vehicle = { occupied: true, camera: "chase", speed: 10, rpm: 3000, gear: 2, handbrake: false, wheels };
    const read = (changes, frame = {}) => drawing.read({ vehicle: { ...vehicle, ...changes }, look: looks.blend, minimal: false, sweep: 1, step: 0, ...frame });
    assert.equal(drawing.read({ look: looks.blend, minimal: false, sweep: 1, step: 0 }), undefined);
    assert.equal(read({ occupied: false }), undefined);
    assert.equal(read({ camera: "cockpit" }), undefined);
    assert.deepEqual(JSON.parse(read({})), { speed: 36, gear: "2", revs: 0.5, pace: 0, lamps: [] });
    assert.equal(read({ gear: 0, shifting: true }), read({}), "neutral between two gears is not shown");
    assert.equal(JSON.parse(read({ gear: 0 })).gear, "N");
    assert.equal(read({}), read({ rpm: 3010, speed: 10.1 }), "a change nobody can see redraws nothing");
    assert.equal(read({}, { minimal: true }), read({ rpm: 5000 }, { minimal: true }));
    const marks = JSON.parse(read({ gear: -1, handbrake: true, wheels: [{ scrub: 4 }] }));
    assert.equal(marks.gear, "R");
    assert.deepEqual(marks.lamps.map(([word]) => word), ["Handbrake", "Reverse", "Wheels slipping"]);
});
