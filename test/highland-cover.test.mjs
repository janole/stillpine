import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { boulderCircles } from "../src/dense-stretch.ts";
import { editsKeeper, longestCode } from "../src/edits-address.ts";
import { encodeEdits } from "../src/edits.ts";
import { placeFloor } from "../src/floor-placement.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { trunkSolids } from "../src/forest-solids.ts";
import { groundSamples } from "../src/ground-samples.ts";
import { buildLake } from "../src/lake-data.ts";
import { readSettings } from "../src/settings.ts";
import { streamWorld } from "../src/stream.ts";
import { placeWalkTrees } from "../src/tree-placement.ts";
import { createWorld } from "../src/world.ts";
import { buildTile, shelterAround, tileAt, treesNear, walkDeadwood } from "../src/world-tile.ts";

// The highlands are open country: no tree, log or stump is placed there, so nothing has to be
// hidden or taken out of the physics later, and the forest's change log means nothing to them.

const worlds = [1, 2, 17].flatMap(seed => [false, true].map(dense => createWorld({ name: "highland", seed, bed: "shelf", dense })));
const forest = createWorld({ name: "forest", seed: 1, bed: "shelf", dense: false });

/** The walk's edge, every start on the road and open ground far from it. */
function outerTiles(terrain)
{
    const { core } = terrain;
    const places = [[core.x + core.radius + 1, core.z], [-1550, -1170], [1500, 1500], ...[40, 2480, 3800, 7310, 8900].map(along =>
    {
        const { x, z } = terrain.roadPoint(along);
        return [x, z];
    })];
    return places.map(([x, z]) => tileAt(terrain, x, z)).filter(tile => !tile.core);
}

test("no tree or deadwood stands on the walk or the tiles, with the dense stretch asked for too", () =>
{
    // The same questions find plenty in the forest.
    const stand = placeWalkTrees(forest);
    assert.ok(stand.length > 1000);
    assert.ok(walkDeadwood(forest, stand, forest.height, []).length > 50);
    for (const terrain of worlds)
    {
        const trees = placeWalkTrees(terrain);
        assert.deepEqual(trees, []);
        assert.deepEqual(walkDeadwood(terrain, trees, terrain.height, []), []);
        const tiles = outerTiles(terrain);
        assert.ok(tiles.length >= 7);
        const shelter = shelterAround(terrain);
        for (const tile of tiles)
        {
            const { trees: spots, deadwood, roots } = buildTile(terrain, tile);
            assert.deepEqual([spots, deadwood, treesNear(terrain, tile)], [[], [], []]);
            assert.ok(roots.every(Number.isFinite));
            assert.equal(shelter(tile.x + 5, tile.z + 5), 0);
            assert.equal(terrain.bog(tile.x + 5, tile.z + 5), 0);
        }
    }
});

test("no twigs lie on the walk and no limbs in the lake", () =>
{
    const kinds = terrain => new Set(placeFloor(terrain, placeWalkTrees(terrain), terrain.height).map(({ kind }) => kind));
    assert.ok(kinds(forest).has("twig"));
    const [terrain] = worlds;
    assert.ok(!kinds(terrain).has("twig"));
    const { water } = readSettings("?bed=shelf");
    const lake = buildLake(terrain, terrain.home, { water: { ...water, bed: "shelf" }, layers: ["ground", "lakebed"] });
    assert.ok(lake.stones.length > 0);
    assert.equal(lake.logs.matrices.length, 0);
});

test("streamed tiles bring ground and the drawn granite to Jolt, but no trunk or log", async () =>
{
    const jolt = await initJolt();
    const { Worker } = globalThis;
    // Without a worker's answers, `ensure` builds the tiles here.
    globalThis.Worker = class extends EventTarget { postMessage() { /* Never answers. */ } };
    try
    {
        const solidsIn = (terrain, tiles, boulders = true) =>
        {
            const physics = createForestPhysics(jolt, terrain, trunkSolids(placeWalkTrees(terrain), terrain.height), groundSamples(terrain));
            const added = [];
            const trunks = { add: list => { added.push(...list); return () => undefined; } };
            const stream = streamWorld(terrain, false, [], [], physics, trunks, { trees: true, deadwood: true, boulders });
            for (const { x, z } of tiles) {stream.ensure(x + 1, z + 1);}
            assert.equal(stream.stats().loads, tiles.length);
            return { trunks: added.length, solids: physics.find(() => true).length };
        };
        const inForest = solidsIn(forest, [tileAt(forest, -420, -280)]);
        assert.ok(inForest.trunks > 0 && inForest.solids > inForest.trunks);
        for (const terrain of worlds.slice(0, 2))
        {
            const tiles = outerTiles(terrain);
            const rocks = tiles.flatMap(tile => buildTile(terrain, tile).rocks);
            assert.ok(rocks.length > 0);
            assert.deepEqual(solidsIn(terrain, tiles), { trunks: rocks.flatMap(boulderCircles).length, solids: rocks.length });
            assert.deepEqual(solidsIn(terrain, tiles, false), { trunks: 0, solids: 0 });
        }
    }
    finally {globalThis.Worker = Worker;}
});

test("the highlands leave a forest log of the same seed alone, in the address and in the browser", () =>
{
    const kept = new Map();
    const touched = [];
    const slot = () => ({
        getItem: key => { touched.push(key); return kept.get(key) ?? null; },
        setItem: (key, value) => { touched.push(key); kept.set(key, value); },
        removeItem: key => { touched.push(key); kept.delete(key); },
    });
    const woods = editsKeeper(forest, slot);
    const open = editsKeeper(worlds[0], slot);
    const cuts = count => placeWalkTrees(forest).slice(0, count).map(({ id }, index) => ({ kind: "cut", target: id, height: 0.4, side: 10, index }));
    assert.ok(encodeEdits(1, cuts(200)).length > longestCode);
    for (const [log, place] of [[cuts(2), "address"], [cuts(200), "browser"]])
    {
        const saved = woods.write("?seed=1", log);
        assert.equal(saved.place, place);
        const before = new Map(kept);
        touched.length = 0;
        assert.deepEqual(open.read(saved.search), { edits: [] });
        for (const changes of [[], cuts(1), cuts(200)])
        {
            assert.deepEqual(open.write(saved.search, changes), { search: saved.search, place: "nowhere" });
        }
        assert.deepEqual(touched, []);
        assert.deepEqual(kept, before);
        assert.deepEqual(woods.read(saved.search), { edits: log });
    }
    assert.equal(kept.has("stillpine.edits.1"), true);
    // A log the forest would refuse is no concern of the highlands either.
    assert.deepEqual(open.read("?edits=damaged"), { edits: [] });
});
