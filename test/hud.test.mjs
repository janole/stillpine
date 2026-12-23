import assert from "node:assert/strict";
import { test } from "node:test";

import { isPosed, wantsHud } from "../src/hud.ts";
import { hudSize } from "../src/hud-canvas.ts";
import { instrumentsPart, slipping, steadySpeed } from "../src/hud-instruments.ts";
import { createRoadWatch, mapPart, placeLabels, reachAt, sheetCovers } from "../src/hud-map.ts";
import { nextMode } from "../src/hud-modes.ts";
import { createMotion, stepFade } from "../src/hud-motion.ts";
import { looks } from "../src/looks.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { createTerrain } from "../src/terrain.ts";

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

test("posed pages keep the menu button out of their pictures", () =>
{
    const posed = search => isPosed(search, readSettings(search));
    for (const search of ["?view=bend", "?route", "?vehicle=offroad"]) {assert.ok(posed(search), search);}
    for (const search of ["", "?light=morning", "?off=hud"]) {assert.ok(!posed(search), search);}
});

test("the HUD's map and size survive the address", () =>
{
    const settings = { ...readSettings(""), hudMap: false, hudSize: 80 };
    const search = viewSearch("?seed=7", settings);
    assert.equal(readSettings(search).seed, 7);
    assert.equal(readSettings(search).hudMap, false);
    assert.equal(readSettings(search).hudSize, 80);
    assert.equal(viewSearch(search, readSettings("")), "?seed=7");
});

test("HUD units scale with the window", () =>
{
    assert.deepEqual(hudSize(1600, 900, 3), { width: 1600, height: 900, unit: 1, ratio: 2 });
    assert.equal(hudSize(3200, 1800, 1).unit, 2);
    assert.equal(hudSize(1600, 720, 1).unit, 0.8);
    assert.equal(hudSize(320, 240, 1).unit, 0.5);
    assert.equal(hudSize(1600, 900, 1, 1.2).unit, 1.2);
    assert.equal(hudSize(1600, 720, 1, 0.5).unit, 0.4);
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

test("the map shows only while driving in the chase view, and zooms out with speed", () =>
{
    const drawing = mapPart.create({ terrain: createTerrain(1, "shelf") });
    const vehicle = { occupied: true, camera: "chase", speed: 0, x: 0, z: 500, yaw: 0 };
    const read = (changes, frame = {}) => drawing.read({ vehicle: { ...vehicle, ...changes }, look: looks.blend, minimal: false, sweep: 1, step: 0, ...frame });
    assert.equal(read({ occupied: false }), undefined);
    assert.equal(read({ camera: "cockpit" }), undefined);
    assert.equal(read({}, { minimal: true }), undefined);
    assert.match(read({}), / 150 straight/);
    assert.equal(read({}), read({ x: 0.01, yaw: 0.0001 }), "a change nobody can see redraws nothing");
    assert.notEqual(read({}), read({ yaw: 0.01 }));
    assert.ok(reachAt(25) > 300);
});

test("one sheet of the map lasts for a stretch of road and a small change of zoom", () =>
{
    const sheet = { x: 0, z: 0, scale: 1 };
    assert.ok(sheetCovers(sheet, { x: 60, z: 60, scale: 1 }));
    assert.ok(!sheetCovers(sheet, { x: 95, z: 0, scale: 1 }));
    assert.ok(sheetCovers(sheet, { x: 60, z: 0, scale: 0.93 }));
    assert.ok(!sheetCovers(sheet, { x: 0, z: 0, scale: 0.8 }));
    assert.ok(!sheetCovers(sheet, { x: 0, z: 0, scale: 1.2 }));
});

test("crossing a road keeps the driven one's name, turning onto it changes it", () =>
{
    let road = { link: "north", distance: 1 };
    const follow = createRoadWatch({ roadAt: () => road });
    const drive = seconds =>
    {
        let name;
        for (let i = 0; i < seconds * 60; i++) {name = follow(0, 0, 1 / 60);}
        return name;
    };
    assert.equal(drive(0.1), "north");
    road = { link: "cut", distance: 1 };
    assert.equal(drive(0.3), "north");
    road = { link: "north", distance: 1 };
    assert.equal(drive(0.3), "north");
    road = { link: "cut", distance: 1 };
    assert.equal(drive(0.6), "cut");
    road = { link: "cut", distance: 40 };
    assert.equal(drive(0.6), undefined);
});

test("names on the map keep their place on the road and leave out the driven one", () =>
{
    const spots = Array.from({ length: 41 }, (_, i) => ({ x: i * 20 - 400, z: -60 }));
    const names = [{ text: "Suotie", role: "ink", link: "marsh", spots }, { text: "Pitkätie", role: "ink", link: "straight", spots: [{ x: 0, z: -75 }] }];
    const view = { x: 0, z: 0, scale: 1, turn: 0, left: 0, top: 54 };
    const first = placeLabels(names, [], view, "straight");
    assert.deepEqual(first.map(({ named }) => named.text), ["Suotie"]);
    const [later] = placeLabels(names, first, { ...view, z: -10 }, "straight");
    assert.equal(later, first[0]);
    assert.deepEqual(placeLabels(names, first, { ...view, z: 400 }, "straight"), []);
});
