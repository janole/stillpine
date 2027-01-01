import assert from "node:assert/strict";
import { test } from "node:test";

import { createVehicleSnow } from "../src/vehicle-snow.ts";

// Driving sweeps the snow off the 4×4, and only fresh snow or a fresh scene brings it back.

const settled = { speed: 0, falling: 0, level: 1 };
const drive = (snow, seconds, weather, step = 0.1) =>
{
    for (let i = 0; i < Math.round(seconds / step); i++) {snow.advance(step, weather);}
};

test("snow stays on a parked or slow car and goes with speed, from the bonnet first", () =>
{
    const snow = createVehicleSnow();
    drive(snow, 600, settled);
    drive(snow, 600, { ...settled, speed: 5 });
    assert.deepEqual({ ...snow.left() }, { bonnet: 1, roof: 1 });
    drive(snow, 15, { ...settled, speed: 14 });
    assert.ok(snow.left().bonnet < 0.8 && snow.left().bonnet > 0.4);
    assert.ok(snow.left().roof > snow.left().bonnet);
    drive(snow, 200, { ...settled, speed: 14 });
    assert.deepEqual({ ...snow.left() }, { bonnet: 0, roof: 0 });
    drive(snow, 600, settled);
    assert.equal(snow.left().roof, 0, "it does not grow back by itself");
});

test("the frame rate makes no difference", () =>
{
    const [fine, coarse] = [0.01, 0.5].map(step =>
    {
        const snow = createVehicleSnow();
        snow.advance(0, settled);
        drive(snow, 10, { ...settled, speed: 14 }, step);
        return snow.left();
    });
    assert.ok(Math.abs(fine.bonnet - coarse.bonnet) < 1e-9);
});

test("snowfall, deeper snow on the ground, a thaw and a fresh scene cover it evenly again", () =>
{
    const swept = () =>
    {
        const snow = createVehicleSnow();
        drive(snow, 200, { speed: 20, falling: 0, level: 0.5 });
        assert.equal(snow.left().roof, 0);
        return snow;
    };
    const snowed = swept();
    drive(snowed, 40, { speed: 0, falling: 1, level: 0.5 });
    assert.ok(Math.abs(snowed.left().roof - 0.5) < 1e-6);
    const deeper = swept();
    deeper.advance(0, { speed: 0, falling: 0, level: 0.8 });
    assert.ok(Math.abs(deeper.left().roof - 0.3) < 1e-9);
    const thawed = swept();
    thawed.advance(0, { speed: 0, falling: 0, level: 0 });
    assert.equal(thawed.left().bonnet, 1);
    const fresh = swept();
    fresh.reset();
    assert.equal(fresh.left().bonnet, 1);
});
