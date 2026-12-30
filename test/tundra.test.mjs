import assert from "node:assert/strict";
import { test } from "node:test";

import { boulderSolids } from "../src/boulder-shape.ts";
import { boulderCircles, boulderSizes } from "../src/dense-stretch.ts";
import { grassShare, moistureField } from "../src/floor-placement.ts";
import { fxSearch, readFx } from "../src/fx.ts";
import { highlandPlaces } from "../src/highland-road.ts";
import { placePlants } from "../src/plant-placement.ts";
import { plantingOf } from "../src/roadside-planting.ts";
import { techniques, worldTechniques } from "../src/techniques.ts";
import { prominence } from "../src/tundra.ts";
import { placeGranite } from "../src/tundra-rocks.ts";
import { createWorld } from "../src/world.ts";
import { buildTile, rocksNear, span, tileAt, walkRocks } from "../src/world-tile.ts";

// The cover of the highlands: amber grass in the hollows, granite on the ridges, a clear road between.

const highland = seed => createWorld({ name: "highland", seed, bed: "shelf", dense: false });
const terrain = highland(1);
const plantsIn = (world, x, z) => placePlants(world, tileAt(world, x, z), plantingOf(world, "001"));
const byPlace = (a, b) => a.x - b.x || a.z - b.z;

test("grass gathers in the hollows and granite lies bare on the ridges", () =>
{
    const relief = prominence(terrain);
    const cover = moistureField(terrain);
    const found = { hollow: { grass: 0, rocks: 0, tiles: 0 }, ridge: { grass: 0, rocks: 0, tiles: 0 } };
    // A fixed lattice over open ground, sorted by how each tile lies in its surroundings.
    for (let x = -1700; x <= 1700; x += 238)
    {
        for (let z = -1700; z <= 1700; z += 238)
        {
            const tile = tileAt(terrain, x, z);
            const [atX, atZ] = [tile.x + span / 2, tile.z + span / 2];
            if (tile.core || terrain.shore(atX, atZ) < 80 || terrain.roadAt(atX, atZ).edge < 40) {continue;}
            const stands = relief(atX, atZ);
            const patch = stands < -1.2 ? found.hollow : stands > 1.2 ? found.ridge : undefined;
            if (!patch) {continue;}
            patch.tiles++;
            patch.grass += plantsIn(terrain, atX, atZ).filter(({ kind }) => kind === "sedge").length;
            patch.rocks += placeGranite(terrain, tile, span).length;
        }
    }
    const { hollow, ridge } = found;
    assert.ok(hollow.tiles >= 5 && ridge.tiles >= 5, `${hollow.tiles} hollows, ${ridge.tiles} ridges`);
    assert.ok(hollow.grass / hollow.tiles > 3 * ridge.grass / ridge.tiles, JSON.stringify(found));
    assert.ok(ridge.rocks / ridge.tiles > 3 * hollow.rocks / hollow.tiles, JSON.stringify(found));
    for (const [x, z] of [[-1000, -764], [1603, -1289], [-300, 1448]])
    {
        const value = cover(x, z, terrain.shore(x, z));
        assert.ok(value >= 0 && value <= 1);
    }
    assert.ok(grassShare(1) > 0.95 && grassShare(0) < 0.1);
});

test("a rock belongs to one tile, whatever is asked first, and its neighbours keep clear of it", () =>
{
    for (const [x, z] of [[1550, -1300], [-1170, -1190]])
    {
        const corner = tileAt(terrain, x, z);
        const size = 4 * span;
        const tiles = Array.from({ length: 16 }, (_, i) => tileAt(terrain, corner.x + (i % 4 + 0.5) * span, corner.z + (Math.floor(i / 4) + 0.5) * span));
        const together = placeGranite(highland(1), corner, size).sort(byPlace);
        const apart = tiles.toReversed().flatMap(tile => buildTile(highland(1), tile).rocks).sort(byPlace);
        assert.ok(together.length > 20);
        assert.deepEqual(apart, together);
        let shared = 0;
        for (const tile of tiles)
        {
            const near = rocksNear(terrain, tile);
            const beyond = together.flatMap(boulderCircles).filter(({ x: atX, z: atZ, radius }) =>
                (atX < tile.x || atZ < tile.z || atX >= tile.x + span || atZ >= tile.z + span) &&
                Math.hypot(Math.max(tile.x - atX, 0, atX - tile.x - span), Math.max(tile.z - atZ, 0, atZ - tile.z - span)) < radius);
            for (const rock of beyond)
            {
                shared++;
                assert.ok(near.some(other => other.x === rock.x && other.z === rock.z));
            }
            for (const plant of placePlants(terrain, tile, plantingOf(terrain, "001")))
            {
                assert.ok(plant.x >= tile.x && plant.z >= tile.z && plant.x < tile.x + span && plant.z < tile.z + span);
                assert.ok(near.every(rock => Math.hypot(rock.x - plant.x, rock.z - plant.z) > rock.radius));
            }
        }
        assert.ok(shared > 0);
    }
});

test("the whole road stays clear, with room at every start and on the places kept for later", () =>
{
    for (const seed of [1, 2, 17])
    {
        const world = highland(seed);
        const tiles = new Map();
        for (let along = 0; along <= world.road.end; along += 17)
        {
            const { x, z } = world.roadPoint(along);
            for (const [i, j] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]])
            {
                const tile = tileAt(world, x + i * span, z + j * span);
                tiles.set(`${tile.x},${tile.z}`, tile);
            }
        }
        const rocks = [...walkRocks(world), ...[...tiles.values()].filter(({ core }) => !core).flatMap(tile => placeGranite(world, tile, span))];
        assert.ok(rocks.length > 300);
        for (const { x, z, radius } of rocks.flatMap(boulderCircles))
        {
            const road = world.roadAt(x, z);
            assert.ok(road.distance - road.halfWidth > radius + 1, `rock on the road at ${x}, ${z}`);
            assert.ok(world.shore(x, z) > radius);
            for (const { key, pullOff, ...spot } of world.stations)
            {
                // An open door reaches 2 m from the middle of the 4×4, and its nose 2.5 m.
                for (const place of [spot, pullOff]) {assert.ok(Math.hypot(place.x - x, place.z - z) > radius + 6, key);}
            }
            for (const name of ["ford", "basin", "camp"])
            {
                const place = highlandPlaces[name];
                assert.ok(Math.hypot(place.x - x, place.z - z) > place.radius + radius, name);
            }
        }
        for (const { x, z } of world.stations)
        {
            for (const plant of plantsIn(world, x, z))
            {
                const { edge, track } = world.roadAt(plant.x, plant.z);
                assert.ok(edge >= 0.1 && track === 0);
            }
        }
    }
});

test("rocks sit in the ground and are as solid as they look", () =>
{
    const rocks = [...walkRocks(terrain), ...placeGranite(terrain, tileAt(terrain, 1603, -1289), 5 * span)];
    assert.ok(walkRocks(terrain).length > 5);
    const solids = boulderSolids(rocks, terrain.seed, terrain.height);
    assert.equal(solids.length, rocks.length);
    for (const [i, { x, z, shape, scale, turn }] of rocks.entries())
    {
        const { hull, rotation, scale: sized } = solids[i];
        assert.deepEqual([solids[i].x, solids[i].z, rotation[1], sized[0]], [x, z, turn, scale]);
        assert.ok(hull.length > 8);
        const [long, tall] = boulderSizes[shape];
        for (const end of [-1, 1])
        {
            const drop = terrain.height(x, z) - terrain.height(x + Math.cos(turn) * end * scale * long, z - Math.sin(turn) * end * scale * long);
            assert.ok(Math.abs(drop) < tall * scale);
        }
    }
    assert.deepEqual(walkRocks(createWorld({ name: "forest", seed: 1, bed: "shelf", dense: false })), []);
});

test("nothing of the forest grows in the open, and the gravel's edge wanders", () =>
{
    const kinds = new Set([[-1000, -764], [1603, -1289], [-1155, -1168], [-550, 1700]].flatMap(([x, z]) => plantsIn(terrain, x, z).map(({ kind }) => kind)));
    assert.deepEqual([...kinds].sort(), ["heather", "lingonberry", "moss", "sedge", "shrub"]);
    const spills = [];
    for (let along = 100; along < 900; along += 3)
    {
        const { x, z, yaw } = terrain.roadPoint(along);
        for (const side of [-1, 1])
        {
            const road = terrain.roadAt(x + side * Math.cos(yaw) * 3.2, z - side * Math.sin(yaw) * 3.2);
            spills.push(road.distance - road.halfWidth - road.edge);
        }
    }
    assert.ok(Math.min(...spills) >= 0 && Math.max(...spills) <= 1.5);
    assert.ok(spills.filter(spill => spill < 0.2).length > spills.length / 10);
    assert.ok(spills.filter(spill => spill > 1).length > spills.length / 10);
});

test("the highlands are planted without being asked, and the address says when they are not", () =>
{
    const open = worldTechniques("highland");
    assert.equal(worldTechniques("forest"), techniques);
    assert.equal(open.find(({ name }) => name === "plants").default, "mixed");
    const bare = readFx(open, "?world=highland&fx=plants:001");
    assert.equal(bare.options.plants, "001");
    assert.equal(fxSearch(open, "?world=highland", bare), "?world=highland&fx=plants:001");
    assert.equal(fxSearch(open, "?world=highland", readFx(open, "?world=highland")), "?world=highland");
});
