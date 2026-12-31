import assert from "node:assert/strict";
import { test } from "node:test";

import { readSettings } from "../src/settings.ts";
import { createSnowDepth, laidBy } from "../src/snow-depth.ts";

// Snow builds up while it falls, stays afterwards, and goes with rain or a fresh scene.

const thick = { snow: 1, rain: 0 };
const dry = { snow: 0, rain: 0 };

test("snow covers bare ground within minutes, whatever the frame rate, and stays when it stops", () =>
{
    const fine = createSnowDepth(dry);
    assert.equal(fine.level(), 0);
    for (let i = 0; i < 400; i++) {fine.advance(0.1, thick);}
    const coarse = createSnowDepth(dry);
    for (let i = 0; i < 40; i++) {coarse.advance(1, thick);}
    assert.ok(Math.abs(fine.level() - coarse.level()) < 1e-9);
    assert.ok(fine.level() > 0.3 && fine.level() < 0.8, "still patches after 40 seconds");
    fine.advance(60, thick);
    assert.equal(fine.level(), 1);
    fine.advance(3600, dry);
    assert.equal(fine.level(), 1);
});

test("lighter snow builds up less and more slowly, and takes nothing from deeper snow", () =>
{
    const sparse = createSnowDepth(dry);
    sparse.advance(60, { snow: 0.05, rain: 0 });
    assert.ok(sparse.level() < 0.2);
    sparse.advance(3600, { snow: 0.05, rain: 0 });
    assert.equal(sparse.level(), laidBy(0.05));
    const deep = createSnowDepth(thick);
    deep.advance(60, { snow: 0.05, rain: 0 });
    assert.equal(deep.level(), 1);
});

test("rain melts it, and a fresh scene has what its weather leads to", () =>
{
    const snow = createSnowDepth(thick);
    assert.equal(snow.level(), 1);
    snow.advance(30, { snow: 0, rain: 1 });
    assert.ok(snow.level() > 0.5 && snow.level() < 1);
    snow.advance(300, { snow: 0, rain: 1 });
    assert.equal(snow.level(), 0);
    snow.advance(100, thick);
    snow.settle(dry);
    assert.equal(snow.level(), 0);
});

test("a link can hold a settled scene, and older links stay bare", () =>
{
    const { snowCover } = readSettings("?snowcover=0.7");
    const snow = createSnowDepth(dry, snowCover);
    snow.advance(500, { snow: 0, rain: 1 });
    snow.settle(thick);
    assert.equal(snow.level(), 0.7);
    snow.hold(undefined);
    snow.advance(500, { snow: 0, rain: 1 });
    assert.equal(snow.level(), 0);
    assert.equal(readSettings("?snowcover=9").snowCover, 1);
    assert.equal(readSettings("?view=bend").snowCover, undefined);
});
