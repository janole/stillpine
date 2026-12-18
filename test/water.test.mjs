import assert from "node:assert/strict";
import { test } from "node:test";

import { daylight } from "../src/daylight.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { overcast, readWater, waterSearch } from "../src/water.ts";

test("the overcast lake shares the sky and starts at unit wind and extinction", () =>
{
    const water = readWater(null);
    assert.equal(water.sky, daylight.sky);
    assert.equal(water.sunVisibility, 0);
    assert.equal(water.wind, 1);
    assert.equal(water.clarity, 1);
    water.wind = 0;
    assert.equal(readWater(null).wind, 1);
    assert.deepEqual(readWater("wind:0,water:001,clarity:2"), overcast);
});

test("water scales accept endpoints and ignore invalid pairs independently", () =>
{
    assert.equal(waterSearch(readWater("wind:0,clarity:2")), "wind:0,clarity:2");
    assert.equal(waterSearch(readWater("wind:1.5,clarity:0")), "wind:1.5,clarity:0");
    assert.deepEqual(readWater("wind:-1,wind:1.51,clarity:2.1,clarity:,wind:0.5x,wind:0:1"), overcast);
    assert.equal(waterSearch(readWater("wind:0.6,unknown:1,clarity:Infinity")), "wind:0.6");
});

test("water settings survive a copied link and disappear on reset", () =>
{
    const query = "?view=shore&pause&renderer=webgl&water=wind:0.6,clarity:1.2";
    const settings = readSettings(query);
    assert.equal(viewSearch(query, settings), query);
    assert.deepEqual(settings.water, { ...overcast, wind: 0.6, clarity: 1.2 });
    settings.water = overcast;
    assert.equal(viewSearch(query, settings), "?view=shore&pause&renderer=webgl");
});

test("wave comparisons survive slider edits and the original preset wins in any order", () =>
{
    for (const waves of ["001", "spectrum"])
    {
        const settings = readSettings(`?water=waves:${waves}`);
        settings.water.wind = 0.6;
        assert.equal(viewSearch("", settings), `?water=waves:${waves},wind:0.6`);
        settings.water.wind = 1;
        assert.equal(viewSearch("", settings), `?water=waves:${waves}`);
    }
    assert.deepEqual(readWater("waves:spectrum,water:001"), overcast);
    assert.deepEqual(readWater("water:001,waves:spectrum"), overcast);
    assert.deepEqual(readWater("waves:other,waves:spectrum:0"), overcast);
});

test("displacement is independent of the wave selection and resets with water:001", () =>
{
    for (const option of ["off", "mesh"])
    {
        const query = `?water=waves:spectrum,displacement:${option}`;
        const settings = readSettings(query);
        assert.equal(viewSearch("", settings), query);
        settings.water.wind = 0;
        assert.equal(viewSearch("", settings), query + ",wind:0");
    }
    assert.deepEqual(readWater("displacement:mesh,water:001"), overcast);
    assert.deepEqual(readWater("displacement:other,displacement:mesh:0"), overcast);
});

test("fine ripples survive live edits independently of waves and displacement", () =>
{
    for (const option of ["off", "wind", "gusts"])
    {
        const query = `?water=waves:spectrum,displacement:mesh,ripples:${option}`;
        const settings = readSettings(query);
        assert.equal(settings.water.ripples, option);
        settings.water.wind = 0;
        assert.equal(viewSearch("", settings), query + ",wind:0");
        settings.water.wind = 1;
        assert.equal(viewSearch("", settings), query);
    }
    assert.deepEqual(readWater("ripples:gusts,water:001,ripples:wind"), overcast);
    assert.deepEqual(readWater("ripples:other,ripples:wind:0"), overcast);
});

test("reflection comparisons survive slider edits and reset with the original lake", () =>
{
    for (const reflection of ["sky", "planar"])
    {
        const query = `?water=waves:spectrum,displacement:mesh,ripples:gusts,reflection:${reflection}`;
        const settings = readSettings(query);
        assert.equal(settings.water.reflection, reflection);
        settings.water.clarity = 0.6;
        assert.equal(viewSearch("", settings), query + ",clarity:0.6");
        settings.water.clarity = 1;
        assert.equal(viewSearch("", settings), query);
    }
    assert.deepEqual(readWater("reflection:planar,water:001,reflection:sky"), overcast);
    assert.deepEqual(readWater("reflection:other,reflection:planar:0"), overcast);
});

test("shore comparisons survive slider edits and reset with the original lake", () =>
{
    for (const shore of ["fade", "fetch", "shoal"])
    {
        const query = `?water=waves:spectrum,displacement:mesh,ripples:gusts,reflection:planar,shore:${shore}`;
        const settings = readSettings(query);
        assert.equal(settings.water.shore, shore);
        settings.water.wind = 0.6;
        assert.equal(viewSearch("", settings), query + ",wind:0.6");
        settings.water.wind = 1;
        assert.equal(viewSearch("", settings), query);
    }
    assert.deepEqual(readWater("shore:shoal,water:001,shore:fetch"), overcast);
    assert.deepEqual(readWater("shore:other,shore:shoal:0"), overcast);
});

test("alpha defaults to humic water and the clear comparison survives slider edits", () =>
{
    const humic = readWater("shallows:alpha");
    const [red, green, blue] = humic.tint;
    assert.ok(blue > green && green > red);
    assert.deepEqual(readWater("tint:humic,shallows:alpha").tint, humic.tint);
    const query = "?water=bed:shelf,shallows:alpha,tint:clear";
    const settings = readSettings(query);
    assert.deepEqual(settings.water.tint, [0.298, 0.058, 0.044]);
    settings.water.clarity = 0;
    assert.equal(viewSearch("", settings), query + ",clarity:0");
    settings.water.clarity = 1;
    assert.equal(viewSearch("", settings), query);
    assert.deepEqual(readWater("tint:clear,shallows:opaque").tint, overcast.tint);
    assert.deepEqual(readWater("shallows:alpha,water:001,tint:clear,bed:shelf"), overcast);
    assert.deepEqual(readWater("shallows:invalid,tint:green"), overcast);
});

test("screen refraction enables wet materials and keeps the opaque and alpha comparisons", () =>
{
    const screen = readWater("refraction:screen");
    assert.equal(screen.shallows, "alpha");
    assert.deepEqual(screen.tint, readWater("shallows:alpha").tint);
    assert.deepEqual(readWater("refraction:screen,shallows:opaque").tint, overcast.tint);
    assert.deepEqual(readWater("refraction:screen,water:001"), overcast);
    assert.deepEqual(readWater("refraction:bad"), overcast);
    for (const mode of ["off", "screen"])
    {
        const query = `?water=bed:shelf,shallows:alpha,refraction:${mode},tint:clear`;
        const settings = readSettings(query);
        settings.water.wind = 0.6;
        assert.equal(viewSearch("", settings), query + ",wind:0.6");
        assert.deepEqual(readWater(waterSearch(settings.water)), settings.water);
    }
});
