import assert from "node:assert/strict";
import { test } from "node:test";

import { placeBeaches, sandOf } from "../src/beaches.ts";
import { createLakeBuilder } from "../src/lake-data.ts";
import { placePlants } from "../src/plant-placement.ts";
import { readWater } from "../src/water.ts";
import { createWorld } from "../src/world.ts";
import { buildTile, tileAt, treesAround } from "../src/world-tile.ts";

const describe = (seed, shores = true) => createWorld({ name: "forest", seed, bed: "shelf", dense: false, shores });
const counts = { Hopealampi: 1, Kuikkajärvi: 1, Siikajärvi: 2, Suurselkä: 1, Kaakkurilampi: 0, Haukijärvi: 0, Mustalampi: 0 };

test("each clear lake has its beaches on flat, open ground, and the peaty ones none", () =>
{
    for (const seed of [1, 2, 7])
    {
        const terrain = describe(seed);
        for (const lake of terrain.lakes)
        {
            const beaches = placeBeaches(terrain, lake);
            assert.equal(beaches.length, counts[lake.name], lake.name);
            assert.deepEqual(placeBeaches(terrain, lake), beaches);
            const trees = beaches.length ? treesAround(terrain, lake, 24) : [];
            for (const beach of beaches)
            {
                const { x, z, bearing, length, reach } = beach;
                const inland = d => [x + d * Math.cos(bearing), z + d * Math.sin(bearing)];
                assert.ok(length >= 10 && length <= 25 && reach >= 3 && reach <= 5);
                assert.ok(Math.abs(terrain.shore(x, z)) < 0.01);
                assert.ok(terrain.height(...inland(4)) - lake.level < 1.2);
                assert.ok(terrain.roadAt(...inland(3)).edge > 5);
                assert.ok(trees.filter(tree => sandOf(beach, tree.x, tree.z, terrain.shore(tree.x, tree.z)) > 0.5).length <= 2);
                // Ashore, and on into the shallows.
                for (const d of [-3, 0, 1.5]) {assert.ok(terrain.sand(...inland(d), terrain.shore(...inland(d))) > 0.8, String(d));}
                for (const d of [-11, 9]) {assert.equal(terrain.sand(...inland(d), terrain.shore(...inland(d))), 0);}
            }
        }
    }
});

test("reeds, water plants and forest plants keep off the sand, and nothing else moves", () =>
{
    const [terrain, before] = [describe(1), describe(1, false)];
    const lake = terrain.lakes.find(({ name }) => name === "Siikajärvi");
    const sand = (x, z) => terrain.sand(x, z, terrain.shore(x, z));
    const plan = { water: readWater(null), layers: ["ground", "lake", "lakebed", "reeds", "aquatic"] };
    const [dressed, plain] = [terrain, before].map(world => createLakeBuilder(world, plan).build(lake));
    const onSand = batches => batches.flatMap(({ matrices }) => Array.from({ length: matrices.length / 16 }, (_, i) => sand(matrices[16 * i + 12], matrices[16 * i + 14]))).filter(share => share > 0.5).length;
    assert.ok(onSand(plain.stands) > 0);
    assert.equal(onSand(dressed.stands) + onSand(dressed.reeds), 0);
    assert.deepEqual(dressed.rocks, plain.rocks);
    assert.deepEqual(dressed.stones, plain.stones);

    const [{ x, z, bearing }] = placeBeaches(terrain, lake);
    const tile = tileAt(terrain, x + 3 * Math.cos(bearing), z + 3 * Math.sin(bearing));
    const plants = placePlants(terrain, tile);
    const old = placePlants(before, tile);
    assert.ok(old.some(plant => sand(plant.x, plant.z) > 0.5));
    assert.ok(plants.every(plant => sand(plant.x, plant.z) < 0.5));
    assert.deepEqual(plants.filter(plant => sand(plant.x, plant.z) === 0), old.filter(plant => sand(plant.x, plant.z) === 0));

    // The change log names the grass by its order, so what the sand covers only shrinks to nothing.
    const [now, then] = [buildTile(terrain, tile, true), buildTile(before, tile, true)];
    assert.deepEqual(now.trees, then.trees);
    assert.deepEqual(now.grid.positions, then.grid.positions);
    assert.equal(now.roots.length, then.roots.length);
    const scales = ({ roots }) => roots.filter((_, i) => i % 7 === 4);
    const covered = scales(now).filter(scale => scale === 0).length;
    assert.ok(covered > 0 && scales(then).every(scale => scale > 0));
});
