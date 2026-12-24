import assert from "node:assert/strict";
import { test } from "node:test";

import { createNoise2 } from "../src/noise.ts";
import { innerHalf, landmarks, outerGround, outerRoads } from "../src/outer-ring.ts";
import { roadGraph } from "../src/road-graph.ts";
import { createTerrain } from "../src/terrain.ts";

const terrain = createTerrain(1, "shelf");
const roads = outerRoads();

/** The nearest road by measuring every piece, as the index must find it. */
function measured(x, z)
{
    let least = Infinity;
    for (const { path } of terrain.links)
    {
        for (let i = 1; i < path.length; i++)
        {
            const [ax, az] = path[i - 1];
            const [dx, dz] = [path[i][0] - ax, path[i][1] - az];
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
            least = Math.min(least, Math.hypot(x - ax - dx * t, z - az - dz * t));
        }
    }
    return least;
}

test("the outer roads join the network without a dead end and turn smoothly", () =>
{
    const ways = roadGraph(terrain.links);
    const nodes = [...new Set(ways.map(({ from }) => from))];
    assert.deepEqual(nodes.filter(({ ways: leaving }) => leaving.length < 2).map(({ at }) => at), []);
    const reached = new Set([nodes[0]]);
    for (const node of reached) {for (const { to } of node.ways) {reached.add(to);}}
    assert.equal(reached.size, nodes.length);
    for (const { name, path } of roads)
    {
        for (let i = 1; i < path.length; i++)
        {
            const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
            const length = Math.hypot(bx - ax, bz - az);
            assert.ok(length > 2 && length < 32, `${name} has a piece of ${length} m`);
            assert.ok(Math.max(Math.abs(bx), Math.abs(bz)) < terrain.bounds.radius - 200, `${name} nears the border`);
            const next = path[i + 1];
            if (!next) {continue;}
            const turn = Math.atan2(next[1] - bz, next[0] - bx) - Math.atan2(bz - az, bx - ax);
            assert.ok(Math.cos(turn) > Math.cos(0.2), `${name} has a corner at ${bx}, ${bz}`);
        }
    }
});

test("the index finds the nearest road everywhere", () =>
{
    for (let x = -2040; x <= 2040; x += 97)
    {
        for (let z = -2040; z <= 2040; z += 89) {assert.ok(Math.abs(terrain.roadAt(x, z).distance - measured(x, z)) < 1e-9, `at ${x}, ${z}`);}
    }
});

test("the outer hills, bogs and clear-cuts leave the inner square alone", () =>
{
    const { bog, clearCut, grade } = outerGround(createNoise2(1), createNoise2(102));
    const edge = innerHalf + 0.1;
    // Just outside there is nothing either, so the square's border has no step.
    for (let along = -edge; along <= edge; along += 2)
    {
        for (const [x, z] of [[along, edge], [along, -edge], [edge, along], [-edge, along], [along, 700], [700, along]])
        {
            assert.equal(bog(x, z), 0);
            assert.ok(!clearCut(x, z));
            assert.equal(grade(5, x, z), 5, `at ${x}, ${z}`);
        }
    }
});

test("each landmark is what the maps call it, for other seeds too", () =>
{
    for (const seed of [1, 7, 42])
    {
        const world = createTerrain(seed, "shelf");
        for (const { name, kind, x, z } of landmarks)
        {
            assert.equal(world.bog(x, z) > 0.9, kind === "bog", name);
            assert.equal(world.clearCut(x, z), kind !== "hill", name);
        }
        assert.ok(world.height(-1420, -1290) > 50);
        assert.ok(world.height(-330, 1390) - world.height(-330, 1240) > 10);
        // Level enough to walk the bog.
        assert.ok(Math.abs(world.height(900, 1320) - world.height(1120, 1320)) < 5);
        for (const { name, path } of roads)
        {
            for (let i = 1; i < path.length; i++)
            {
                const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
                const climb = Math.abs(world.height(bx, bz) - world.height(ax, az)) / Math.hypot(bx - ax, bz - az);
                assert.ok(climb < 0.45, `${name} climbs ${climb} at ${ax}, ${az}`);
            }
        }
    }
});
