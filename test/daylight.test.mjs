import assert from "node:assert/strict";
import { test } from "node:test";

import { createConditions } from "../src/conditions.ts";
import { changingBetween, changingDaylight, daylights, readDaylight, snapToTexels, sunElevation } from "../src/daylight.ts";
import { activeLayers } from "../src/layer.ts";
import { tiledNoise } from "../src/noise.ts";
import { readSettings, viewSearch } from "../src/settings.ts";

// The sun stands where the shadows were tuned for, the shadow box moves only in whole texels, and
// the layer switches leave in exactly the layers asked for.

const { overcast, sunny, morning, rainy } = daylights;
const sunDirection = overcast.sun.direction;
const texel = 0.04;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

test("the sun is a unit vector about 40° up", () =>
{
    assert.ok(Math.abs(Math.hypot(...sunDirection) - 1) < 1e-12);
    assert.ok(sunElevation(overcast) > 35 && sunElevation(overcast) < 45, `elevation ${String(sunElevation(overcast))}`);
});

test("the address chooses the condition and anything unknown is the overcast", () =>
{
    for (const name of ["sunny", "morning", "rainy", "changing"]) {assert.equal(readDaylight(name), name);}
    for (const name of [null, "", "overcast", "noon", "toString"]) {assert.equal(readDaylight(name), "overcast");}
});

test("a change of condition reaches every watcher in order, and each air is made once", () =>
{
    const airs = [];
    const conditions = createConditions("overcast", daylight =>
    {
        airs.push(daylight);
        return { daylight };
    });
    const seen = [];
    for (const layer of ["light", "lake"]) {conditions.watch(({ name, air }) => { seen.push(`${layer} ${name} ${String(air.daylight === daylights[name])}`); });}
    assert.deepEqual(seen, ["light overcast true", "lake overcast true"]);
    conditions.choose("overcast");
    assert.equal(seen.length, 2);
    conditions.choose("morning");
    assert.deepEqual(seen.slice(2), ["light morning true", "lake morning true"]);
    assert.equal(conditions.current().daylight, morning);
    conditions.choose("overcast");
    assert.deepEqual(airs, [overcast, morning]);
});

test("the address keeps the morning and the rain and leaves the overcast out", () =>
{
    const settings = readSettings("?view=lake");
    assert.equal(viewSearch("?view=lake", { ...settings, light: "morning" }), "?view=lake&light=morning");
    assert.equal(viewSearch("?view=lake", { ...settings, light: "rainy" }), "?view=lake&light=rainy");
    assert.equal(viewSearch("?view=lake&light=morning", settings), "?view=lake");
});

test("the overcast asks for none of the morning's materials", () =>
{
    for (const key of ["mist", "leaves", "paintHighlight"])
    {
        assert.equal(overcast[key], undefined);
        assert.ok(morning[key], key);
    }
    assert.equal(overcast.shadows.lift, undefined);
    assert.equal(overcast.haze.shade, undefined);
});

test("the rainy sky is far brighter than its ground light, hides the sun and closes in sooner", () =>
{
    const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lit = ({ sun, fill }) => (sun.intensity * luminance(sun.colour) * sun.direction[1] + fill.intensity * luminance(fill.sky));
    const contrast = light => luminance(light.sky.horizon) / lit(light);
    assert.ok(contrast(rainy) > 1.5 * contrast(overcast), `${String(contrast(rainy))} against ${String(contrast(overcast))}`);
    assert.deepEqual(rainy.sky.glow, [0, 0, 0]);
    // Below the horizon it goes on in the haze's colour, so the end of the drawn ground doesn't show.
    assert.deepEqual(rainy.sky.ground, rainy.sky.horizon);
    assert.ok(rainy.haze.distance < overcast.haze.distance);
    assert.ok(luminance(rainy.haze.shade) < luminance(rainy.sky.horizon) / 4);
    assert.ok(Math.abs(Math.hypot(...rainy.sun.direction) - 1) < 1e-12);
});

test("the sunny sky is blue all the way up, and its sun outshines the fill", () =>
{
    const { zenith, horizon } = sunny.sky;
    for (const [r, g, b] of [zenith, horizon]) {assert.ok(r < g && g < b);}
    assert.ok(zenith[2] < horizon[2]);
    assert.ok(sunny.sun.intensity > 2 * sunny.fill.intensity);
    assert.ok(Math.abs(Math.hypot(...sunny.sun.direction) - 1) < 1e-12);
    for (const other of [overcast, morning, rainy]) {assert.equal(other.cumulus, undefined);}
});

test("the morning sun is a unit vector 8 to 15° up", () =>
{
    assert.ok(Math.abs(Math.hypot(...morning.sun.direction) - 1) < 1e-12);
    assert.ok(sunElevation(morning) > 8 && sunElevation(morning) < 15, `elevation ${String(sunElevation(morning))}`);
});

test("the mist's noise averages one half and repeats without a seam", () =>
{
    const size = 64;
    const pixels = tiledNoise(7, size);
    const at = (i, j) => pixels[4 * (i + j * size)];
    let sum = 0;
    let inside = 0;
    let seam = 0;
    for (let j = 0; j < size; j++)
    {
        for (let i = 0; i < size; i++)
        {
            sum += at(i, j);
            if (i > 0) {inside = Math.max(inside, Math.abs(at(i, j) - at(i - 1, j)));}
        }
        seam = Math.max(seam, Math.abs(at(0, j) - at(size - 1, j)));
    }
    assert.ok(Math.abs(sum / size / size / 255 - 0.5) < 0.1);
    assert.ok(seam <= inside, `seam ${String(seam)}, inside ${String(inside)}`);
});

test("snapping keeps the distance along the sun and moves less than a texel across it", () =>
{
    for (const point of [[0, 1.65, 0], [12.3, 4.1, -27.9], [-80.01, 0.5, 33.333]])
    {
        const snapped = snapToTexels(point, texel, sunDirection);
        const offset = sub(snapped, point);
        assert.ok(Math.abs(dot(offset, sunDirection)) < 1e-9);
        assert.ok(Math.hypot(...offset) <= texel * Math.SQRT1_2 + 1e-9);
    }
});

test("small steps keep the snapped centre, and it only ever moves by whole texels", () =>
{
    const start = snapToTexels([3, 2, -5], texel, sunDirection);
    const nudged = snapToTexels([start[0] + texel * 0.1, start[1], start[2] - texel * 0.1], texel, sunDirection);
    const shift = sub(nudged, start);
    // Only the distance along the sun follows the nudge; across it the centre stays put.
    assert.ok(Math.hypot(...sub(shift, sunDirection.map(v => v * dot(shift, sunDirection)))) < 1e-9);
    for (let step = 0; step < 200; step++)
    {
        const moved = snapToTexels([3 + step * 0.013, 2, -5 - step * 0.007], texel, sunDirection);
        const across = sub(sub(moved, start), sunDirection.map(v => v * dot(sub(moved, start), sunDirection)));
        const right = [sunDirection[2], 0, -sunDirection[0]].map(v => v / Math.hypot(sunDirection[0], sunDirection[2]));
        const texelsRight = dot(across, right) / texel;
        assert.ok(Math.abs(texelsRight - Math.round(texelsRight)) < 1e-6, `step ${String(step)}: ${String(texelsRight)} texels`);
    }
});

test("off leaves layers out and on adds opt-in ones, in listed order, and a world without trees has none of theirs", () =>
{
    const layers = [{ name: "light" }, { name: "ground" }, { name: "probes", optIn: true }, { name: "trees", needsTrees: true }, { name: "lake" }];
    const names = (settings, wooded = true) => activeLayers(layers, settings, { wooded }).map(layer => layer.name);
    assert.deepEqual(names({ on: [], off: [] }), ["light", "ground", "trees", "lake"]);
    assert.deepEqual(names({ on: ["probes"], off: ["ground"] }), ["light", "probes", "trees", "lake"]);
    assert.deepEqual(names({ on: ["probes"], off: ["probes"] }), ["light", "ground", "trees", "lake"]);
    assert.deepEqual(names({ on: ["trees"], off: [] }, false), ["light", "ground", "lake"]);
});

test("the changing light turns its shadows only while nothing casts one, and moves in small steps", () =>
{
    for (const [blue, target] of [[false, changingBetween.clear], [true, changingBetween.blue]])
    {
        const steps = 2000;
        let last = changingDaylight(0, blue);
        assert.deepEqual(last.sky, rainy.sky);
        assert.deepEqual(last.fill, rainy.fill);
        assert.equal(last.sun.intensity, rainy.sun.intensity);
        let turns = 0;
        for (let i = 1; i <= steps; i++)
        {
            const next = changingDaylight(i / steps, blue);
            assert.deepEqual(next.sun.direction, last.sun.direction);
            if (Boolean(next.sun.from) !== Boolean(last.sun.from))
            {
                turns++;
                assert.equal(last.sun.intensity, 0);
                assert.equal(next.sun.intensity, 0);
                assert.equal(next.cleared, 0);
            }
            assert.ok(Math.abs(next.sun.intensity - last.sun.intensity) < 0.02);
            assert.ok(Math.abs(next.exposure - last.exposure) < 0.001);
            assert.equal(next.shadows.reach, last.shadows.reach);
            last = next;
        }
        assert.equal(turns, 1);
        assert.equal(last.sun.intensity, target.sun.intensity);
        assert.deepEqual(last.mist, target.mist);
        assert.deepEqual(last.sky, target.sky);
    }
});

test("in the grey nothing tells the two clearings apart but where the sun would come out", () =>
{
    const [misty, blue] = [changingDaylight(0), changingDaylight(0, true)];
    for (const key of ["sky", "haze", "fill", "exposure", "shadows", "paintHighlight", "cleared"]) {assert.deepEqual(blue[key], misty[key], key);}
    assert.equal(misty.leaves.lean, 0);
    assert.equal(blue.leaves.lean, 0);
    assert.deepEqual(blue.sun.from, misty.sun.from);
});

test("only the changing light moves, and a move reaches the followers alone", () =>
{
    const conditions = createConditions("rainy", () => ({}));
    const heard = [];
    conditions.watch(({ name }) => { heard.push(`watch ${name}`); });
    conditions.follow(({ name, daylight }) => { heard.push(`follow ${name} ${String(daylight.cleared)}`); });
    conditions.move(1);
    conditions.choose("changing");
    conditions.move(1);
    conditions.move(1);
    assert.deepEqual(heard, ["watch rainy", "follow rainy undefined", "watch changing", "follow changing 0", "follow changing 1"]);
});

test("a world has the layers for its trees or those for its open view", () =>
{
    const layers = [{ name: "trees", needsTrees: true }, { name: "vista", needsOpenCountry: true }, { name: "road" }];
    const names = (wooded, off = []) => activeLayers(layers, { on: [], off }, { wooded }).map(({ name }) => name);
    assert.deepEqual(names(true), ["trees", "road"]);
    assert.deepEqual(names(false), ["vista", "road"]);
    assert.deepEqual(names(false, ["vista"]), ["road"]);
});
