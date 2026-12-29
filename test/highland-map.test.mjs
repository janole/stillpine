import assert from "node:assert/strict";
import { test } from "node:test";

import { highlandPlaces } from "../src/highland-road.ts";
import { mapPart } from "../src/hud-map.ts";
import { looks } from "../src/looks.ts";
import { prominentLandmarks, roadName } from "../src/map-paint.ts";
import { surveyWorld } from "../src/map-survey.ts";
import { toCanvas, toWorld } from "../src/map-view.ts";
import { createRoadFollower } from "../src/road-ahead.ts";
import { createWorld } from "../src/world.ts";

// The maps of the highlands show its own roads, lake and names, and the forest keeps its own.

const highland = createWorld({ name: "highland", seed: 1, bed: "001", dense: false });
const forest = createWorld({ name: "forest", seed: 1, bed: "001", dense: false });
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);
const namesOn = ({ lakes, links, landmarks }) => [...lakes.map(({ name }) => name), ...links.map(({ name }) => roadName(name)), ...landmarks.map(({ name }) => name)];
/** The whole square, north up, on a canvas of 1000 by 1000. */
const whole = { x: 0, z: 0, scale: 0.25, turn: 0, left: 500, top: 500 };

test("the road's ends and the lake land where they belong on the whole map", () =>
{
    const ends = [highland.links[0].path[0], highland.links.at(-1).path.at(-1)];
    for (const [i, along] of [0, highland.road.end].entries())
    {
        const { x, z } = highland.roadPoint(along);
        const drawn = toCanvas(whole, ...ends[i]);
        near(drawn[0], 500 + x / 4);
        near(drawn[1], 500 + z / 4);
    }
    assert.deepEqual(ends, [[-550, 1755], [1400, -20]]);
    const { lakes: [lake], size, pixels } = surveyWorld(highland, 64);
    assert.equal(pixels.length, size * size * 4);
    const [shore] = lake.shore;
    const middle = [0, 1].map(axis => shore.filter((_, i) => i % 2 === axis)).map(values => (Math.min(...values) + Math.max(...values)) / 2);
    // Its bank is uneven, so the middle of the outline is only about the lake's.
    near(middle[0], highlandPlaces.lake.x, 15);
    near(middle[1], highlandPlaces.lake.z, 15);
    assert.deepEqual(toCanvas(whole, highland.home.x, highland.home.z), [580, 680]);
});

test("each world names its own places", () =>
{
    const [here, there] = [highland, forest].map(namesOn);
    assert.deepEqual(here, ["Sadelvatn", "Strandvegen", "Juvvegen", "Skardvegen", "Speilvegen", "Leirvegen", "Juvet", "Skardet", "Speilsletta", "Leirplassen"]);
    assert.deepEqual(here.filter(name => there.includes(name)), []);
    for (const name of ["Ford", "Kurkisuo", "Länsiaukea", "Palokangas", "Kotkanmäki", "Korkeavaara", "Mustasuo", "Rantatie"]) {assert.ok(there.includes(name), name);}
    assert.deepEqual(prominentLandmarks(forest), [], "the forest's bright maps keep to lakes and roads");
    for (const { name, x, z } of highland.landmarks)
    {
        const { distance } = highland.roadAt(x, z);
        assert.ok(distance > 20 && distance < 150, `${name} is ${distance} m from the road`);
        assert.ok(highland.shore(x, z) > 0, name);
    }
});

test("open ground is coloured by height", () =>
{
    const size = 512;
    const { pixels } = surveyWorld(highland, size);
    const blue = (x, z) =>
    {
        const [i, j] = [x, z].map(v => Math.floor((v + 2000) * size / 4000));
        let sum = 0;
        for (let dj = -2; dj <= 2; dj++) {for (let di = -2; di <= 2; di++) {sum += pixels[((j + dj) * size + i + di) * 4 + 2] / 25;}}
        return sum;
    };
    const [low, high] = [600, 5400].map(along => highland.roadPoint(along));
    assert.ok(high.y - low.y > 90);
    assert.ok(blue(high.x, high.z) > blue(low.x, low.z) + 20);
});

test("the HUD's map and next bend follow the 4×4 through both hairpins, up and down", () =>
{
    const map = mapPart.create({ terrain: highland });
    const { follow } = createRoadFollower(highland.links);
    // Driven upwards the first hairpin turns left and the second right.
    for (const [along, turn, right] of [[3920, 0, false], [4520, 0, true], [4180, Math.PI, true], [4820, Math.PI, false]])
    {
        const { x, z, yaw } = highland.roadPoint(along);
        const heading = yaw + turn;
        const shown = map.read({ vehicle: { occupied: true, camera: "chase", x, z, yaw: heading, speed: 0 }, look: looks.blend, minimal: false, sweep: 1, step: 0 });
        assert.ok(shown.includes(" pass"), shown);
        assert.ok(shown.startsWith(`${x.toFixed(1)} ${z.toFixed(1)} ${heading.toFixed(3)}`), shown);
        const { bends: [bend], line } = follow(x, z, heading);
        assert.equal(bend.right, right, `${along}`);
        assert.ok(bend.grade <= 2 && bend.start > 0, `${along}: ${bend.grade} in ${bend.start}`);
        // Heading up: the road ahead is drawn above the arrow.
        const view = { x, z, scale: 1, turn: heading, left: 0, top: 0 };
        assert.ok(toCanvas(view, ...line[5])[1] < -15);
        const [ax, az] = toWorld(view, 0, -10);
        near(ax, x - 10 * Math.sin(heading));
        near(az, z - 10 * Math.cos(heading));
    }
});

test("the HUD's map names each landmark as the 4×4 drives past", () =>
{
    const named = new Set();
    const map = mapPart.create({ terrain: highland });
    for (let along = 0; along < highland.road.end; along += 10)
    {
        const { x, z, yaw } = highland.roadPoint(along);
        const shown = map.read({ vehicle: { occupied: true, camera: "chase", x, z, yaw, speed: 13 }, look: looks.blend, minimal: false, sweep: 1, step: 0 });
        for (const { name } of highland.landmarks) {if (shown.includes(name)) {named.add(name);}}
    }
    assert.deepEqual([...named], ["Juvet", "Skardet", "Speilsletta", "Leirplassen"]);
});
