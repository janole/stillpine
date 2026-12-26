import assert from "node:assert/strict";
import { test } from "node:test";

import { createBoard, fxSearch, readFx } from "../src/fx.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { fillHollows } from "../src/hollows.ts";
import { groundTechniques, techniques } from "../src/techniques.ts";
import { createTerrain } from "../src/terrain.ts";

// A line of low vertices with a higher one on either side. The diagonal from the
// last wet vertex to the dry shoulder is the lowest escape route.
function rut(spill, shore = 5)
{
    const positions = [];
    const surface = [];
    const indices = [];
    for (let z = 0; z < 5; z++)
    {
        for (let x = 0; x < 3; x++)
        {
            const track = x === 1;
            const y = track && z > 0 && z < 4 ? 0 : x === 0 && z === 4 ? spill : 0.04;
            positions.push(x, y, z);
            surface.push(-1, +track, +track, shore);
            if (z < 4 && x < 2)
            {
                const i = 3 * z + x;
                indices.push(i, i + 3, i + 1, i + 1, i + 3, i + 4);
            }
        }
    }
    return fillHollows(positions, surface, indices);
}

test("a rut fills to its lowest outlet across triangle edges and keeps the muddy fringe", () =>
{
    const { water, depths, pools, bed } = rut(0.013);
    assert.equal(pools.length, 1);
    assert.equal(pools[0].level, 0.013);
    assert.ok(water.every((v, i) => i % 3 !== 1 || v === 0.013));
    assert.equal(Math.max(...depths), 0.013);
    assert.ok(Math.min(...depths) < 0);
    assert.equal(bed[7 * 2 + 1], 1);
    assert.ok(bed[6 * 2 + 1] > 0 && bed[6 * 2 + 1] < 1);
    assert.equal(bed[1], 0);
});

test("a draining track, a film and the lake bank get no standing water", () =>
{
    for (const filled of [rut(-0.02), rut(0.001), rut(0.02, 0.4)])
    {
        assert.equal(filled.water.length, 0);
        assert.ok(filled.bed.every(value => value === 0));
    }
});

test("the walk has reproducible horizontal pools on the straight and the downhill bend", () =>
{
    const terrain = createTerrain(1);
    const { positions, indices, surface } = groundGrid({ ...terrain, core: { x: 0, z: -16, radius: 16 } });
    const fill = () => fillHollows(positions, surface, indices);
    const result = fill();
    assert.deepEqual(result, fill());
    const { pools, water, depths, bed } = result;
    assert.ok(pools.some(p => water[p.start * 3 + 2] > -10));
    assert.ok(pools.some(p => water[p.start * 3 + 2] < -23));
    assert.ok(bed.every((v, i) => v >= 0 && v <= (i % 2 ? 1 : Math.fround(0.024))));
    for (const { start, end, level } of pools)
    {
        assert.ok(depths.slice(start, end).some(depth => depth > 0));
        for (let i = start; i < end; i++) {assert.equal(water[3 * i + 1], level);}
    }
});

test("puddles stay opt-in, compare live and report missing float targets", () =>
{
    const board = createBoard(techniques, readFx(techniques, ""), "webgpu");
    assert.equal(board.option("puddles"), "off");
    assert.equal(board.set("puddles", "planar"), false);
    assert.equal(board.hold("puddles"), true);
    assert.equal(board.option("puddles"), "ssr");
    board.release();
    const search = fxSearch(techniques, "?pause", board.choice());
    assert.equal(search, "?pause&fx=puddles:planar");
    const fallback = createBoard(groundTechniques(false, false), readFx(techniques, search), "webgl");
    assert.equal(fallback.state().techniques.puddles.fallback, "probe");
    fallback.set("puddles", "ssr");
    assert.equal(fallback.option("puddles"), "probe");
});
