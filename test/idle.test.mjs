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
