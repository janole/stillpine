import assert from "node:assert/strict";
import { test } from "node:test";

import { highlandMassifs, highlandRidges } from "../src/highland-ridges.ts";
import { highlandHalf, highlandPlaces, highlandRoad, landmarkBearing } from "../src/highland-road.ts";
import { crestFirst } from "../src/mountains.ts";

const { lake, basin } = highlandPlaces;
const triangles = ({ near, far }) => (near.indices.length + far.indices.length) / 3;
const vertex = (p, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
const radius = ([x, , z]) => Math.hypot(x - lake.x, z - lake.z);
const crest = ({ positions, columns }, degrees) => vertex(positions, positions.length / 3 - columns + (degrees + 360) % 360 * columns / 360);

function checkMesh({ positions, normals, indices, shelter, fall, columns })
{
    const count = shelter.length;
    for (const values of [positions, normals, fall])
    {
        assert.equal(values.length, count * 3);
        assert.ok(values.every(Number.isFinite));
    }
    assert.ok(shelter.every(weight => weight >= 0 && weight <= 1));
    assert.ok(shelter.some(weight => weight < 0.1) && shelter.some(weight => weight > 0.9));
    for (let i = 0; i < count; i++)
    {
        const [x, , z] = vertex(positions, i);
        const [nx, ny, nz] = vertex(normals, i);
        assert.ok(Math.max(Math.abs(x), Math.abs(z)) > highlandHalf);
        assert.ok(Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-6 && ny > 0);
        const [dx, dz, away] = vertex(fall, i);
        assert.ok(Math.hypot(dx, dz) < 1 + 1e-6 && away >= 0);
        // Rows keep their order on every spoke, which the drawing without a depth test needs.
        if (i >= columns) {assert.ok(radius([x, 0, z]) > radius(vertex(positions, i - columns)));}
    }

    assert.equal(indices.length, (count - columns) * 6);
    for (let i = 0; i < indices.length; i += 6)
    {
        // Each pair covers one cell. The last of a row ends on its first spoke, normals included.
        const v = i / 6;
        const next = v % columns === columns - 1 ? v + 1 - columns : v + 1;
        assert.deepEqual([...new Set(indices.subarray(i, i + 6))].sort((a, b) => a - b), [v, next, v + columns, next + columns].sort((a, b) => a - b));
    }
    for (let i = 0; i < indices.length; i += 3)
    {
        const [a, b, c] = Array.from(indices.subarray(i, i + 3), v => vertex(positions, v));
        assert.ok((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0);
    }
}

/** The highest elevation at every degree, seen from the lake. */
function skyline({ positions, columns })
{
    const line = new Array(360).fill(0);
    for (let i = 0; i < positions.length / 3; i++)
    {
        const [x, y, z] = vertex(positions, i);
        const k = Math.floor(i % columns * 360 / columns);
        line[k] = Math.max(line[k], y / radius([x, y, z]));
    }
    return line;
}

/** The highest ground close to a summit. */
function topAt({ positions }, summit)
{
    let top = -Infinity;
    for (let i = 0; i < positions.length / 3; i++)
    {
        const [x, height, z] = vertex(positions, i);
        if (Math.hypot(x - lake.x - summit.x, z - lake.z - summit.z) < 0.25 * summit.reach) {top = Math.max(top, height);}
    }
    return top;
}

function checkSaddle({ near, far })
{
    const [x, y, z] = crest(far, 0);
    assert.ok(Math.abs(Math.atan2(x - lake.x, lake.z - z) - landmarkBearing) < 1e-6);
    assert.ok(crest(far, -1)[1] > y && crest(far, 1)[1] > y);
    assert.ok(crest(far, -5)[1] > y + 800 && crest(far, 7)[1] > y + 700);
    // The far front goes on from the near one's last row.
    const shared = 3 * near.columns;
    for (const name of ["positions", "normals"]) {assert.deepEqual(far[name].subarray(0, shared), near[name].subarray(-shared));}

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

    test(`seed ${seed} stands in separate massifs that open onto the far front`, () =>
    {
        const line = skyline(high.near);
        const { near } = highlandMassifs(seed);
        assert.equal(near.length, 7);
        // Low ground between neighbours, a few degrees wide, and few of them dominate.
        const open = line.map(slope => slope < 0.05);
        assert.ok(open.filter((low, i) => low && !open.at(i - 1)).length >= 4);
        assert.ok(open.filter(Boolean).length > 50 && open.filter(Boolean).length < 200);
        const heights = near.map(([summit]) => summit.height).sort((a, b) => b - a);
        assert.ok(heights[2] > 1.3 * heights[3]);
        // No twenty degrees at one height.
        for (let i = 0; i < 360; i++)
        {
            const stretch = Array.from({ length: 20 }, (_, k) => line[(i + k) % 360]);
            assert.ok(Math.max(...stretch) < 0.07 || Math.max(...stretch) - Math.min(...stretch) > 0.03, `${i}`);
        }
    });
    test(`seed ${seed} keeps its summits on Low`, () =>
    {
        const massifs = highlandMassifs(seed);
        for (const name of ["near", "far"])
        {
            for (const [summit] of massifs[name])
            {
                const [fine, coarse] = [high, low].map(belts => topAt(belts[name], summit));
                assert.ok(coarse > 0.85 * fine, `${name}: ${fine} ${coarse}`);
            }
        }
    });

    for (const [quality, belts] of Object.entries({ high, low }))
    {
        test(`seed ${seed} ${quality} closes both mountain fronts with upward normals and bounded shelter`, () =>
        {
            checkMesh(belts.near);
            checkMesh(belts.far);
        });
        test(`seed ${seed} ${quality} leaves the saddle visible over the water`, () => checkSaddle(belts));
    }
}

test("the saddle stays put while the surrounding massifs change", () =>
{
    const first = highlandRidges(1, "low");
    const second = highlandRidges(2, "low");
    assert.deepEqual(crest(first.far, 0), crest(second.far, 0));
    for (const name of ["near", "far"])
    {
        assert.notDeepEqual(first[name].positions, second[name].positions);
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
