import assert from "node:assert/strict";
import { test } from "node:test";

import { highlandRidges } from "../src/highland-ridges.ts";
import { highlandHalf, highlandPlaces, highlandRoad, landmarkBearing } from "../src/highland-road.ts";
import { crestFirst } from "../src/mountains.ts";

const { lake, basin } = highlandPlaces;
const triangles = ({ near, far }) => (near.indices.length + far.indices.length) / 3;
const vertex = (p, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
const radius = ([x, , z]) => Math.hypot(x - lake.x, z - lake.z);
const crest = ({ positions, columns }, degrees) => vertex(positions, positions.length / 3 - columns + (degrees + 360) % 360 * columns / 360);

function checkMesh({ positions, normals, indices, snow, columns })
{
    const count = snow.length;
    assert.equal(positions.length, count * 3);
    assert.equal(normals.length, count * 3);
    assert.ok(positions.every(Number.isFinite));
    assert.ok(snow.every(weight => weight >= 0 && weight <= 1));
    assert.ok(snow.some(weight => weight === 0) && snow.some(weight => weight > 0.5));
    for (let i = 0; i < count; i++)
    {
        const [x, , z] = vertex(positions, i);
        const [nx, ny, nz] = vertex(normals, i);
        assert.ok(Math.max(Math.abs(x), Math.abs(z)) > highlandHalf);
        assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-6);
        assert.ok(ny > 0 && nx * (x - lake.x) + nz * (z - lake.z) < 0);
    }

    assert.equal(indices.length, (count - columns) * 6);
    assert.ok(indices.every(i => Number.isInteger(i) && i >= 0 && i < count));
    // The last two triangles of each strip share the first spoke, including its normals.
    for (let i = columns; i < count; i += columns)
    {
        const seam = Array.from(indices.subarray(6 * (i - 1), 6 * i));
        assert.deepEqual(seam, [i - 1, i - columns, i + columns - 1, i - columns, i, i + columns - 1]);
    }
    for (let i = 0; i < indices.length; i += 3)
    {
        const [a, b, c] = indices.subarray(i, i + 3);
        const [x, y, z] = vertex(positions, a);
        const [bx, by, bz] = vertex(positions, b);
        const [cx, cy, cz] = vertex(positions, c);
        const nx = (by - y) * (cz - z) - (bz - z) * (cy - y);
        const ny = (bz - z) * (cx - x) - (bx - x) * (cz - z);
        const nz = (bx - x) * (cy - y) - (by - y) * (cx - x);
        assert.ok(ny > 0 && nx * (x - lake.x) + nz * (z - lake.z) < 0);
        for (const v of [a, b, c])
        {
            assert.ok(nx * normals[3 * v] + ny * normals[3 * v + 1] + nz * normals[3 * v + 2] > 0);
        }
    }
}

function checkSaddle({ near, far })
{
    const [x, y, z] = crest(far, 0);
    assert.ok(Math.abs(Math.atan2(x - lake.x, lake.z - z) - landmarkBearing) < 1e-6);
    assert.ok(crest(far, -1)[1] > y && crest(far, 1)[1] > y);
    assert.ok(crest(far, -5)[1] > y + 800 && crest(far, 7)[1] > y + 700);
    assert.ok(radius(vertex(far.positions, 0)) < radius(crest(near, 0)));

    // Project the saddle ray from each start. The water lies under it and the near
    // skyline must leave daylight below the pass, even with parallax at the basin.
    for (const { key, x: sx, z: sz } of highlandRoad().stations)
    {
        if (!["highland-road", "golden-peaks", "mirror-lake"].includes(key)) {continue;}
        const water = key === "mirror-lake" ? basin : lake;
        const distance = Math.hypot(x - sx, z - sz);
        const along = (px, pz) => ((px - sx) * (x - sx) + (pz - sz) * (z - sz)) / distance;
        const side = (px, pz) => ((px - sx) * (z - sz) - (pz - sz) * (x - sx)) / distance;
        assert.ok(along(water.x, water.z) > 0 && Math.abs(side(water.x, water.z)) < water.radius);
        let visible = false;
        for (let i = 0; i < near.columns; i++)
        {
            const [px, py, pz] = vertex(near.positions, near.positions.length / 3 - near.columns + i);
            const reach = along(px, pz);
            if (reach <= 0 || Math.abs(side(px, pz)) > 150) {continue;}
            assert.ok(py < y * reach / distance, key);
            visible = true;
        }
        assert.ok(visible, key);
    }
}

for (const seed of [1, 2])
{
    const high = highlandRidges(seed, "high");
    const low = highlandRidges(seed, "low");
    test(`seed ${seed} repeats within budget and Low samples the same slopes`, () =>
    {
        assert.deepEqual(high, highlandRidges(seed, "high"));
        assert.ok(triangles(high) <= 60_000 && triangles(low) < triangles(high));
        for (const name of ["near", "far"])
        {
            const { positions, columns } = low[name];
            for (let i = 0; i < positions.length / 3; i++)
            {
                const j = 2 * Math.floor(i / columns) * high[name].columns + 2 * (i % columns);
                assert.deepEqual(vertex(positions, i), vertex(high[name].positions, j));
            }
        }
    });

    for (const [quality, belts] of Object.entries({ high, low }))
    {
        test(`seed ${seed} ${quality} closes both mountain fronts with inward normals and bounded snow`, () =>
        {
            checkMesh(belts.near);
            checkMesh(belts.far);
        });
        test(`seed ${seed} ${quality} holds snow low in channels and exposes high cliffs`, () =>
        {
            const { positions, normals, snow } = belts.far;
            assert.ok(snow.some((weight, i) => positions[3 * i + 1] < 1100 && weight > 0.5));
            assert.ok(snow.some((weight, i) => positions[3 * i + 1] > 1550 && normals[3 * i + 1] < 0.7 && weight < 0.2));
            assert.ok(snow.some((weight, i) => positions[3 * i + 1] > 1550 && weight > 0.95));
        });
        test(`seed ${seed} ${quality} leaves the saddle visible over the water`, () => checkSaddle(belts));
    }
}

test("the saddle stays put while the surrounding ridges and snow fields change", () =>
{
    const first = highlandRidges(1, "low");
    const second = highlandRidges(2, "low");
    assert.deepEqual(crest(first.far, 0), crest(second.far, 0));
    for (const name of ["near", "far"])
    {
        assert.notDeepEqual(first[name].positions, second[name].positions);
        assert.notDeepEqual(first[name].snow, second[name].snow);
    }
});

test("the mountains are drawn from the crest down, every slope once", () =>
{
    const { far } = highlandRidges(1, "low");
    const ordered = crestFirst(far);
    const row = 6 * far.columns;
    const ring = start => Math.floor(Math.min(...ordered.subarray(start, start + row)) / far.columns);
    const rings = Array.from({ length: ordered.length / row }, (_, i) => ring(i * row));
    assert.deepEqual(rings, rings.map((_, i) => rings.length - 1 - i));
    assert.deepEqual(ordered.subarray(0, row), far.indices.subarray(-row));
});
