import assert from "node:assert/strict";
import { test } from "node:test";

import { wagon } from "../src/car.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { groundSamples } from "../src/ground-samples.ts";
import { highlandHalf, highlandPlaces, highlandRoad, landmarkBearing } from "../src/highland-road.ts";
import { buildLake } from "../src/lake-data.ts";
import { radiusAlong } from "../src/lakes.ts";
import { wantedLake } from "../src/lake-stream.ts";
import { lakeApproach } from "../src/route.ts";
import { wheelSurface } from "../src/terrain.ts";
import { walkGround } from "../src/walk-ground.ts";
import { overcast } from "../src/water.ts";
import { createWorld, worldKey } from "../src/world.ts";
import { buildTile, intervals, span, tileAt } from "../src/world-tile.ts";

const route = highlandRoad();
const worlds = [1, 2, 17].map(seed => createWorld({ name: "highland", seed, bed: "shelf", dense: false }));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} differs from ${b}`);

test("the world survives a worker round trip and only the relief, bank and wear vary with seed", () =>
{
    const first = worlds[0];
    const copy = createWorld(structuredClone(first.world));
    assert.notEqual(worldKey(first.world), worldKey({ ...first.world, name: "forest" }));
    const slope = t => t.surface(-1550, -1170);
    assert.deepEqual(slope(copy), slope(first));
    assert.equal(new Set(worlds.map(t => slope(t).height)).size, worlds.length);
    for (const t of worlds)
    {
        assert.deepEqual(t.road, { start: 0, end: route.length });
        assert.deepEqual(t.roadPoint(-1), t.roadPoint(0));
        assert.deepEqual(t.roadPoint(route.length + 1), t.roadPoint(route.length));
        for (const { along, x, z, dx, dz, pullOff } of route.stations)
        {
            const point = t.roadPoint(along);
            assert.deepEqual(point, first.roadPoint(along));
            near(point.x, x);
            near(point.z, z);
            near(-Math.sin(point.yaw), dx);
            near(-Math.cos(point.yaw), dz);
            assert.ok(walkGround(t).canStand(pullOff.x, pullOff.z));
            near(t.height(pullOff.x, pullOff.z), point.y);
        }
    }
});

test("both 4×4 tyre lines stay on dry gravel with at most 14% over 2 m and 10% over 50 m", () =>
{
    for (const t of worlds)
    {
        for (const side of [-wagon.track / 2, wagon.track / 2])
        {
            const heights = [];
            for (let along = 0; along <= route.length; along += 2)
            {
                const p = t.roadPoint(along);
                const centre = t.roadAt(p.x, p.z);
                near(centre.along, along);
                near(centre.distance, 0);
                near(t.height(p.x, p.z), p.y);
                const x = p.x + side * Math.cos(p.yaw);
                const z = p.z - side * Math.sin(p.yaw);
                const { road, shore, height } = t.surface(x, z);
                const label = `seed ${t.seed}, ${along} m, side ${side}`;
                assert.ok(shore > 0 && height > t.home.level && road.edge < 0 && road.track > 0.9, label);
                assert.equal(wheelSurface(t, x, z).material, road.condition, label);
                for (const [run, limit] of [[2, 0.14], [50, 0.10]])
                {
                    if (along < run) {continue;}
                    const grade = Math.abs(height - heights.at(-run / 2)) / run;
                    assert.ok(grade <= limit, `${label}, grade ${grade} over ${run} m`);
                }
                heights.push(height);
            }
        }
    }
});

test("the slopes join across both switchbacks and the future crossings and camp are dry", () =>
{
    for (const t of worlds)
    {
        // Find both changes of nearest leg, then straddle each divide by a millimetre.
        let changes = 0;
        const x = -1180;
        for (let z = -720; z > -1160; z--)
        {
            const along = t.roadAt(x, z).along;
            if (Math.abs(t.roadAt(x, z - 1).along - along) < 100) {continue;}
            let edge = z;
            for (let step = 0.5; step > 0.0001; step /= 2)
            {
                if (Math.abs(t.roadAt(x, edge - step).along - along) < 100) {edge -= step;}
            }
            assert.ok(Math.abs(t.height(x, edge) - t.height(x, edge - 0.001)) < 0.002);
            changes++;
        }
        assert.equal(changes, 2);
        const { ford, basin, camp } = highlandPlaces;
        for (const { x, z, radius } of [ford, basin, camp])
        {
            for (let i = -radius; i <= radius; i += 4)
            {
                for (let j = -radius; j <= radius; j += 4)
                {
                    if (Math.hypot(i, j) > radius) {continue;}
                    assert.ok(t.shore(x + i, z + j) > 0);
                    assert.ok(Math.abs(t.height(x + i, z + j) - t.height(x, z)) < 2);
                }
            }
        }
    }
});

test("the rise hides the lake at the start and opens onto water below the saddle", () =>
{
    const dx = Math.sin(landmarkBearing);
    const dz = -Math.cos(landmarkBearing);
    for (const t of worlds)
    {
        for (const along of [40, 500, 1000, t.walk.end])
        {
            const { x, y, z } = t.roadPoint(along);
            const reach = (t.home.x - x) * dx + (t.home.z - z) * dz;
            assert.ok(t.shore(x + dx * reach, z + dz * reach) < -50);
            let visible = true;
            for (let d = 0; d < reach; d++)
            {
                const ray = t.home.level + (y + 1.6 - t.home.level) * (1 - d / reach);
                if (t.height(x + dx * d, z + dz * d) > ray) {visible = false;}
            }
            assert.equal(visible, along !== 40, `seed ${t.seed} at ${along} m`);
        }
    }
});

test("the walk reaches a real bank, with both bed profiles meeting the waterline", () =>
{
    for (const t of worlds)
    {
        const { home } = t;
        assert.equal(t.lakeAt(home.x, home.z), home);
        const shore = lakeApproach(t, home);
        assert.equal(wantedLake(t, shore), home);
        near(t.shore(shore.x, shore.z), 1);
        for (const { x, z } of [t.roadPoint(t.walk.start), t.roadPoint(t.walk.end), shore])
        {
            assert.ok(tileAt(t, x, z).core && walkGround(t).canStand(x, z));
        }
        const ramp = createWorld({ ...t.world, bed: "001" });
        assert.ok(t.height(home.x, home.z) < ramp.height(home.x, home.z));
        for (let a = 0; a < 2 * Math.PI; a += 0.1)
        {
            const dx = Math.sin(a);
            const dz = Math.cos(a);
            const r = radiusAlong(home.bank, dx, dz);
            for (const d of [-1, 0, 1])
            {
                const x = home.x + dx * (r + d);
                const z = home.z + dz * (r + d);
                near(t.shore(x, z), d);
                for (const world of [t, ramp])
                {
                    const h = world.height(x, z) - home.level;
                    if (d === 0) {near(h, 0);}
                    else {assert.ok(h * d > 0);}
                }
            }
        }
    }
    const t = worlds[0];
    const data = buildLake(t, t.home, { layers: ["lake"], water: { ...overcast, reflection: "planar" } });
    assert.ok(data.shape.index.length > 0 && data.shape.regions.length > 0);
    assert.equal(data.shape.bank.some(value => !Number.isFinite(value)), false);
});

test("the playable square has finite heights and unit normals through its edges", () =>
{
    for (const t of worlds)
    {
        assert.deepEqual(t.bounds, { x: 0, z: 0, radius: highlandHalf });
        for (const edge of [-highlandHalf, highlandHalf])
        {
            for (let i = -highlandHalf; i <= highlandHalf; i += 10)
            {
                for (const [x, z] of [[edge, i], [i, edge]])
                {
                    assert.ok(Number.isFinite(t.height(x, z)));
                    const normal = t.normal(x, z);
                    near(Math.hypot(...normal), 1);
                    assert.ok(normal[1] > 0);
                }
            }
        }
    }
});

test("every half metre of the resident rim matches the streamed mesh and both physics grids", () =>
{
    for (const t of worlds)
    {
        const { radius, x, z } = t.core;
        assert.ok(radius <= 170 && radius % span === 0);
        const { positions } = groundGrid(t);
        const rim = new Map();
        for (let k = 0; k < positions.length; k += 3)
        {
            const a = positions[k];
            const b = positions[k + 2];
            if (Math.max(Math.abs(a - x), Math.abs(b - z)) === radius)
            {
                rim.set(a + "," + b, Math.fround(positions[k + 1]));
            }
        }
        const { count, heights, origin, spacing } = groundSamples(t);
        assert.equal(spacing, 0.5);
        assert.equal(rim.size, 8 * radius / spacing);
        const worker = createWorld(structuredClone(t.world));
        for (const vertical of [true, false])
        {
            for (const sign of [-1, 1])
            {
                for (let start = -radius; start < radius; start += span)
                {
                    const outside = sign * (radius + 1);
                    const tile = tileAt(worker, x + (vertical ? outside : start), z + (vertical ? start : outside));
                    assert.ok(!tile.core);
                    const grid = buildTile(worker, tile).grid;
                    const edge = sign < 0 ? intervals : 0;
                    for (let i = 0; i <= intervals; i++)
                    {
                        const col = vertical ? edge : i;
                        const row = vertical ? i : edge;
                        const k = 3 * (col + row * (intervals + 1));
                        const a = grid.positions[k];
                        const b = grid.positions[k + 2];
                        const expected = rim.get(a + "," + b);
                        assert.equal(grid.positions[k + 1], expected);
                        assert.equal(grid.samples.heights[col + row * grid.samples.count], expected);
                        assert.equal(heights[(a - origin.x + (b - origin.z) * count) / spacing], expected);
                        assert.ok(Math.abs(Math.hypot(...grid.normals.subarray(k, k + 3)) - 1) < 1e-6);
                    }
                }
            }
        }
    }
});
