import assert from "node:assert/strict";
import { test } from "node:test";

import { highlandRoad } from "../src/highland-road.ts";
import { roadIndex } from "../src/roads.ts";
import { createTerrain } from "../src/terrain.ts";

const near = (actual, expected, label, tolerance = 1e-9) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} is not ${expected}`);

/** Distances from every piece of the links to a point, in link order, without cells. */
function measure(links, x, z)
{
    return links.flatMap(({ name, condition, width, path, start = 0 }) =>
    {
        let along = start;
        return path.slice(1).map(([bx, bz], i) =>
        {
            const [ax, az] = path[i];
            const length = Math.hypot(bx - ax, bz - az);
            const [ux, uz] = [(bx - ax) / length, (bz - az) / length];
            const reach = Math.min(length, Math.max(0, (x - ax) * ux + (z - az) * uz));
            const distance = Math.hypot(x - ax - ux * reach, z - az - uz * reach);
            const right = Math.sign((z - az) * ux - (x - ax) * uz);
            const spot = { link: name, condition, halfWidth: width / 2, distance, side: right * distance, along: along + reach };
            along += length;
            return spot;
        });
    });
}

test("the forest's roads answer as they did before the index took other links", () =>
{
    // Written down from the version that could only hold the forest, to 0.1 mm.
    const { links, roadAt } = createTerrain(1);
    const places = [
        ["right of the bend", 6, -31, "bend", "smooth", 2.2, 1.7963, 33.0292],
        ["left of the bend", 3, -33, "bend", "smooth", 2.2, -1.8078, 32.896],
        ["start of the bend", 0, 25, "bend", "smooth", 2.2, 0, -25],
        ["before the bend", 0, 68, "straight", "smooth", 3, 0, -68],
        // Three links meet in each of these; the one laid out first answers.
        ["south junction", 0, 800, "straight", "smooth", 3, 0, -800],
        ["north junction", 40, -800, "north", "smooth", 2.5, 0, 821.4569],
        ["negative cell", -423, -303, "cut", "rutted", 2, -3, 387],
        // Outside the corner where the south and the east border road end.
        ["beyond an end", 1716, 1618, "Eteläraja", "rutted", 2.3, 9.766, 2924.7545],
    ];
    const lookup = roadIndex(links);
    for (const [label, x, z, link, condition, halfWidth, side, along] of places)
    {
        for (const road of [roadAt(x, z), lookup(x, z)])
        {
            assert.deepEqual([road.link, road.condition, road.halfWidth], [link, condition, halfWidth], label);
            near(road.side, side, `${label}: side`, 1e-3);
            near(road.distance, Math.abs(side), `${label}: distance`, 1e-3);
            near(road.along, along, `${label}: along`, 1e-3);
        }
    }
});

test("a small network gets the same answers from its cells as from measuring every piece", () =>
{
    const links = [
        { name: "main", condition: "smooth", width: 6, path: [[-310, -45], [-20, -30], [35, 60], [290, 75]], start: -120 },
        { name: "crossing", condition: "wet", width: 4, path: [[-90, 210], [-75, -240]], start: 500 },
        { name: "spur", condition: "rutted", width: 3, path: [[35, 60], [50, 190], [120, 230]] },
    ];
    const lookup = roadIndex(links);
    let compared = 0;
    // Steps that fall on both sides of the cells' edges, out to well past every end.
    for (let x = -600; x <= 600; x += 7.3)
    {
        for (let z = -600; z <= 600; z += 7.3)
        {
            const label = `at ${x}, ${z}`;
            const road = lookup(x, z);
            const [first, second] = measure(links, x, z).sort((a, b) => a.distance - b.distance);
            near(road.distance, first.distance, `${label}: distance`);
            near(Math.hypot(x - road.x, z - road.z), first.distance, `${label}: nearest point`);
            // Beyond a corner two pieces are equally near, and rounding decides between them here.
            if (second.distance - first.distance < 1e-9) {continue;}
            assert.deepEqual([road.link, road.condition, road.halfWidth], [first.link, first.condition, first.halfWidth], label);
            near(road.side, first.side, `${label}: side`);
            near(road.along, first.along, `${label}: along`);
            compared++;
        }
    }
    assert.ok(compared > 20_000, `only ${compared} places compared`);
});

test("the earlier of two equally near links wins, and an end is round", () =>
{
    const west = { name: "west", condition: "smooth", width: 5, path: [[-40, 0], [0, 0]], start: 10 };
    const north = { name: "north", condition: "wet", width: 4, path: [[0, 0], [0, -40]] };
    for (const [first, second] of [[west, north], [north, west]])
    {
        const lookup = roadIndex([first, second]);
        assert.equal(lookup(0, 0).link, first.name);
        assert.equal(lookup(-8, -8).link, first.name);
    }
    const { x, z, distance, side, along } = roadIndex([west])(3, 4);
    assert.deepEqual({ x, z, distance, side, along }, { x: 0, z: 0, distance: 5, side: 5, along: 50 });
});

test("links that go on from each other are measured as one road", () =>
{
    const road = highlandRoad();
    let start = 0;
    const lookup = roadIndex(road.links.map(link =>
    {
        const laid = { ...link, start };
        start += link.path.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - link.path[i][0], z - link.path[i][1]), 0);
        return laid;
    }));
    for (let along = 0; along <= road.length; along += 5)
    {
        const { x, z } = road.at(along);
        near(lookup(x, z).along, along, `${along} m along`, 1e-6);
    }
});
