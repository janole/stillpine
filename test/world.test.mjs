import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { physicsWalker } from "../src/character.ts";
import { stretchPoint } from "../src/dense-stretch.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { shoreRocks } from "../src/lakebed-placement.ts";
import { createWaterSampler } from "../src/water-sampler.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { trunkSolids } from "../src/forest-solids.ts";
import { createTerrain } from "../src/terrain.ts";
import { walkGround } from "../src/walk-ground.ts";
import { eyeHeight } from "../src/walker.ts";
import { buildTile, intervals, span, tileAt, tileHeight, treesNear, walkShade } from "../src/world-tile.ts";

const terrain = createTerrain(1, "shelf");
const load = (x, z) => buildTile(terrain, tileAt(terrain, x, z));

test("the bend connects to the long straight, both loops and their different surfaces", () =>
{
    assert.ok(walkGround(terrain).canStand(-2030, 2030));
    assert.ok(!walkGround(terrain).canStand(2049, 0));
    for (let z = 0; z <= 800; z += 1)
    {
        const sample = terrain.roadAt(0, z);
        assert.ok(sample.distance < 1e-9);
        assert.equal(sample.condition, "smooth");
        assert.ok(Math.abs(terrain.height(0, z) - terrain.height(0, z - 1)) < 0.25);
    }
    const straight = terrain.roadAt(0, 440);
    const rut = terrain.roadAt(830.82, 20);
    assert.ok(straight.halfWidth > rut.halfWidth);
    assert.equal(rut.condition, "rutted");
    assert.ok(rut.offset < -0.12);
    const wet = terrain.roadAt(300, 360);
    assert.equal(wet.condition, "wet");
    assert.ok(wet.damp > 0.6);
    const ripples = Array.from({ length: 10 }, (_, i) => terrain.roadAt(-810, 12 + i * 0.25));
    assert.ok(ripples.every(r => r.condition === "washboard"));
    assert.ok(Math.max(...ripples.map(r => r.offset)) - Math.min(...ripples.map(r => r.offset)) > 0.08);
    for (const [x, z] of [[40, -800], [-810, 360], [830, -420], [360, 120], [0, 68], [-420, -300]])
    {
        assert.ok(terrain.roadAt(x, z).edge < -1);
    }
});

test("the wet link wades across the southern shelf and the test sites stay open", () =>
{
    for (const seed of [1, 2, 99])
    {
        const world = createTerrain(seed, "shelf");
        const { x, z } = world.home;
        const ford = z + 47.25;
        for (const rock of shoreRocks(world, createWaterSampler(world)))
        {
            assert.ok(world.roadAt(rock.x, rock.z).edge > rock.radius);
        }
        assert.ok(Math.abs(world.home.level - world.height(x, ford) - 0.3) < 1e-6);
        for (let i = -22; i <= 22; i++)
        {
            assert.equal(world.roadAt(x + i, ford).condition, "wet");
            assert.ok(world.home.level - world.height(x + i, ford) <= 0.301);
        }
        assert.ok(world.height(x - 22, ford) > world.home.level);
        assert.ok(world.height(x + 22, ford) > world.home.level);
        assert.ok(world.bog(295, 350) > 0.95);
        assert.ok(world.height(-420, -88) - world.height(-420, -128) > 21);
    }
    for (const [x, z] of [[-420, -108], [560, -420]])
    {
        const cut = load(x, z);
        assert.equal(cut.trees.length, 0);
        assert.ok(cut.roots.length > 1000);
    }
});

test("tiles regenerate in any order and share every edge sample with their neighbours and the walk", () =>
{
    const first = load(0, 130);
    const next = load(0, 130 + span);
    const again = load(0, 130);
    assert.deepEqual(first.grid, again.grid);
    assert.deepEqual(first.trees, again.trees);
    assert.deepEqual(first.roots, again.roots);
    assert.ok(first.trees.length > 5);
    for (const tree of first.trees)
    {
        assert.ok(terrain.roadAt(tree.x, tree.z).edge > 0);
    }
    const { positions } = groundGrid(terrain);
    const border = new Map();
    for (let i = 0; i < positions.length; i += 3)
    {
        if (positions[i + 2] === 130) {border.set(positions[i], Math.fround(positions[i + 1]));}
    }
    for (let i = 0; i <= intervals; i++)
    {
        const x = first.tile.x + i / 2;
        assert.equal(tileHeight(first.tile, first.grid.positions, x, 130), border.get(x));
        const z = next.tile.z;
        assert.equal(tileHeight(first.tile, first.grid.positions, x, z), tileHeight(next.tile, next.grid.positions, x, z));
        assert.equal(next.grid.samples.heights[i], Math.fround(terrain.height(x, z)));
        // Moisture and shade.
        const row = intervals * (intervals + 1);
        assert.deepEqual(first.grid.damp.slice(2 * (row + i), 2 * (row + i) + 2), next.grid.damp.slice(2 * i, 2 * i + 2));
    }
});

test("the ground beside a road lined with spruces knows their shade", () =>
{
    const dense = createTerrain(1, "shelf", undefined, true);
    const { x, z } = stretchPoint(dense, 60, 8);
    const tile = tileAt(dense, x, z);
    const spruces = treesNear(dense, tile).filter(({ kind }) => kind === "spruce");
    assert.ok(spruces.length > 5);
    const { damp } = buildTile(dense, tile).grid;
    for (let k = 0; k < damp.length / 2; k++)
    {
        const [at, down] = [tile.x + k % (intervals + 1) / 2, tile.z + Math.floor(k / (intervals + 1)) / 2];
        const nearest = Math.min(...spruces.map(tree => Math.hypot(tree.x - at, tree.z - down) - 1.3 * tree.radius));
        if (nearest < 1.2) {assert.equal(damp[2 * k + 1], 1);}
        if (nearest > 3.6) {assert.equal(damp[2 * k + 1], 0);}
    }
    // Without the spruces there is none, on the walk as on the tiles.
    assert.ok(load(0, 130).grid.damp.every((value, k) => k % 2 === 0 || value === 0));
    assert.equal(walkShade(terrain)(0, 0), 0);
});

test("Jolt crosses the resident edge and a second seam, then releases the streamed bodies", async () =>
{
    const physics = createForestPhysics(await initJolt(), terrain, []);
    const system = physics.world.GetPhysicsSystem();
    const before = system.GetNumBodies();
    const releases = [load(0, 130), load(0, 164)].map(({ tile, grid, trees }) =>
        physics.addTile(grid.samples, trunkSolids(trees, (x, z) => tileHeight(tile, grid.positions, x, z))));
    // Each tile brings its ground, its solid trunks and its young ones.
    assert.equal(system.GetNumBodies(), before + 6);
    const walker = physicsWalker(physics, walkGround(terrain), { x: 0, z: 127, yaw: Math.PI, pitch: 0 }, { momentum: false, bob: 0, ease: false });
    for (let i = 0; i < 1800; i++)
    {
        walker.move({ yaw: 0, pitch: 0 }, { forward: 1, strafe: 0, run: false, turn: 0 }, 1 / 60);
        const [x, y, z] = walker.eye();
        assert.ok(Math.abs(terrain.height(x, z) + eyeHeight - y) < 0.07, 'lost contact at ' + z);
    }
    assert.ok(walker.pose().z > 168);
    walker.dispose();
    for (const release of releases) {release();}
    assert.equal(system.GetNumBodies(), before);
    physics.dispose();
});
