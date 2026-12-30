import assert from "node:assert/strict";
import { test } from "node:test";

import { distanceGrid, gridMiddle, gridReach, gridStep, outerCountry, vertexLimit } from "../src/distance-grid.ts";
import { ridgeFoot } from "../src/highland-ridges.ts";
import { highlandPlaces, highlandRoad } from "../src/highland-road.ts";
import { radiusAlong } from "../src/lakes.ts";
import { createWorld } from "../src/world.ts";
import { buildTile, distanceTo, horizon, tileAt, tileHeight } from "../src/world-tile.ts";

const worlds = [1, 2].map(seed => createWorld({ name: "highland", seed, bed: "shelf", dense: false }));
const [terrain] = worlds;
const grid = distanceGrid(terrain);
const { count, indices } = grid;
const triangles = indices.length / 3;
// West of the lake, on the hairpins and across the origin.
const lakeside = grid.sample(gridMiddle(-300, 700));
const hairpins = grid.sample(gridMiddle(-1100, -700));

const place = ({ positions }, i) => [positions[3 * i], positions[3 * i + 2]];
const at = (x, z) => x + "," + z;

/** The vertices by place, to look a sample up. */
function placed(samples)
{
    return new Map(Array.from({ length: count }, (_, i) => [at(...place(samples, i)), i]));
}

/** Interpolates one packed value over the drawn triangles, or gives undefined where there are none. */
function reader(samples, array, offset)
{
    const cell = 32;
    const cells = new Map();
    for (let t = 0; t < triangles; t++)
    {
        const corners = Array.from(indices.subarray(3 * t, 3 * t + 3));
        const xs = corners.map(i => place(samples, i)[0]);
        const zs = corners.map(i => place(samples, i)[1]);
        // No triangle crosses the lattice of the widest spacing.
        const key = at(Math.floor((Math.min(...xs) + 0.5) / cell), Math.floor((Math.min(...zs) + 0.5) / cell));
        const list = cells.get(key) ?? [];
        cells.set(key, list);
        list.push({ corners, xs, zs });
    }
    return (x, z) =>
    {
        for (const { corners, xs, zs } of cells.get(at(Math.floor(x / cell), Math.floor(z / cell))) ?? [])
        {
            const det = (xs[1] - xs[0]) * (zs[2] - zs[0]) - (zs[1] - zs[0]) * (xs[2] - xs[0]);
            const u = ((x - xs[0]) * (zs[2] - zs[0]) - (z - zs[0]) * (xs[2] - xs[0])) / det;
            const v = ((z - zs[0]) * (xs[1] - xs[0]) - (x - xs[0]) * (zs[1] - zs[0])) / det;
            if (Math.min(u, v, 1 - u - v) < -1e-9) {continue;}
            const [a, b, c] = corners.map(i => array[3 * i + offset]);
            return a * (1 - u - v) + b * u + c * v;
        }
        return undefined;
    };
}

/** Metres between the vertices around a place. */
function spacingAt(middle, x, z)
{
    return [4, 8, 16, 32].find(spacing => Math.max(Math.abs(x - middle.x), Math.abs(z - middle.z)) < 64 * spacing);
}

test("the triangles close every gap out to the outer edge, within 16-bit indices", () =>
{
    assert.ok(count <= vertexLimit && vertexLimit <= 65_536);
    assert.equal(new Set(indices).size, count);
    const samples = grid.sample({ x: 0, z: 0 });
    const sides = new Map();
    let area = 0;
    for (let i = 0; i < indices.length; i += 3)
    {
        const corners = Array.from(indices.subarray(i, i + 3));
        const [[ax, az], [bx, bz], [cx, cz]] = corners.map(v => place(samples, v));
        const up = ((bz - az) * (cx - ax) - (bx - ax) * (cz - az)) / 2;
        assert.ok(up > 0);
        area += up;
        for (let n = 0; n < 3; n++)
        {
            const from = corners[n];
            const to = corners[(n + 1) % 3];
            assert.ok(!sides.has(at(from, to)), "two triangles overlap");
            sides.set(at(from, to), [from, to]);
        }
    }
    // Only the outer square has edges without a partner.
    for (const [from, to] of sides.values())
    {
        if (sides.has(at(to, from))) {continue;}
        const [ax, az] = place(samples, from);
        const [bx, bz] = place(samples, to);
        const outside = [ax, bx].every(x => Math.abs(x) === gridReach) || [az, bz].every(z => Math.abs(z) === gridReach);
        assert.ok(outside, `open edge at ${ax}, ${az}`);
    }
    assert.equal(area, (2 * gridReach) ** 2);
});

test("the middle stays within half a step of the eye on its lattice", () =>
{
    for (const [x, z] of [[0, 0], [15.9, -15.9], [-0.1, -16.1], [-1999, 1755], [1371, -13]])
    {
        const middle = gridMiddle(x, z);
        for (const [eye, mid] of [[x, middle.x], [z, middle.z]])
        {
            assert.ok(Math.abs(eye - mid) <= gridStep / 2);
            assert.ok(Number.isInteger(mid / gridStep) && !Object.is(mid, -0));
        }
    }
    assert.deepEqual(gridMiddle(-16.1, 15.9), { x: -32, z: 0 });
});

for (const world of worlds)
{
    test(`seed ${world.seed} takes its heights from the terrain and stays close to the tiles`, () =>
    {
        const own = distanceGrid(world);
        // Away from the resident square, with tiles all around. The north-west has only negative coordinates.
        for (const eye of [[-600, 300], [-1100, -700]])
        {
            const samples = own.sample(gridMiddle(...eye));
            const { middle, positions, normals, surface } = samples;
            const drawn = reader(samples, positions, 1);
            let worst = 0;
            let compared = 0;
            const tiles = new Map();
            for (let i = 0; i < count; i++)
            {
                const [x, z] = place(samples, i);
                const { height, shore } = world.surface(x, z);
                assert.equal(positions[3 * i + 1], Math.fround(shore < 0 ? world.home.level : height));
                assert.equal(surface[3 * i + 1], Math.fround(shore));
                assert.equal(surface[3 * i + 2], world.home.level);
                assert.ok(surface[3 * i] >= 0 && surface[3 * i] <= 1);
                const [nx, ny, nz] = normals.subarray(3 * i, 3 * i + 3);
                assert.ok(ny > 0 && Math.abs(Math.hypot(nx, ny, nz) - 1) < 1e-6);
                if (Math.hypot(x - middle.x, z - middle.z) > 148) {continue;}

                // Where both are drawn, the vertex lies on a tile's and the ground between them stays close.
                const tile = tileAt(world, x, z);
                const key = at(tile.x, tile.z);
                const { positions: near } = tiles.get(key) ?? buildTile(world, tile).grid;
                tiles.set(key, { positions: near });
                assert.ok(distanceTo(tile, ...eye) < horizon);
                assert.equal(tileHeight(tile, near, x, z), positions[3 * i + 1]);
                const between = drawn(x + 1.5, z + 1.5);
                if (between === undefined || distanceTo(tile, x + 1.5, z + 1.5) > 0) {continue;}
                worst = Math.max(worst, Math.abs(between - tileHeight(tile, near, x + 1.5, z + 1.5)));
                compared++;
            }
            assert.ok(compared > 100 && worst < 0.3, `${worst} m apart`);
        }
    });
}

test("a step keeps every shared sample, and taking over an earlier step gives the same as sampling afresh", () =>
{
    let earlier = grid.sample(gridMiddle(-10, 5));
    // Over the origin on both axes, a diagonal, back again, and a jump that leaves nothing to take over.
    for (const eye of [[-20, 5], [-20, -20], [20, 20], [-20, -20], [1900, 1900], [-1900, -1900], [-1890, 1900]])
    {
        const middle = gridMiddle(...eye);
        const fresh = grid.sample(middle);
        const next = grid.sample(middle, earlier);
        assert.deepEqual(next, fresh);
        assert.equal(next.positions.length, earlier.positions.length);
        const before = placed(earlier);
        let shared = 0;
        for (let i = 0; i < count; i++)
        {
            const j = before.get(at(...place(next, i)));
            if (j === undefined) {continue;}
            shared++;
            assert.equal(next.positions[3 * i + 1], earlier.positions[3 * j + 1]);
            assert.deepEqual(next.normals.subarray(3 * i, 3 * i + 3), earlier.normals.subarray(3 * j, 3 * j + 3));
            assert.equal(next.surface[3 * i + 1], earlier.surface[3 * j + 1]);
        }
        if (Math.hypot(middle.x - earlier.middle.x, middle.z - earlier.middle.z) < 100) {assert.ok(shared > 0.8 * count);}
        earlier = next;
    }
});

test("water lies flat at its level and its bank follows the outline in every ring", () =>
{
    const { lake } = highlandPlaces;
    const { home } = terrain;
    const { positions, normals, surface } = lakeside;
    let wet = 0;
    for (let i = 0; i < count; i++)
    {
        if (surface[3 * i + 1] >= 0) {continue;}
        wet++;
        assert.equal(positions[3 * i + 1], home.level);
        assert.deepEqual([...normals.subarray(3 * i, 3 * i + 3)], [0, 1, 0]);
        assert.equal(surface[3 * i], 0);
    }
    assert.ok(wet > 1000);

    // From close by to across the country the lake falls into wider and wider cells. The bank stays within half of one.
    for (const eye of [[60, 420], [-150, 700], [-700, 700], [-1500, 700]])
    {
        const samples = grid.sample(gridMiddle(...eye));
        const { middle } = samples;
        const shore = reader(samples, samples.surface, 1);
        const worst = new Map();
        for (let degrees = 0; degrees < 360; degrees++)
        {
            const [dx, dz] = [Math.cos(degrees * Math.PI / 180), Math.sin(degrees * Math.PI / 180)];
            const bank = radiusAlong(home.bank, dx, dz);
            const x = lake.x + dx * bank;
            const z = lake.z + dz * bank;
            const off = shore(x, z);
            if (off === undefined) {continue;}
            const spacing = spacingAt(middle, x, z);
            worst.set(spacing, Math.max(worst.get(spacing) ?? 0, Math.abs(off)));
        }
        assert.ok(worst.size > 0);
        for (const [spacing, off] of worst) {assert.ok(off < spacing / 2, `the bank is ${off} m off in cells of ${spacing} m`);}
    }
});

test("both arms of a switchback keep their gravel and height, and nothing fills the ground between them", () =>
{
    const { at: road } = highlandRoad();
    const { positions, surface } = hairpins;
    const height = reader(hairpins, positions, 1);
    const gravel = reader(hairpins, surface, 0);
    const [from, to] = [3400, 4900];
    let seen = 0;
    let worst = 0;
    for (let along = from; along <= to; along += 5)
    {
        const { x, z } = road(along);
        seen++;
        worst = Math.max(worst, Math.abs(height(x, z) - terrain.roadPoint(along).y));
        assert.ok(gravel(x, z) > 0.05, `the gravel breaks off at ${along} m`);
    }
    assert.ok(seen > 200 && worst < 0.2, `the road is ${worst} m off`);

    // The cover adds up to the road's own area, however wide the cells are.
    const spot = [-1100, -900];
    for (const eye of [spot, [spot[0] - 500, spot[1]], [spot[0] - 1000, spot[1]], [spot[0] + 1700, spot[1]]])
    {
        const samples = grid.sample(gridMiddle(...eye));
        const cover = reader(samples, samples.surface, 0);
        let area = 0;
        let expected = 0;
        let clear = 0;
        for (let x = spot[0] - 300; x < spot[0] + 300; x += 1)
        {
            for (let z = spot[1] - 200; z < spot[1] + 200; z += 1)
            {
                const here = cover(x + 0.5, z + 0.5);
                if (here === undefined) {continue;}
                const { distance, halfWidth } = terrain.roadAt(x + 0.5, z + 0.5);
                area += here;
                expected += distance < halfWidth;
                // Half a spacing takes in the gravel, and a cell's diagonal carries it on.
                if (distance > halfWidth + 2 * spacingAt(samples.middle, x + 0.5, z + 0.5)) {clear = Math.max(clear, here);}
            }
        }
        assert.ok(expected > 3000 && Math.abs(area / expected - 1) < 0.03, `${area} m² for ${expected}`);
        assert.equal(clear, 0);
    }
});

test("the outer land reaches the foot of the mountains and ends below it", () =>
{
    const depth = ridgeFoot.depth + 10;
    const outer = outerCountry(terrain, ridgeFoot.radius, depth);
    const { x: homeX, z: homeZ } = terrain.home;
    const vertices = outer.positions.length / 3;
    assert.ok(vertices <= vertexLimit);
    const used = new Set(outer.indices);
    let reach = 0;
    for (const i of used)
    {
        const [x, y, z] = outer.positions.subarray(3 * i, 3 * i + 3);
        const away = Math.hypot(x - homeX, z - homeZ);
        reach = Math.max(reach, away);
        if (away > ridgeFoot.radius + 64) {assert.ok(Math.abs(y + depth) < 1e-3, `${y} at ${away}`);}
        assert.ok(outer.normals[3 * i + 1] > 0);
    }
    assert.ok(reach > ridgeFoot.radius);
    // It takes over from the nearer grid on the land the grid itself would show.
    const at = Array.from({ length: vertices }, (_, i) => i).find(i => outer.positions[3 * i] === 1024 && outer.positions[3 * i + 2] === -512);
    const { height } = terrain.surface(1024, -512);
    assert.ok(Math.abs(outer.positions[3 * at + 1] - height) < 1e-3);
});
