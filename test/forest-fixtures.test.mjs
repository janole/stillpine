import assert from "node:assert/strict";
import { test } from "node:test";

import { decodeEdits, encodeEdits } from "../src/edits.ts";
import { fullSearch, readScene, sceneSearch, shortSearch } from "../src/scenes.ts";
import { readSettings } from "../src/settings.ts";
import { createTerrain } from "../src/terrain.ts";
import { placeWalkTrees } from "../src/tree-placement.ts";
import { buildTile, tileAt, tileHeight } from "../src/world-tile.ts";

// A few places in the Finnish forest and a few links to it, written down as they were before there
// was a second world to choose. The other tests compare the forest with itself, so they still pass
// when all of it moves; these don't. A failure means an existing link shows another place. Change a
// number here only if that is intended. Positions, heights and distances are in metres.

/** Numbers here are rounded to 0.1 mm. A millimetre allows for that and for sums done in another order, and is far less than anyone could see or feel. */
const tolerance = 1e-3;
const close = (actual, expected, label) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} is not within ${tolerance} of ${expected}`);

/** The roads are the same for every seed. `side` is positive to the right of the centreline. */
const places = {
    "right of the bend": { x: 6, z: -31, link: "bend", condition: "smooth", halfWidth: 2.2, side: 1.7963, along: 33.0292 },
    "left of the bend": { x: 3, z: -33, link: "bend", condition: "smooth", halfWidth: 2.2, side: -1.8078, along: 32.896 },
    "north road": { x: 54, z: -420, link: "north", condition: "smooth", halfWidth: 2.5, side: 1.5948, along: 440.6535 },
    // On the edge between two tiles that both lie at negative x and z.
    "tile seam": { x: -436, z: -290, link: "cut", condition: "rutted", halfWidth: 2, side: 10, along: 374 },
    "ford": { x: 102, z: 16, link: "ford", condition: "wet", halfWidth: 2, side: -0.0423, along: 123.7085 },
    // Suurselkä, the large lake in the east, on its western bank and off it.
    "outer bank": { x: 1270, z: 120, link: "Selkätie", condition: "smooth", halfWidth: 2.75, side: 35.0749, along: 647.9452 },
    "outer lakebed": { x: 1300, z: 120, link: "Selkätie", condition: "smooth", halfWidth: 2.75, side: 64.7714, along: 652.2017 },
};

/** What a seed does vary: [ground height, distance to the shore], the level of the outer lake and one tree by its id, on the walk and in the tile east of the seam. */
const forests = [
    {
        seed: 1,
        ground: {
            "right of the bend": [-1.4172, 47.6759],
            "left of the bend": [-1.4056, 50.3038],
            "north road": [5.298, 343.7202],
            "tile seam": [5.3114, 548.8313],
            "ford": [-6.8779, -0.7919],
            "outer bank": [-0.7588, 4.4516],
            "outer lakebed": [-9.4002, -25.5484],
        },
        outerLevel: -1.3874,
        walkTree: { id: "t1004", x: -78.2436, z: -24.3388, height: 22.1669, kind: "pine", young: false },
        tileTree: { id: "t7_-14_-8", x: -434.8968, z: -279.5445, height: 13.9616, kind: "birch", young: false },
    },
    {
        seed: 2,
        ground: {
            "right of the bend": [-1.4213, 50.8132],
            "left of the bend": [-1.4062, 54.3341],
            "north road": [5.3027, 343.7202],
            "tile seam": [5.7533, 548.8313],
            "ford": [-6.8784, -0.7919],
            "outer bank": [-0.5182, 5.7334],
            "outer lakebed": [-8.9336, -24.2666],
        },
        outerLevel: -1.2653,
        walkTree: { id: "t1004", x: -78.4562, z: -22.6972, height: 16.4626, kind: "pine", young: false },
        tileTree: { id: "t12_-14_-8", x: -430.9348, z: -292.2205, height: 1.8026, kind: "pine", young: true },
    },
].map(forest => ({ ...forest, terrain: createTerrain(forest.seed, "shelf") }));

function sameTree(trees, expected, label)
{
    const tree = trees.find(({ id }) => id === expected.id);
    assert.ok(tree, `${label}: no ${expected.id}`);
    for (const key of ["x", "z", "height"]) {close(tree[key], expected[key], `${label}: ${key} of ${tree.id}`);}
    assert.deepEqual([tree.kind, tree.young], [expected.kind, expected.young], `${label}: ${tree.id}`);
}

test("the same roads pass the same places", () =>
{
    for (const { seed, terrain } of forests)
    {
        for (const [name, { x, z, link, condition, halfWidth, side, along }] of Object.entries(places))
        {
            const label = `seed ${seed}, ${name}`;
            const road = terrain.roadAt(x, z);
            assert.deepEqual([road.link, road.condition, road.halfWidth], [link, condition, halfWidth], label);
            close(road.side, side, `${label}: side`);
            close(road.along, along, `${label}: along`);
        }
        const { name, condition, width, path } = terrain.links.find(link => link.name === "ridge");
        assert.deepEqual({ name, condition, width, path }, { name: "ridge", condition: "smooth", width: 5, path: [[360, 120], [520, -420]] });
    }
});

test("the ground and the banks keep their heights", () =>
{
    for (const { seed, terrain, ground, outerLevel } of forests)
    {
        for (const [name, [height, shore]] of Object.entries(ground))
        {
            const { x, z } = places[name];
            close(terrain.height(x, z), height, `seed ${seed}, ${name}: height`);
            close(terrain.shore(x, z), shore, `seed ${seed}, ${name}: shore`);
        }
        close(terrain.home.level, -6.5675, `seed ${seed}: level of the first lake`);
        const { x, z } = places["outer bank"];
        const lake = terrain.lakeAt(x, z);
        assert.equal(lake.name, "Suurselkä");
        close(lake.level, outerLevel, `seed ${seed}: level of the outer lake`);
    }
});

test("the tiles on both sides of a seam have its height, and the trees keep their ids", () =>
{
    const { x, z } = places["tile seam"];
    for (const { seed, terrain, ground, walkTree, tileTree } of forests)
    {
        const [west, east] = [x - 1, x].map(at => buildTile(terrain, tileAt(terrain, at, z)));
        assert.deepEqual([west.tile, east.tile], [{ x: -470, z: -312, core: false }, { x: -436, z: -312, core: false }]);
        for (const { tile, grid } of [west, east])
        {
            close(tileHeight(tile, grid.positions, x, z), ground["tile seam"][0], `seed ${seed}: tile at ${tile.x}`);
        }
        sameTree(east.trees, tileTree, `seed ${seed}, tile`);
        sameTree(placeWalkTrees(terrain), walkTree, `seed ${seed}, walk`);
    }
});

test("a change log from an old link still names its trees", () =>
{
    // Cut the two trees of seed 1 above, half a metre up.
    const code = "1.1.c*t1004*50*90*0.c*t7_-14_-8*50*180*1";
    const { edits, refused } = decodeEdits(code, 1);
    assert.equal(refused, undefined);
    assert.deepEqual(edits, [
        { kind: "cut", target: forests[0].walkTree.id, height: 0.5, side: 90, index: 0 },
        { kind: "cut", target: forests[0].tileTree.id, height: 0.5, side: 180, index: 1 },
    ]);
    assert.equal(encodeEdits(1, edits), code);
});

test("old links keep their meaning, and what they say wins over their scene", () =>
{
    const plain = "?view=bend&seed=2&t=8&pause&dpr=1";
    assert.equal(fullSearch(plain), plain);
    const { seed, view, time, paused, pixelRatio, light } = readSettings(plain);
    assert.deepEqual({ seed, view, time, paused, pixelRatio, light }, { seed: 2, view: "bend", time: 8, paused: true, pixelRatio: 1, light: "overcast" });

    const link = "?scene=rain-drive&light=morning&fx=spray:off&seed=2";
    const full = fullSearch(link);
    assert.equal(readScene(full).id, "rain-drive");
    // Compared by name, since the order of parameters means nothing.
    assert.deepEqual(Object.fromEntries(new URLSearchParams(full)), {
        scene: "rain-drive", seed: "2", view: "spruces", light: "morning", precipitation: "rain:0.8", puddles: "on",
        fx: "plants:mixed,verge:bands,stretch:dense,spray:off",
    });
    assert.equal(shortSearch(full), link);
    // The next scene keeps the seed, which is the player's, and drops the light, which was this drive's.
    assert.deepEqual(Object.fromEntries(new URLSearchParams(sceneSearch(link, "lake"))), { scene: "lake", seed: "2" });
});
