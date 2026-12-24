import assert from "node:assert/strict";
import { test } from "node:test";

import { footprintsNear } from "../src/footprints.ts";
import { furtherLakes, lowGround, mistLevel, radiusAlong } from "../src/lakes.ts";
import { surveyWorld } from "../src/map-survey.ts";
import { createTerrain } from "../src/terrain.ts";
import { lakeOpenings } from "../src/tree-placement.ts";
import { createWaterSampler } from "../src/water-sampler.ts";
import { buildTile, tileAt, treesAround } from "../src/world-tile.ts";

// Six lakes from 25 to 150 m in radius around the one at the walk, placed as in the world but without its openings and dressing.

const further = [
    { name: "opening", x: -455, z: 478, radius: 60, seed: 901 },
    { name: "forest", x: 135, z: -1330, radius: 95, seed: 902 },
    { name: "pond", x: -1105, z: -1395, radius: 25, seed: 903 },
    { name: "reeds", x: -1390, z: 420, radius: 72, seed: 904, level: -3 },
    {
        name: "islands", x: 1425, z: 120, radius: 150, seed: 905,
        islands: [{ x: 1345, z: 95, radius: 17 }, { x: 1440, z: 215, radius: 10 }, { x: 1500, z: 60, radius: 13 }],
    },
    { name: "bog", x: 985, z: 1300, radius: 25, seed: 906, bed: "001" },
];
const near = (a, b, tolerance, label) => assert.ok(Math.abs(a - b) <= tolerance, `${label}: ${a} is not ${b}`);
const plain = createTerrain(1, "shelf", []);
const terrain = createTerrain(1, "shelf", further);
const named = name => terrain.lakes.find(lake => lake.name === name);
const bearings = Array.from({ length: 72 }, (_, i) => [Math.cos(i * Math.PI / 36), Math.sin(i * Math.PI / 36)]);

test("the world has seven lakes and the list keeps the one at the walk first", () =>
{
    assert.deepEqual(createTerrain(1, "shelf").lakes.map(({ name }) => name), ["Hopealampi", "Kuikkajärvi", "Siikajärvi", "Kaakkurilampi", "Haukijärvi", "Suurselkä", "Mustalampi"]);
    assert.deepEqual(plain.lakes.map(({ name }) => name), ["Hopealampi"]);
    assert.equal(plain.lakes[0], plain.home);
    assert.equal(terrain.lakes[0], terrain.home);
    assert.equal(terrain.lakes.length, 7);
    for (const lake of terrain.lakes) {assert.equal(terrain.lakeAt(lake.x, lake.z), lake);}
});

test("every lake holds water at its own level, inside its own bank", () =>
{
    for (const seed of [1, 7])
    {
        const { lakes, height, shore } = createTerrain(seed, "shelf", further);
        assert.equal(new Set(lakes.map(({ level }) => level)).size, lakes.length);
        for (const lake of lakes.slice(1))
        {
            assert.ok(height(lake.x, lake.z) < lake.level - 1, `${lake.name} is dry`);
            for (const [dx, dz] of bearings)
            {
                const radius = radiusAlong(lake.bank, dx, dz);
                near(radius, lake.radius, 14, "wander of the bank");
                const at = d => [lake.x + dx * (radius + d), lake.z + dz * (radius + d)];
                near(shore(...at(0)), 0, 1e-9, "waterline");
                near(height(...at(0)), lake.level, 1e-6, "height at the waterline");
                assert.ok(height(...at(-1)) < lake.level && height(...at(1)) > lake.level);
            }
        }
    }
    assert.equal(named("reeds").level, -3);
    // The older ramp stops at 3 m where the shelf goes on down.
    assert.ok(named("bog").level - terrain.height(985, 1300) <= 3);
    assert.ok(named("pond").level - terrain.height(-1105, -1395) > 4);
});

test("islands rise from the water with a waterline and shallows of their own", () =>
{
    const lake = named("islands");
    assert.equal(lake.islands.length, 3);
    for (const island of lake.islands)
    {
        assert.ok(terrain.shore(island.x, island.z) > 5);
        const top = terrain.height(island.x, island.z) - lake.level;
        assert.ok(top > 0.8 && top < 5, `an island ${top} m high`);
        for (const [dx, dz] of bearings)
        {
            const radius = radiusAlong(island, dx, dz);
            const at = d => [island.x + dx * (radius + d), island.z + dz * (radius + d)];
            near(terrain.shore(...at(0)), 0, 1e-9, "island waterline");
            near(terrain.shore(...at(2)), -2, 1e-9, "distance off the island");
            assert.ok(terrain.height(...at(-0.5)) > lake.level && terrain.height(...at(0.5)) < lake.level);
        }
        // No spike or step in the middle, where every bearing meets.
        for (const [dx, dz] of bearings)
        {
            near(terrain.height(island.x + dx * 0.05, island.z + dz * 0.05), lake.level + top, 0.05, "island top");
        }
    }
    // Open water between the islands is as deep as elsewhere.
    assert.ok(lake.level - terrain.height(1425, 140) > 5);
});

test("land beside a new lake stays above it without cliffs and meets the old ground", () =>
{
    for (const lake of terrain.lakes.slice(1))
    {
        const reach = lake.radius + 90;
        for (let x = lake.x - reach; x <= lake.x + reach; x += 3)
        {
            for (let z = lake.z - reach; z <= lake.z + reach; z += 3)
            {
                const { shore, height } = terrain.surface(x, z);
                if (shore < 1) {continue;}
                if (shore > 60) {near(height, plain.height(x, z), 1e-9, `ground beyond ${lake.name}`);}
                // The water is drawn as a square 21 m beyond the nominal bank. Given levels are the author's.
                else if (lake.name !== "reeds" && Math.max(Math.abs(x - lake.x), Math.abs(z - lake.z)) < lake.radius + 21)
                {
                    assert.ok(height > lake.level, `${lake.name} spills at ${x}, ${z}`);
                }
                const slope = Math.hypot(terrain.height(x + 0.5, z) - height, terrain.height(x, z + 0.5) - height) * 2;
                // A road cut level into the slope steepens the bank beside it a little.
                assert.ok(slope < 1.1, `slope ${slope} beside ${lake.name}`);
            }
        }
    }
    for (const { name, path } of terrain.links)
    {
        for (const [x, z] of path)
        {
            assert.ok(terrain.lakeAt(x, z) === terrain.home || terrain.shore(x, z) > 5, `${name} runs into the water`);
        }
    }
});

test("far from every lake, and beside the present one, the list changes nothing", () =>
{
    for (const [x, z] of [[-600, -400], [560, -420], [800, 700], [-950, 950]])
    {
        assert.ok(terrain.shore(x, z) > 200);
        const [a, b] = [plain, terrain].map(world => world.surface(x, z));
        near(b.height, a.height, 1e-9, "height far away");
        assert.deepEqual(b.road, a.road);
    }
    const { x, z } = terrain.home;
    for (const [dx, dz] of bearings)
    {
        for (const d of [10, 45, 60, 150])
        {
            assert.deepEqual(terrain.surface(x + d * dx, z + d * dz), plain.surface(x + d * dx, z + d * dz));
        }
    }
    const tile = world => buildTile(world, tileAt(world, 560, -420));
    assert.deepEqual(tile(terrain).roots, tile(plain).roots);
});

test("the ground is seamless where the nearest lake changes", () =>
{
    for (const lake of terrain.lakes.slice(1))
    {
        const { home } = terrain;
        let last = lake;
        let changes = 0;
        for (let t = 0; t <= 1; t += 1e-4)
        {
            const at = [lake.x + (home.x - lake.x) * t, lake.z + (home.z - lake.z) * t];
            const now = terrain.lakeAt(...at);
            if (now !== last)
            {
                changes++;
                near(terrain.height(...at), plain.height(...at), 1e-9, "ground at the change");
            }
            last = now;
        }
        assert.ok(changes > 0 && last === home);
    }
    assert.throws(() => createTerrain(1, "shelf", [{ name: "crowded", x: 300, z: 0, radius: 40, seed: 1 }]), /too close/);
});

test("the mist lies on each lake and glides between their levels", () =>
{
    const { home, lakes } = terrain;
    for (const [x, z] of [[0, 0], [900, -900]]) {near(mistLevel(plain.lakes, x, z), home.level, 1e-9, "one lake");}
    for (const lake of lakes)
    {
        assert.equal(mistLevel(lakes, lake.x + lake.radius + 50, lake.z), lake.level);
        let last = lake.level;
        for (let t = 0; t <= 1; t += 1e-3)
        {
            const level = mistLevel(lakes, lake.x + (home.x - lake.x) * t, lake.z + (home.z - lake.z) * t);
            assert.ok(Math.abs(level - last) < 0.25, `the mist jumps by ${level - last} m`);
            last = level;
        }
        near(last, home.level, 1e-9, "arrived");
    }
    // A local lake keeps its mist to itself.
    const world = createTerrain(1, "shelf");
    const [, kuikkajarvi, ...local] = world.lakes;
    for (const lake of local)
    {
        const at = distance => [lake.x + lake.radius + distance, lake.z];
        assert.equal(mistLevel(world.lakes, ...at(50)), lake.level);
        const without = mistLevel([world.home, kuikkajarvi], ...at(310));
        assert.equal(mistLevel(world.lakes, ...at(310)), without);
        near(mistLevel(world.lakes, ...at(299)), without, 0.05, "end of its reach");
        const half = mistLevel(world.lakes, ...at(180));
        assert.ok(half > Math.min(lake.level, without) && half < Math.max(lake.level, without));
    }
});

test("a sampler reads the moving water of its lake and the still columns of the others", () =>
{
    const water = createWaterSampler(terrain);
    assert.equal(water.lake, terrain.home);
    const lake = named("islands");
    const { wet, meanLevel, depth } = water.sample(1425, 140);
    assert.ok(wet && depth > 5);
    assert.equal(meanLevel, lake.level);
    assert.equal(water.surface(1425, 140, 0).height, lake.level);
    assert.equal(water.sample(1345, 95).wet, false);
    const other = createWaterSampler(terrain, undefined, lake);
    assert.equal(other.meanLevel, lake.level);
    // An island interrupts the open run of the wind towards +x.
    assert.ok(other.fetch(1320, 95, 0) > 30 && other.fetch(1375, 95, 0) < 25);
});

test("the maps outline every lake and island", () =>
{
    const { lakes } = surveyWorld(terrain, 16);
    assert.deepEqual(lakes.map(({ shore, deep }) => [shore.length, deep.length]), [[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [4, 4], [1, 1]]);
    for (const { shore, deep } of lakes)
    {
        for (const ring of shore)
        {
            for (let i = 0; i < ring.length; i += 2) {near(terrain.shore(ring[i], ring[i + 1]), 0, 1e-3, "map waterline");}
        }
        for (const ring of deep)
        {
            for (let i = 0; i < ring.length; i += 2) {assert.ok(terrain.shore(ring[i], ring[i + 1]) < -1);}
        }
    }
});

test("Kuikkajärvi opens straight ahead at the foot of the hill road", () =>
{
    const [spec] = furtherLakes;
    for (const seed of [1, 7, 42])
    {
        const world = createTerrain(seed, "shelf");
        const [, lake] = world.lakes;
        const unopened = createTerrain(seed, "shelf", [{ ...spec, openings: [] }]);
        const before = treesAround(unopened, unopened.lakes[1], 60);
        const trees = treesAround(world, lake, 60);
        assert.ok(trees.length < before.length && trees.length > before.length * 0.8, `${before.length - trees.length} of ${before.length} trees cleared`);
        // The rest of the stand keeps its places.
        const places = new Set(before.map(({ x, z }) => `${x},${z}`));
        assert.ok(trees.every(({ x, z }) => places.has(`${x},${z}`)));
        // From a driver's eye at the junction no trunk and no rise hides the middle of the lake.
        const eye = { x: -459, z: 352 };
        const from = world.height(eye.x, eye.z) + 1.4;
        for (let t = 0.02; t < 1; t += 0.01)
        {
            const x = eye.x + (lake.x - eye.x) * t;
            const z = eye.z + (lake.z - eye.z) * t;
            assert.ok(world.height(x, z) < from + (lake.level - from) * t, `seed ${seed}: the ground hides the lake at ${z}`);
            assert.ok(trees.every(tree => Math.hypot(tree.x - x, tree.z - z) > 1), `seed ${seed}: a tree at ${z}`);
        }
        // The marsh road hardly sinks towards the lake, and the far bank knows nothing of the opening.
        const without = createTerrain(seed, "shelf", []);
        for (let x = -560; x <= -360; x += 5)
        {
            near(world.height(x, 360), without.height(x, 360), 0.35, "marsh road");
            assert.equal(world.height(x, 545), unopened.height(x, 545));
        }
    }
});

test("an opening fades out beside its corridor and ends in the water", () =>
{
    const world = createTerrain(1, "shelf");
    const [home, lake, siikajarvi] = world.lakes;
    assert.equal(lowGround(home, home.x, home.z + 50), 0);
    assert.equal(lowGround(lake, -458, 400), 15);
    assert.equal(lowGround(lake, -400, 400), 0);
    assert.equal(lowGround(lake, lake.x, lake.z + 70), 0);
    assert.equal(lowGround(siikajarvi, 0, -1303), 25);
    assert.equal(lakeOpenings(world).length, furtherLakes.flatMap(({ openings = [] }) => openings).length);
    assert.equal(lakeOpenings(plain).length, 0);
});

test("roads beside the lakes stay dry and gentle, whatever the seed", () =>
{
    for (const seed of [1, 7, 42])
    {
        const world = createTerrain(seed, "shelf");
        const seen = new Set();
        for (const { name, path } of world.links)
        {
            const ground = [];
            for (let i = 1; i < path.length; i++)
            {
                const [[ax, az], [bx, bz]] = [path[i - 1], path[i]];
                const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
                for (let s = 0; s < steps; s++) {ground.push([ax + (bx - ax) * s / steps, az + (bz - az) * s / steps]);}
            }
            for (let i = 3; i < ground.length; i++)
            {
                const [x, z] = ground[i];
                const lake = world.lakeAt(x, z);
                if (lake === world.home || world.shore(x, z) > lake.basin) {continue;}
                seen.add(lake.name);
                const height = world.height(x, z);
                assert.ok(height > lake.level + 0.3, `seed ${seed}: ${name} is wet at ${x}, ${z}`);
                const [px, pz] = ground[i - 3];
                const grade = (height - world.height(px, pz)) / Math.hypot(x - px, z - pz);
                assert.ok(Math.abs(grade) < 0.16, `seed ${seed}: ${name} climbs ${grade} at ${x}, ${z}`);
            }
        }
        assert.equal(seen.size, 6, "every new lake has a road beside it");
        for (const lake of world.lakes.slice(1))
        {
            const reach = lake.radius + 75;
            for (let x = lake.x - reach; x <= lake.x + reach; x += 5)
            {
                for (let z = lake.z - reach; z <= lake.z + reach; z += 5)
                {
                    if (world.shore(x, z) < 1) {continue;}
                    const height = world.height(x, z);
                    const slope = Math.hypot(world.height(x + 0.5, z) - height, world.height(x, z + 0.5) - height) * 2;
                    assert.ok(slope < 1.1, `seed ${seed}: slope ${slope} beside ${lake.name} at ${x}, ${z}`);
                }
            }
        }
    }
});

test("every opening shows water from the road, past the trees", () =>
{
    for (const seed of [1, 7, 42])
    {
        const world = createTerrain(seed, "shelf");
        for (const lake of world.lakes.slice(1))
        {
            const trees = lake.openings.length ? treesAround(world, lake, 60) : [];
            for (const { x, z } of lake.openings)
            {
                const from = world.height(x, z) + 1.4;
                const length = Math.hypot(lake.x - x, lake.z - z);
                const [dx, dz] = [(lake.x - x) / length, (lake.z - z) / length];
                // The first water that nothing hides, out to where the haze takes it.
                let steepest = -Infinity;
                let seen = Infinity;
                let ashore = true;
                for (let d = 4; d < 170 && seen === Infinity; d++)
                {
                    const at = [x + dx * d, z + dz * d];
                    // Past the bank, an island may bring its own trees.
                    ashore &&= world.shore(...at) > 0;
                    assert.ok(!ashore || trees.every(tree => Math.hypot(tree.x - at[0], tree.z - at[1]) > 1), `seed ${seed}: a tree before ${lake.name}`);
                    if (world.shore(...at) < 0 && (lake.level - from) / d >= steepest) {seen = d;}
                    steepest = Math.max(steepest, (world.height(...at) - from) / d);
                }
                assert.ok(seen < 130, `seed ${seed}: ${lake.name} is hidden from ${x}, ${z}`);
            }
        }
    }
});

test("Suurselkä's islands stand near the road and keep their trees", () =>
{
    const world = createTerrain(1, "shelf");
    const lake = world.lakes.find(({ name }) => name === "Suurselkä");
    const { path } = world.links.find(({ name }) => name === "Selkätie");
    assert.equal(lake.islands.length, 3);
    for (const island of lake.islands)
    {
        assert.ok(Math.min(...path.map(([x, z]) => Math.hypot(x - island.x, z - island.z))) < 125);
        const trees = treesAround(world, island, 20).filter(tree => island.distance(tree.x, tree.z) < 0);
        assert.ok(trees.length, `no trees at ${island.x}, ${island.z}`);
    }
});

test("plants ask only the stones that may touch them", () =>
{
    const stones = Array.from({ length: 300 }, (_, i) => ({ x: Math.sin(i * 12.9) * 20, z: Math.cos(i * 78.2) * 20, radius: 0.1 + i % 30 / 10 }));
    const nearby = footprintsNear(stones);
    for (let i = 0; i < 500; i++)
    {
        const [x, z] = [Math.sin(i * 3.7) * 22, Math.cos(i * 5.3) * 22];
        const touching = stones.filter(stone => Math.hypot(stone.x - x, stone.z - z) < stone.radius + 0.2);
        const found = nearby(x, z);
        assert.ok(touching.every(stone => found.includes(stone)));
        assert.ok(found.length < stones.length / 2);
    }
});
