import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { longestCode, readEdits, writeEdits } from "../src/edits-address.ts";
import { createEdits, decodeEdits, encodeEdits, placementVersion } from "../src/edits.ts";
import { placeFloor } from "../src/floor-placement.ts";
import { placeStones } from "../src/gravel.ts";
import { createRandom } from "../src/noise.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { solidAfter, trunkSolids } from "../src/forest-solids.ts";
import { createTerrain } from "../src/terrain.ts";
import { placeWalkTrees } from "../src/tree-placement.ts";
import { stumpShape } from "../src/tree-shape.ts";
import { buildTile, tileAt, tileHeight } from "../src/world-tile.ts";

// The seed plus the change log must give the same forest every time: ids name the same things,
// a code replays exactly or is refused, and the colliders follow each change.

const terrain = createTerrain(1, "shelf");
const trees = placeWalkTrees(terrain);
const patches = placeFloor(terrain, trees, terrain.height);
const stones = placeStones(terrain, terrain.height);
const far = [[0, 130], [-700, 420], [1300, -1000]].map(([x, z]) => buildTile(terrain, tileAt(terrain, x, z)));

/** A log that takes every id. */
function openLog(start)
{
    const edits = createEdits(start ?? []);
    edits.offer(() => [...trees, ...patches, ...stones, ...far.flatMap(tile => tile.trees)]);
    return edits;
}

test("every seeded tree, floor patch and road stone has an id of its own", () =>
{
    const ids = [...trees, ...patches, ...stones, ...far.flatMap(tile => tile.trees)].map(({ id }) => id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(far.every(tile => tile.trees.length > 0));
    assert.deepEqual(trees.map(({ id }) => id), placeWalkTrees(createTerrain(1, "shelf")).map(({ id }) => id));
});

test("the ids stay on the same things until the placement version is raised", () =>
{
    const hash = createHash("sha256");
    for (const { id, x, z } of [...trees, ...patches, ...stones, ...far.flatMap(tile => tile.trees)])
    {
        hash.update(`${id} ${x.toFixed(2)} ${z.toFixed(2)}\n`);
    }
    for (const { roots } of far)
    {
        for (let i = 0; i < roots.length; i += 7) {hash.update(`${roots[i].toFixed(2)} ${roots[i + 2].toFixed(2)}\n`);}
    }
    assert.deepEqual([placementVersion, hash.digest("hex").slice(0, 16)], [1, "4613b7833dae5d6b"],
        "Placement changed, so old change logs would hit the wrong things: raise `placementVersion` in src/edits.ts and pin the new pair here.");
});

test("the lakebed's shape, which the address can change, moves nothing on land", () =>
{
    const plain = createTerrain(1, "001");
    assert.deepEqual(placeWalkTrees(plain), trees);
    for (const { tile, trees: stand, roots } of far)
    {
        const again = buildTile(plain, tile);
        assert.deepEqual(again.trees, stand);
        assert.equal(again.roots.length, roots.length);
    }
});

test("a log comes back from its code exactly, and any other is refused with the reason", () =>
{
    const edits = openLog();
    const [tree] = trees;
    const [away] = far[1].trees;
    edits.apply({ kind: "cut", target: tree.id, height: 0.4049, side: -90.2 });
    edits.apply({ kind: "clear", target: patches[7].id });
    edits.apply({ kind: "cut", target: away.id, height: 1.1, side: 725 });
    assert.deepEqual(edits.list()[0], { kind: "cut", target: tree.id, height: 0.4, side: 270, index: 0 });
    assert.deepEqual(edits.list().map(({ index }) => index), [0, 1, 2]);
    const code = encodeEdits(1, edits.list());
    assert.equal(new URLSearchParams({ code }).toString(), `code=${code}`);
    assert.deepEqual(decodeEdits(code, 1), { edits: edits.list() });
    assert.equal(encodeEdits(1, []), "");
    assert.deepEqual(decodeEdits("", 1), { edits: [] });

    assert.match(decodeEdits(code, 2).refused, /seed 1, not 2/);
    assert.match(decodeEdits(code.replace(/^\d+/, "999"), 1).refused, /another version/);
    const damaged = [code.slice(0, -5), code + ".", code.replace("c*t", "c*f"), code + code.slice(code.indexOf(".c")), "nonsense", "1.1.c*t5*9999*0*0", "1.1.c*t5*40*0", "1.1.x*t5*0"];
    for (const text of damaged)
    {
        const read = decodeEdits(text, 1);
        assert.deepEqual(read.edits, [], text);
        assert.match(read.refused, /damaged/, text);
    }
});

test("a change needs a target in the scene, once, and sensible numbers", () =>
{
    const edits = openLog();
    const seen = [];
    edits.watch(ids => { seen.push([...ids]); });
    const cut = { kind: "cut", target: trees[3].id, height: 0.5, side: 0 };
    for (const wrong of [{ ...cut, height: 0 }, { ...cut, height: 4 }, { ...cut, side: Number.NaN }, { ...cut, target: patches[0].id }, { ...cut, target: "t999999" }, { ...cut, kind: "burn" }, { kind: "clear", target: trees[3].id }])
    {
        assert.throws(() => edits.apply(wrong), JSON.stringify(wrong));
    }
    edits.apply(cut);
    assert.throws(() => edits.apply(cut), /already/);
    assert.equal(edits.of(cut.target).height, 0.5);
    edits.show(false);
    assert.equal(edits.of(cut.target), undefined);
    assert.equal(edits.list().length, 1);
    edits.show(true);
    edits.reset();
    assert.equal(edits.of(cut.target), undefined);
    assert.deepEqual(seen, [[cut.target], [cut.target], [cut.target], [cut.target]]);
    const { x, z } = trees[3];
    const [nearest, ...others] = edits.near(x, z, 6);
    assert.deepEqual([nearest.id, nearest.kind], [trees[3].id, trees[3].kind]);
    assert.ok(others.every(thing => Math.hypot(thing.x - x, thing.z - z) <= 6));
});

test("a short log lives in the address and a long one in the browser", () =>
{
    const kept = new Map();
    const slot = () => ({ getItem: key => kept.get(key) ?? null, setItem: (key, value) => { kept.set(key, value); }, removeItem: key => { kept.delete(key); } });
    const forbidden = () => { throw new Error("no storage"); };
    const cuts = count => trees.slice(0, count).map(({ id }, index) => ({ kind: "cut", target: id, height: 0.4, side: 10, index }));
    const short = writeEdits("?seed=1&view=grove&pause", 1, cuts(2), slot);
    assert.equal(short.place, "address");
    assert.ok(short.search.startsWith("?seed=1&view=grove&pause&edits=1.1.c*t"));
    assert.deepEqual(readEdits(short.search, 1, slot).edits, cuts(2));
    assert.equal(kept.size, 0);

    assert.ok(encodeEdits(1, cuts(200)).length > longestCode);
    const long = writeEdits(short.search, 1, cuts(200), slot);
    assert.deepEqual(long, { search: "?seed=1&view=grove&pause&edits=local", place: "browser" });
    assert.deepEqual(readEdits(long.search, 1, slot).edits, cuts(200));
    assert.match(readEdits(long.search, 2, slot).refused, /another browser/);
    assert.match(readEdits(long.search, 1, forbidden).refused, /another browser/);
    assert.deepEqual(writeEdits("?pause", 1, cuts(200), forbidden), { search: "?pause", place: "nowhere" });

    assert.deepEqual(writeEdits(long.search, 1, [], slot), { search: "?seed=1&view=grove&pause", place: "address" });
    assert.equal(kept.size, 0);
});

test("cutting a tree swaps its trunk for a stump in Jolt, live, replayed and after a reset", async () =>
{
    const jolt = await initJolt();
    const flat = { ...terrain, height: () => 0 };
    const count = 9;
    const samples = { heights: new Float32Array(count * count), count, spacing: 8, origin: { x: -32, z: -32 } };
    const stand = trunkSolids([
        { id: "t1", x: 3, z: 3, radius: 0.25, height: 18 },
        { id: "t2", x: 9, z: 9, radius: 0.25, height: 18 },
        { id: "t3", x: -9, z: 9, radius: 0.25, height: 18 },
    ], () => 0);
    const world = start =>
    {
        const edits = createEdits(start);
        edits.offer(() => stand);
        const physics = createForestPhysics(jolt, flat, stand, samples, solidAfter(edits));
        edits.watch(physics.refresh);
        return { edits, physics };
    };
    const settle = (physics, probe) =>
    {
        for (let i = 0; i < 300; i++) {physics.step();}
        return probe.position();
    };
    const live = world([]);
    const before = live.physics.world.GetPhysicsSystem().GetNumBodies();
    live.edits.apply({ kind: "cut", target: "t1", height: 0.6, side: 0 });
    assert.equal(live.physics.world.GetPhysicsSystem().GetNumBodies(), before);
    const onStump = live.physics.drop(3, 3, 1);
    const rest = settle(live.physics, onStump);
    assert.ok(Math.abs(rest[1] - 0.7) < 0.03, `rests at ${rest[1]}`);
    assert.ok(onStump.resting());

    const replay = world(live.edits.list());
    assert.deepEqual(settle(replay.physics, replay.physics.drop(3, 3, 1)), rest);

    // The trunk comes back under the box and pushes it out; its neighbour in the same tile never went.
    live.edits.reset();
    assert.ok(!onStump.resting());
    const pushed = settle(live.physics, onStump);
    assert.ok(Math.hypot(pushed[0] - 3, pushed[2] - 3) > 0.25 && pushed[1] < 0.2, String(pushed));
    const beside = settle(live.physics, live.physics.drop(9, 9, 1));
    assert.ok(Math.hypot(beside[0] - 9, beside[2] - 9) > 0.25);
    live.physics.dispose();
    replay.physics.dispose();
});

test("a streamed tile keeps its stumps and forgets them with the tile", async () =>
{
    const jolt = await initJolt();
    const { tile, grid, trees: stand } = far[0];
    const [tree] = stand.filter(({ young }) => !young);
    const edits = createEdits([{ kind: "cut", target: tree.id, height: 0.5, side: 0, index: 0 }]);
    const physics = createForestPhysics(jolt, terrain, [], undefined, solidAfter(edits));
    edits.watch(physics.refresh);
    const system = physics.world.GetPhysicsSystem();
    const before = system.GetNumBodies();
    const height = (x, z) => tileHeight(tile, grid.positions, x, z);
    const arrive = () => physics.addTile(grid.samples, trunkSolids(stand, height));
    arrive()();
    assert.equal(system.GetNumBodies(), before);
    const release = arrive();
    const box = physics.drop(tree.x, tree.z, 1);
    for (let i = 0; i < 300; i++) {physics.step();}
    assert.ok(Math.abs(box.position()[1] - height(tree.x, tree.z) - 0.6) < 0.04, `rests at ${box.position()[1]}`);
    release();
    // Changing what has gone with its tile builds nothing.
    edits.reset();
    assert.equal(system.GetNumBodies(), before + 1);
    physics.dispose();
});

test("a stump is the foot of its tree with a closed face at the cut", () =>
{
    for (const kind of ["pine", "birch", "spruce"])
    {
        for (const young of [false, true])
        {
            const shape = () => stumpShape({ kind, young }, 32, 0.5, 1, createRandom(5));
            const { wood, face } = shape();
            assert.deepEqual(shape().face.attributes.position.array, face.attributes.position.array);
            const normal = face.attributes.normal;
            const position = face.attributes.position;
            for (let i = 25; i < normal.count; i++) {assert.ok(normal.getY(i) > 0.8, `face ${i} looks ${normal.getY(i)}`);}
            const last = wood.attributes.position.count - 25;
            for (let i = 0; i < 25; i++)
            {
                assert.ok(Math.abs(position.getY(position.count - 25 + i) - wood.attributes.position.getY(last + i)) < 1e-6);
                assert.ok(Math.abs(wood.attributes.position.getY(last + i) - 0.5) < 0.08);
            }
        }
    }
});

test("only young trees break or bend, and a damaged resting pose is refused", () =>
{
    const edits = createEdits([]);
    edits.offer(() => [{ id: "t1", kind: "pine", x: 0, z: 0, young: true }, { id: "t2", kind: "pine", x: 1, z: 0, young: false }]);
    for (const kind of ["break", "bend"]) {assert.throws(() => edits.apply({ kind, target: "t2", side: 0 }), /too thick/);}
    edits.apply({ kind: "break", target: "t1", side: -90.4 });
    edits.settle("t1", [10.4, 2, -30, 900, 0, -450]);
    const code = encodeEdits(1, edits.list());
    assert.equal(code, `${placementVersion}.1.b*t1*270*0*10*2*-30*900*0*-450`);
    assert.deepEqual(decodeEdits(code, 1).edits, edits.list());
    assert.deepEqual(decodeEdits(`${placementVersion}.1.l*t1*270*0`, 1).edits, [{ kind: "bend", target: "t1", side: 270, index: 0 }]);
    for (const record of ["b*t1*270*0*10*2", "b*t1*270*0*10*2*-30*900*0*-9000", "l*t1*400*0", "b*f1*0*0"]) {assert.ok(decodeEdits(`${placementVersion}.1.${record}`, 1).refused, record);}
});
