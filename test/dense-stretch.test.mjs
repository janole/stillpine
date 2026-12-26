import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { boulderHull, boulderShape, boulderSolids } from "../src/boulder-shape.ts";
import { boulderCircles, boulderSizes, stretchLength, stretchPoint } from "../src/dense-stretch.ts";
import { physicsWalker } from "../src/character.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { trunkSolids } from "../src/forest-solids.ts";
import { createTerrain } from "../src/terrain.ts";
import { brokenShape, treeShape } from "../src/tree-shape.ts";
import { walkGround } from "../src/walk-ground.ts";
import { buildTile, tileAt } from "../src/world-tile.ts";

// The closed-in stretch only adds: every tree, plant and id of the plain forest stays what it is,
// and nothing it adds stands where a car has to pass.

const worlds = [1, 2, 3].map(seed =>
{
    const [plain, dense] = [false, true].map(on => createTerrain(seed, "shelf", undefined, on));
    const tiles = new Map();
    for (let u = -30; u <= stretchLength + 30; u += 15)
    {
        for (const side of [-34, 0, 34])
        {
            const { x, z } = stretchPoint(plain, u, side);
            const tile = tileAt(plain, x, z);
            if (!tile.core) {tiles.set(`${tile.x},${tile.z}`, tile);}
        }
    }
    const [off, on] = [plain, dense].map(terrain => [...tiles.values()].map(tile => buildTile(terrain, tile)));
    const trees = on.flatMap(tile => tile.trees);
    return { seed, plain, dense, off, on, trees, added: trees.filter(({ kind }) => kind === "spruce"), rocks: on.flatMap(tile => tile.rocks) };
});

test("the dense stretch leaves every seeded tree and plant number as it was", () =>
{
    for (const { off, on, added, rocks } of worlds)
    {
        assert.ok(added.length > 250 && rocks.length > 25, `${added.length} spruces, ${rocks.length} rocks`);
        for (const [i, tile] of on.entries())
        {
            const before = off[i];
            assert.equal(before.rocks.length, 0);
            assert.ok(before.trees.every(({ kind }) => kind !== "spruce"));
            assert.deepEqual(tile.trees.filter(({ kind }) => kind !== "spruce"), before.trees);
            assert.equal(tile.roots.length, before.roots.length);
            for (let j = 0; j < tile.roots.length; j++)
            {
                assert.ok(tile.roots[j] === before.roots[j] || j % 7 === 4 && tile.roots[j] === 0);
            }
        }
    }
});

test("the added spruces have ids of their own, which stay on the same trees", () =>
{
    for (const { trees, added } of worlds)
    {
        assert.equal(new Set(trees.map(({ id }) => id)).size, trees.length);
        for (const { id } of added) {assert.match(id, /^t1\d{5}$/);}
    }
    const hash = createHash("sha256");
    for (const { id, x, z } of worlds[0].added) {hash.update(`${id} ${x.toFixed(2)} ${z.toFixed(2)}\n`);}
    assert.equal(hash.digest("hex").slice(0, 16), "b0f80e3cea21b577", "The added trees moved, so change logs made there would hit the wrong ones: raise `placementVersion` in src/edits.ts and pin the new hash here.");
});

test("the gravel, the junction and the view down the road stay clear", () =>
{
    for (const { dense, added, rocks } of worlds)
    {
        for (const { x, z, radius, young } of added)
        {
            assert.ok(dense.roadAt(x, z).edge > radius + (young ? 0.3 : 1.5));
            assert.ok(dense.shore(x, z) > 4);
        }
        for (const { x, z, radius } of rocks.flatMap(boulderCircles)) {assert.ok(dense.roadAt(x, z).edge > radius + 0.3);}
        const start = stretchPoint(dense, 0);
        const along = ({ x, z }) => (x - start.x) * -Math.sin(start.yaw) + (z - start.z) * -Math.cos(start.yaw);
        assert.ok([...added, ...rocks].every(spot => along(spot) > -6 && along(spot) < stretchLength + 8));
        // Nothing stands within a rock or in another tree.
        for (const rock of rocks.flatMap(boulderCircles))
        {
            assert.ok(added.every(({ x, z, radius }) => Math.hypot(x - rock.x, z - rock.z) > 0.9 * rock.radius + radius));
        }
    }
});

test("rocks are closed, stand on their footprint and collide where they are drawn", async t =>
{
    for (const [shape, [long, tall, deep]] of boulderSizes.entries())
    {
        const [near, far] = [true, false].map(detail => boulderShape(shape, 1, detail));
        assert.ok(far.index.count < near.index.count / 3);
        for (const { attributes: { position, normal, moss } } of [near, far])
        {
            assert.ok([position, normal, moss].every(({ array }) => array.every(Number.isFinite)));
            const high = Array.from({ length: position.count }, (_, i) => position.getY(i));
            assert.ok(Math.abs(Math.max(...high) - tall) < 0.15 && Math.min(...high) < -0.4 * tall);
        }
        for (const [x, y, z] of boulderHull(shape, 1)) {assert.ok(Math.abs(x) < long + 0.15 && y < tall + 0.15 && Math.abs(z) < deep + 0.15);}
    }

    const flat = { ...createTerrain(1, "shelf"), core: { x: 0, z: 0, radius: 60 }, height: () => 0, shore: () => 50 };
    const rocks = boulderSizes.map((_, shape) => ({ x: shape * 8 - 16, z: 0, shape, scale: 1.2, turn: 0.4, tone: 0 }));
    const spruce = { id: "t100000", x: 0, z: 20, radius: 0.16, height: 14, turn: 0, young: false, kind: "spruce" };
    const physics = createForestPhysics(await initJolt(), flat, [...boulderSolids(rocks, 1, () => 0), ...trunkSolids([spruce], () => 0)]);
    t.after(() => physics.dispose());
    for (const [name, x, z] of [...rocks.map(rock => [`shape ${rock.shape}`, rock.x, rock.z]), ["spruce", spruce.x, spruce.z]])
    {
        const walker = physicsWalker(physics, walkGround(flat), { x, z: z + 5, yaw: 0, pitch: 0 }, {});
        for (let i = 0; i < 240; i++) {walker.move({ yaw: 0, pitch: 0 }, { forward: 1, strafe: 0, turn: 0, run: false }, 1 / 60);}
        const stopped = Math.hypot(walker.pose().x - x, walker.pose().z - z);
        assert.ok(walker.pose().z > z && stopped > 0.3 && stopped < 4, `${name}: ${stopped}`);
        walker.dispose();
    }
});

test("spruces carry boughs to the ground, and their simpler shape fills the same outline", () =>
{
    const outline = ({ attributes: { position } }) =>
    {
        const y = Array.from({ length: position.count }, (_, i) => position.getY(i));
        const reach = Array.from({ length: position.count }, (_, i) => Math.hypot(position.getX(i), position.getZ(i)));
        return { low: Math.min(...y), high: Math.max(...y), wide: Math.max(...reach) };
    };
    for (const stock of [{ young: false }, { young: false, shaded: true }, { young: true }])
    {
        for (const seed of [1, 32])
        {
            const [near, far] = [true, false].map(detail => treeShape({ kind: "spruce", ...stock }, seed, detail));
            for (const geometry of [near.wood, near.foliage, far.wood, far.foliage])
            {
                for (const { array } of Object.values(geometry.attributes)) {assert.ok(array.every(Number.isFinite));}
                assert.ok(geometry.index.array.every(i => i < geometry.attributes.position.count));
            }
            assert.ok(far.foliage.index.count < near.foliage.index.count / 3);
            const [a, b] = [outline(near.foliage), outline(far.foliage)];
            assert.ok(Math.abs(a.high - b.high) < 0.5 && Math.abs(a.wide - b.wide) < 0.6 && Math.abs(a.low - b.low) < 0.9, JSON.stringify([stock, a, b]));
            if (!stock.shaded) {assert.ok(a.low < 0.9, `boughs start at ${a.low}`);}
        }
    }
    const { foot, top } = brokenShape({ kind: "spruce", young: true }, 1, 0.6);
    for (const { wood, face } of [foot, top]) {assert.ok([wood, face].every(({ attributes }) => attributes.position.array.every(Number.isFinite)));}
});
