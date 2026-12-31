import assert from "node:assert/strict";
import { test } from "node:test";

import { daylights } from "../src/daylight.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { overcast, readWater, recommended, setWaterTechnique, waterSearch, waterTechniqueNames, waterTechniques } from "../src/water.ts";

const original = readWater("water:001");

test("the recommended lake has granite stones and leaves foam and test drops off", () =>
{
    const water = readWater(null);
    assert.equal(water.sky, daylights.overcast.sky);
    assert.equal(readSettings("?light=morning").water.sky, daylights.morning.sky);
    assert.equal(water.sunVisibility, 0);
    assert.equal(water.wind, 1);
    assert.equal(water.clarity, 1);
    assert.deepEqual(
        Object.fromEntries(waterTechniqueNames.map(name => [name, water[name]])),
        { waves: "spectrum", displacement: "mesh", ripples: "gusts", shore: "shoal", reflection: "planar", shallows: "alpha", refraction: "screen", preset: "humic", bed: "shelf", stones: "granite", gravel: undefined, reeds: "dense", aquatic: "full", fish: "on", disturbances: undefined, foam: "off" },
    );
    const [red, green, blue] = water.tint;
    assert.ok(blue > green && green > red, "humic water absorbs blue most");
    for (const name of waterTechniqueNames)
    {
        if (recommended[name]) {assert.ok(waterTechniques[name].includes(recommended[name]), name);}
    }
    water.wind = 0;
    assert.equal(readWater(null).wind, 1);
    assert.equal(waterSearch(readWater(null)), "");
    assert.deepEqual(readWater("waves:other,ripples:wind:0,unknown:1,tint:green"), readWater(null));
});

test("water:001 starts from the original overcast lake, and later pairs still apply", () =>
{
    assert.deepEqual(original, { ...overcast, original: true });
    for (const name of waterTechniqueNames) {assert.equal(original[name], undefined, name);}
    assert.equal(waterSearch(original), "water:001");
    assert.deepEqual(readWater("wind:0,water:001,clarity:2"), { ...original, wind: 0, clarity: 2 });
    assert.equal(readWater("reflection:planar,water:001").reflection, "planar");
    assert.equal(waterSearch(readWater("water:001,reflection:planar,wind:0.6")), "water:001,reflection:planar,wind:0.6");
});

test("water scales accept endpoints and ignore invalid pairs independently", () =>
{
    assert.equal(waterSearch(readWater("wind:0,clarity:2")), "wind:0,clarity:2");
    assert.equal(waterSearch(readWater("wind:1.5,clarity:0")), "wind:1.5,clarity:0");
    assert.deepEqual(readWater("wind:-1,wind:1.51,clarity:2.1,clarity:,wind:0.5x,wind:0:1"), readWater(null));
    assert.equal(waterSearch(readWater("wind:0.6,unknown:1,clarity:Infinity")), "wind:0.6");
});

test("water settings survive a copied link and disappear on reset", () =>
{
    const query = "?view=shore&pause&renderer=webgl&water=wind:0.6,clarity:1.2";
    const settings = readSettings(query);
    assert.equal(viewSearch(query, settings), query);
    assert.deepEqual(settings.water, { ...readWater(null), wind: 0.6, clarity: 1.2 });
    settings.water = readWater(null);
    assert.equal(viewSearch(query, settings), "?view=shore&pause&renderer=webgl");
});

test("each technique writes only its difference from the starting lake, in either direction", () =>
{
    for (const name of waterTechniqueNames)
    {
        const address = name === "preset" ? "tint" : name;
        for (const option of waterTechniques[name])
        {
            const fromRecommended = readWater(`${address}:${option}`);
            assert.equal(fromRecommended[name], option);
            assert.equal(waterSearch(fromRecommended), option === recommended[name] ? "" : `${address}:${option}`);
            const settings = readSettings(`?water=water:001,${address}:${option}`);
            assert.equal(settings.water[name], option);
            settings.water.wind = 0.6;
            assert.deepEqual(readWater(waterSearch(settings.water)), settings.water, `${name}:${option}`);
        }
    }
});

test("alpha water takes the humic or clear tint and opaque water keeps the original colour", () =>
{
    assert.deepEqual(readWater("tint:clear").tint, [0.298, 0.058, 0.044]);
    assert.deepEqual(readWater("shallows:opaque").tint, overcast.tint);
    assert.deepEqual(readWater("shallows:opaque,refraction:screen").tint, overcast.tint);
    const screen = readWater("water:001,refraction:screen");
    assert.equal(screen.shallows, "alpha");
    assert.deepEqual(screen.tint, readWater(null).tint);
});

test("the panel's technique switch keeps the derived optics consistent", () =>
{
    const water = readWater(null);
    setWaterTechnique(water, "shallows", "opaque");
    assert.deepEqual(water.tint, overcast.tint);
    assert.equal(waterSearch(water), "shallows:opaque");
    setWaterTechnique(water, "shallows", "alpha");
    setWaterTechnique(water, "preset", "clear");
    assert.equal(waterSearch(water), "tint:clear");
    assert.deepEqual(water.tint, [0.298, 0.058, 0.044]);
    setWaterTechnique(water, "disturbances", "rings");
    setWaterTechnique(water, "disturbances", undefined);
    setWaterTechnique(water, "preset", "humic");
    assert.equal(water.disturbances, undefined);
    assert.equal(waterSearch(water), "");
    assert.deepEqual(water.tint, readWater(null).tint);
});
