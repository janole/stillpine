import assert from "node:assert/strict";
import test from "node:test";

import { fillStep, footSurface, stepRate } from "../src/footsteps.ts";
import { createRandom } from "../src/noise.ts";
import { namedViews } from "../src/route.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { createTerrain } from "../src/terrain.ts";

test("the feet straddle pooled wheel tracks and follow the forest floor and shore", () =>
{
    const terrain = createTerrain(1);
    const surface = footSurface(terrain);
    const beside = (along, side) =>
    {
        const { x, z, yaw } = terrain.roadPoint(along);
        return { x: x + side * Math.cos(yaw), z: z - side * Math.sin(yaw), yaw };
    };
    assert.equal(surface(beside(0, 0), 1), "gravel");
    assert.equal(surface(beside(0, 4), 1), "moss");
    assert.equal(surface(beside(0, -6), 1), "duff");
    assert.equal(surface(beside(5.6, 0.82), 1), "puddle");
    assert.equal(surface(beside(5.6, 0.82), 2), "wet");
    assert.equal(surface(namedViews(terrain).shore, 1), "wet");
});

test("each surface has a distinct sound, with fresh grains and a silent tail on every step", () =>
{
    const sounds = new Set();
    for (const surface of ["gravel", "duff", "moss", "wet", "puddle"])
    {
        const random = createRandom(1);
        for (let i = 0; i < 4; i++)
        {
            const samples = new Float32Array(stepRate * 0.36);
            fillStep(samples, surface, random);
            assert.ok(samples.every(value => Math.abs(value) < 1));
            assert.ok(samples.some(value => Math.abs(value) > 0.05));
            assert.ok(samples.slice(-240).every(value => value === 0));
            sounds.add(Buffer.from(samples.buffer).toString("base64"));
        }
    }
    assert.equal(sounds.size, 20);
});

test("sound switches round trip independently and defaults leave the address clean", () =>
{
    for (const name of ["footsteps", "ambience"])
    {
        const query = `?view=grove&walk=${name}:off`;
        const settings = readSettings(query);
        assert.equal(settings.walk[name], false);
        assert.equal(viewSearch(query, settings), query);
        settings.walk[name] = true;
        assert.equal(viewSearch(query, settings), "?view=grove");
    }
});
