import assert from "node:assert/strict";
import { test } from "node:test";

import { namedViews } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";

// Independently scan the uploaded index buffer and interpolate in projected xz.
// Check winding everywhere, including the transition back to metre cells.
function triangles(geometry, probes)
{
    const p = geometry.attributes.position.array;
    const indices = geometry.index.array;
    const heights = [];
    for (let n = 0; n < indices.length; n += 3)
    {
        const a = 3 * indices[n];
        const b = 3 * indices[n + 1];
        const c = 3 * indices[n + 2];
        const x = p[a];
        const z = p[a + 2];
        const bx = p[b] - x;
        const bz = p[b + 2] - z;
        const cx = p[c] - x;
        const cz = p[c + 2] - z;
        const area = bz * cx - bx * cz;
        if (!(area > 0)) {assert.fail("folded wave triangle");}
        for (let i = 0; i < probes.length; i++)
        {
            const dx = probes[i].x - x;
            const dz = probes[i].z - z;
            const u = (dz * cx - dx * cz) / area;
            const v = (dx * bz - dz * bx) / area;
            if (u >= 0 && v >= 0 && u + v <= 1)
            {
                heights[i] = (1 - u - v) * p[a + 1] + u * p[b + 1] + v * p[c + 1];
            }
        }
    }
    return heights;
}

const comparisons = [
    ["spectrum", "fade", "001"], ["001", "fade", "001"],
    ["spectrum", "shoal", "001"], ["001", "shoal", "001"],
    ["spectrum", "shoal", "shelf"], ["001", "shoal", "shelf"],
];
for (const [waves, shore, bed] of comparisons)
{
    test(`${waves} ${shore} ${bed} contacts follow moving triangles across the bank and spacing changes`, t =>
    {
        const terrain = createTerrain(1, bed);
        const { x, z, yaw } = namedViews(terrain).shore;
        const conditions = readWater(`waves:${waves},displacement:mesh,wind:1.5,shore:${shore}`);
        const water = createWaterSampler(terrain, conditions);
        const { geometry } = water.grid;
        const probes = [0.8, 1, 1.1, 3.17, 5, 6.023, 9.02, 9.18, 9.4, 10.1, 16].map(d => ({
            x: x - d * Math.sin(yaw) - terrain.lake.x,
            z: z - d * Math.cos(yaw) - terrain.lake.z,
        }));
        const errors = [];
        const heights = [];
        for (let frame = 0; frame <= 32; frame++)
        {
            const time = frame / 16;
            water.grid.update(time);
            const expected = triangles(geometry, probes);
            for (const [i, point] of probes.entries())
            {
                const hit = water.surface(terrain.lake.x + point.x, terrain.lake.z + point.z, time);
                assert.ok(hit.normal[1] > 0);
                assert.ok(Math.abs(Math.hypot(...hit.normal) - 1) < 1e-10);
                const error = 100 * Math.abs(hit.height - terrain.waterLevel - expected[i]);
                assert.ok(error < 1e-6);
                errors.push(error);
                if (i === 4) {heights.push(hit.height);}
                if (i === 0 || i === probes.length - 1) {assert.equal(hit.height, water.meanLevel);}
            }
        }
        errors.sort((a, b) => a - b);
        const span = 100 * (Math.max(...heights) - Math.min(...heights));
        t.diagnostic(`cm median ${errors[Math.floor(errors.length / 2)]}, max ${errors.at(-1)}, marker span ${span}`);
        assert.ok(span > 0.1);
        const marker = probes[4];
        const sample = () => water.surface(terrain.lake.x + marker.x, terrain.lake.z + marker.z, 0).height;
        assert.equal(sample(), heights[0]);
        conditions.wind = 0;
        assert.equal(sample(), water.meanLevel);
        conditions.wind = 1.5;
        assert.equal(sample(), heights[0]);
    });
}

test("only resolved spectrum modes move vertices sideways and calm restores rest positions", () =>
{
    const terrain = createTerrain(2);
    const conditions = readWater("waves:spectrum,displacement:mesh");
    const { grid } = createWaterSampler(terrain, conditions);
    const positions = grid.geometry.attributes.position.array;
    const rest = positions.slice();
    grid.update(0.25);
    let sideways = 0;
    for (let n = 0; n < positions.length; n += 3)
    {
        const shift = Math.hypot(positions[n] - rest[n], positions[n + 2] - rest[n + 2]);
        sideways = Math.max(sideways, shift);
        if (grid.bank[n / 3] <= 0)
        {
            assert.equal(positions[n + 1], 0);
            assert.equal(shift, 0);
        }
    }
    assert.ok(sideways > 0.001 && sideways < 0.05);
    conditions.wind = 0;
    grid.update(0.25);
    assert.deepEqual(positions, rest);
    assert.equal(createWaterSampler(terrain, readWater("displacement:off")).grid, undefined);
});
