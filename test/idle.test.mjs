import assert from "node:assert/strict";
import { test } from "node:test";

import { drawMode, frameDue, idleTable } from "../src/idle.ts";

// While looked at the page draws every refresh; away it draws at the away rate, then stops.

test("away from the window the page draws less, then stops; looked at, it draws every refresh", () =>
{
    assert.equal(drawMode(undefined, 100), "full");
    assert.equal(drawMode(100, 100), "away");
    assert.equal(drawMode(100, 100 + idleTable.haltAfter - 0.01), "away");
    assert.equal(drawMode(100, 100 + idleTable.haltAfter), "halt");
});

test("away, a 120 Hz display draws one refresh in four; a halted loop draws none", () =>
{
    let last;
    let drawn = 0;
    for (let i = 0; i < 120; i++)
    {
        const now = i / 120;
        if (frameDue("away", last, now))
        {
            drawn += 1;
            last = now;
        }
    }
    assert.equal(drawn, idleTable.awayRate);
    assert.ok(frameDue("full", 0, 1 / 240));
    assert.equal(frameDue("halt", undefined, 1), false);
});

test("a 60 fps limit draws every other refresh at 120 Hz and every one at 60 Hz, and caps the away rate", () =>
{
    const count = (mode, refresh, limit) =>
    {
        let last;
        let drawn = 0;
        for (let i = 0; i < refresh; i++)
        {
            if (frameDue(mode, last, i / refresh, limit))
            {
                drawn += 1;
                last = i / refresh;
            }
        }
        return drawn;
    };
    assert.equal(count("full", 120, 60), 60);
    assert.equal(count("full", 60, 60), 60);
    assert.equal(count("full", 120, undefined), 120);
    assert.equal(count("away", 120, 60), idleTable.awayRate);
    assert.equal(count("away", 120, 20), 20);
});

test("standing still draws at the away rate after a second, and being away still wins", () =>
{
    assert.equal(drawMode(undefined, 10, 9.5), "full");
    assert.equal(drawMode(undefined, 10, 10 - idleTable.restAfter), "rest");
    assert.equal(drawMode(undefined, 10, undefined), "full");
    assert.equal(drawMode(8, 10, 0), "away");
    let last;
    let drawn = 0;
    for (let i = 0; i < 120; i++)
    {
        if (frameDue("rest", last, i / 120))
        {
            drawn += 1;
            last = i / 120;
        }
    }
    assert.equal(drawn, idleTable.awayRate);
});
