import assert from "node:assert/strict";
import { test } from "node:test";

import { surveyWorld } from "../src/map-survey.ts";
import { labelSpots, scaleBar, toCanvas, toWorld } from "../src/map-view.ts";
import { createTerrain } from "../src/terrain.ts";

const near = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);

test("the drawn links are the roads under the wheels", () =>
{
    const terrain = createTerrain(1, "shelf");
    assert.equal(terrain.links.length, 10);
    for (const link of terrain.links)
    {
        for (const { x, z } of labelSpots(link.path, 25))
        {
            const road = terrain.roadAt(x, z);
            near(road.distance, 0, 1e-6);
            // Away from junctions the nearest road is the link itself.
            if (road.link !== link.name) {continue;}
            assert.equal(road.condition, link.condition);
            assert.equal(road.halfWidth * 2, link.width);
        }
    }
});

test("the lake outlines follow the waterline and the drop for each seed and lakebed", () =>
{
    for (const [seed, bed] of [[1, "shelf"], [1, "001"], [7, "shelf"], [42, "shelf"]])
    {
        const terrain = createTerrain(seed, bed);
        const { lakes } = surveyWorld(terrain, 16);
        assert.equal(lakes.length, terrain.lakes.length);
        for (const [n, { shore: [shore], deep: [deep] }] of lakes.entries())
        {
            for (let i = 0; i < shore.length; i += 2)
            {
                near(terrain.shore(shore[i], shore[i + 1]), 0, 1e-3);
                assert.ok(terrain.shore(deep[i], deep[i + 1]) < -1);
                assert.ok(terrain.lakes[n].level - terrain.height(deep[i], deep[i + 1]) >= 1.19);
            }
        }
    }
});

test("the base map repeats and tells forest, clear-cut and bog apart", () =>
{
    const size = 256;
    const { pixels } = surveyWorld(createTerrain(1, "shelf"), size);
    assert.deepEqual(surveyWorld(createTerrain(1, "shelf"), size).pixels, pixels);
    // Average nine pixels to see past the grain. Rows run from north to south.
    const colour = (x, z) =>
    {
        const [i, j] = [x, z].map(v => Math.floor((v + 1024) * size / 2048));
        return [0, 1, 2].map(c =>
        {
            let sum = 0;
            for (const di of [-1, 0, 1]) {for (const dj of [-1, 0, 1]) {sum += pixels[((j + dj) * size + i + di) * 4 + c];}}
            return sum / 9;
        });
    };
    const forest = colour(-600, 600);
    const cut = colour(560, -470);
    const bog = colour(295, 350);
    assert.ok(forest[1] > forest[0] + 15, "green forest");
    assert.ok(cut[0] > forest[0] + 25, "pale clear-cut");
    assert.ok(bog[2] > forest[2] + 5 && bog[0] < cut[0] - 25, "bluish bog");
});

test("canvas and world positions agree, with the heading up", () =>
{
    const yaw = 0.7;
    const view = { x: 120, z: -300, scale: 1.3, turn: yaw, left: 256, top: 228 };
    const [ax, ay] = toCanvas(view, 120 - 50 * Math.sin(yaw), -300 - 50 * Math.cos(yaw));
    near(ax, 256);
    near(ay, 228 - 65);
    const [x, z] = toWorld(view, ...toCanvas(view, 31, 77));
    near(x, 31);
    near(z, 77);
    // North up: east is right and south is down.
    assert.deepEqual(toCanvas({ ...view, turn: 0, scale: 1 }, 130, -280), [266, 248]);
});

test("the scale bar takes the largest round distance that fits", () =>
{
    assert.equal(scaleBar(1, 160), 100);
    assert.equal(scaleBar(0.4, 160), 200);
    assert.equal(scaleBar(8, 160), 20);
    assert.equal(scaleBar(0.3, 160), 500);
});
