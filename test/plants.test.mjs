import assert from "node:assert/strict";
import { test } from "node:test";

import { deadwoodSolids, isDeadwood } from "../src/deadwood.ts";
import { createFlattening } from "../src/flattening.ts";
import { groundGrid } from "../src/ground-grid.ts";
import { farReach, habits, naturalPlanting, packPlants, placePlants, plantKinds, plantReach, plantVariants } from "../src/plant-placement.ts";
import { deadwoodShape, plantShape } from "../src/plant-shape.ts";
import { plantings, roadsidePlanting } from "../src/roadside-planting.ts";
import { namedViews } from "../src/route.ts";
import { createBoard, readFx } from "../src/fx.ts";
import { techniques } from "../src/techniques.ts";
import { createTerrain } from "../src/terrain.ts";
import { placeWalkTrees } from "../src/tree-placement.ts";
import { buildTile, drawnHeight, span, tileAt, tileHeight, treesNear, walkDeadwood } from "../src/world-tile.ts";

// The mixed plants follow the seed alone, agree at the tiles' seams, keep off the road, the water and
// the trunks, and sit on the drawn ground. The colliders of stumps and logs match what is drawn.

const terrain = createTerrain(1, "shelf");
const walk = groundGrid(terrain).meshHeight;
const near = tileAt(terrain, 0, -20);
const far = tileAt(terrain, 12, 150);
const place = (tile, rule) => placePlants(terrain, tile, rule, walk);
const both = [near, far].map(tile => ({ tile, plants: place(tile) }));

test("every place has the full planting unless a link asks for less", () =>
{
    const plants = techniques.find(({ name }) => name === "plants");
    assert.equal(plants.default, "mixed");
    assert.equal(plants.presets, undefined);
});

test("plants repeat for a seed and stand clear of road, water and trunks on the drawn ground", () =>
{
    assert.deepEqual(both[0].plants, place(near));
    const height = drawnHeight(terrain, walk);
    for (const { tile, plants } of both)
    {
        const trees = treesNear(terrain, tile);
        assert.ok(plants.length > 500, `only ${plants.length} plants`);
        for (const { x, y, z, limit, scale } of plants)
        {
            assert.ok(x >= tile.x && z >= tile.z && x < tile.x + span && z < tile.z + span);
            assert.ok(terrain.roadAt(x, z).edge > 0 && terrain.shore(x, z) > 0);
            assert.ok(trees.every(tree => Math.hypot(tree.x - x, tree.z - z) > tree.radius));
            assert.equal(y, height(x, z));
            assert.ok(limit <= plantReach && scale > 0.2 && scale < 2);
        }
    }
    assert.equal(far.core, false);
    assert.deepEqual(new Set(both.flatMap(({ plants }) => plants.map(({ kind }) => kind))), new Set(plantKinds.slice(0, 5)));
});

test("a rule sets density and size kind by kind and leaves the other kinds where they are", () =>
{
    const natural = naturalPlanting(terrain);
    const lush = both[1].plants;
    const ferns = place(far, (kind, site) => kind === "fern" ? { density: 1, size: 2 } : natural(kind, site));
    assert.deepEqual(ferns.filter(({ kind }) => kind !== "fern"), lush.filter(({ kind }) => kind !== "fern"));
    const open = Array.from({ length: 900 }, (_, i) => [far.x + (i % 30 + 0.5) * span / 30, far.z + (Math.floor(i / 30) + 0.5) * span / 30])
        .filter(([x, z]) => terrain.roadAt(x, z).edge > 0.1 && terrain.shore(x, z) > 0.8).length / 900;
    const density = ferns.filter(({ kind }) => kind === "fern").length / (span * span * open);
    assert.ok(density > 0.8 && density < 1.1, `asked for one fern per square metre, got ${density}`);
    assert.ok(ferns.every(({ kind, scale }) => kind !== "fern" || scale >= 1.4));
    const everywhere = place(far, kind => ({ density: kind === "moss" ? 99 : 0, size: 1 }));
    assert.ok(everywhere.every(({ kind }) => kind === "moss"));
    assert.ok(everywhere.length <= habits.moss.cells ** 2);
});

const banded = roadsidePlanting(terrain);

test("bands line the road and leave the forest behind them alone", () =>
{
    const verge = techniques.find(({ name }) => name === "verge");
    assert.equal(verge.default, "bands");
    assert.deepEqual(Object.keys(plantings), verge.options);
    assert.equal(plantings["001"], naturalPlanting);
    // The forest behind the verge keeps every plant.
    const deep = plants => plants.filter(({ x, z }) => terrain.roadAt(x, z).edge > 18);
    assert.deepEqual(deep(place(far, banded)), deep(both[1].plants));
    const board = createBoard(techniques, readFx(techniques, "?fx=plants:001"), "webgpu");
    assert.equal(board.state().techniques.verge.waitsFor, "Plants");
    board.set("plants", "mixed");
    assert.equal(board.state().techniques.verge.waitsFor, undefined);
});

test("the bend's verges are lush with ferns up to the gravel on both sides", () =>
{
    for (const side of [-1, 1])
    {
        const verge = [near, tileAt(terrain, 20, -20), tileAt(terrain, -20, -20), tileAt(terrain, 20, -50)].flatMap(tile => place(tile, banded)).filter(({ x, z }) =>
        {
            const road = terrain.roadAt(x, z);
            return road.link === "bend" && road.along > 0 && road.along < 40 && road.edge < 3 && road.side * side > 0;
        });
        const ferns = verge.filter(({ kind }) => kind === "fern");
        assert.ok(ferns.length > 120, `only ${ferns.length} ferns`);
        assert.ok(ferns.some(({ x, z }) => terrain.roadAt(x, z).edge < 0.3));
    }
});

test("stretches of road differ, and each kind has its place", () =>
{
    const kinds = [[0, 60], [0, 440], [0, 260], [300, 360], [60, -240], [48, -470]].map(([x, z]) =>
    {
        const counts = Object.fromEntries(plantKinds.map(kind => [kind, 0]));
        for (const plant of place(tileAt(terrain, x, z), banded)) {if (terrain.roadAt(plant.x, plant.z).edge < 5) {counts[plant.kind]++;}}
        return counts;
    });
    for (const kind of plantKinds)
    {
        const counts = kinds.map(count => count[kind]);
        assert.ok(Math.max(...counts) > 100, `${kind}: ${counts}`);
        assert.ok(Math.max(...counts) > 2 * Math.min(...counts), `${kind}: ${counts}`);
    }
});

test("ferns keep to the spruces, the shores and the ditches, and berries take the pine heath", () =>
{
    // Per square metre of the same place, with only its spruces and its shore changed.
    const rule = naturalPlanting(terrain);
    const mean = (kind, changes) =>
    {
        const sites = Array.from({ length: 400 }, (_, i) => ({ x: 7 * (i % 20), z: 7 * Math.floor(i / 20), road: { edge: 20 }, shore: 200, moisture: 0.75, light: 0.5, trunk: 2, spruce: 4, ...changes }));
        return sites.reduce((sum, site) => sum + rule(kind, site).density, 0) / sites.length;
    };
    const heath = mean("fern", {});
    for (const changes of [{ spruce: 1 }, { shore: 10 }, { road: { edge: 1.5 } }]) {assert.ok(mean("fern", changes) > 2 * heath, JSON.stringify(changes));}
    // The belt along the water is narrow, and the heath has single ferns and small groups with nothing between.
    assert.equal(mean("fern", { shore: 25 }), heath);
    assert.ok(heath > 0 && heath < 0.15 * mean("fern", { spruce: 1 }), `${heath} ferns per square metre`);
    const { density } = rule("fern", { x: 0, z: 0, road: { edge: 20 }, shore: 200, moisture: 0.2, light: 0.5, trunk: 2, spruce: 4 });
    assert.equal(density, 0);
    assert.ok(mean("lingonberry", { moisture: 0.5 }) > 5 * mean("fern", { moisture: 0.5 }));
    assert.ok(mean("bracken", {}) > 0);
});

test("past the ditch the roadside has far fewer ferns under pines than under spruces", () =>
{
    const ferns = spruce =>
    {
        let sum = 0;
        for (let i = 0; i < 900; i++) {sum += banded("fern", { x: 3 * (i % 30), z: 3 * Math.floor(i / 30), road: { edge: 4.5 }, shore: 200, moisture: 0.75, light: 0.5, trunk: 2, spruce }).density;}
        return sum;
    };
    assert.ok(ferns(4) > 0 && ferns(4) < 0.4 * ferns(1), `${ferns(4)} against ${ferns(1)}`);
});

test("verge plants are seen from farther off, within what the beds hold", () =>
{
    const limits = place(far, banded).map(({ limit }) => limit);
    assert.ok(Math.max(...limits) > plantReach + 10);
    assert.ok(Math.max(...limits) <= plantReach * farReach);
});

test("packed plants keep their roots and lie back with a slope", () =>
{
    const batches = packPlants(both[0].plants);
    assert.equal(batches.reduce((sum, { roots }) => sum + roots.length / 4, 0), both[0].plants.length);
    const [plant] = both[0].plants;
    const [dx, dz] = [0.3, -0.2];
    const [{ matrices }] = packPlants([{ ...plant, scale: 1, slope: [dx, dz] }]);
    const up = matrices.slice(4, 7);
    const normal = [-dx, 1, -dz].map(value => value / Math.hypot(dx, 1, dz));
    assert.ok(up.reduce((sum, value, i) => sum + value * normal[i], 0) > 0.995);
});

test("shapes are finite, rooted, light and lighter from afar in the same outline", () =>
{
    for (const kind of plantKinds)
    {
        for (let variant = 0; variant < plantVariants; variant++)
        {
            const [full, simple] = [true, false].map(detail => plantShape(kind, variant, 1, detail));
            for (const shape of [full, simple])
            {
                assert.ok(shape.getAttribute("position").array.every(Number.isFinite));
                assert.ok(shape.getAttribute("normal").array.every(Number.isFinite));
                shape.computeBoundingBox();
            }
            assert.ok(full.index.count / 3 < 1900, `${kind} has ${full.index.count / 3} triangles`);
            assert.ok(simple.index.count < full.index.count / 2);
            assert.ok(full.boundingBox.min.y < 0.02);
            assert.ok(Math.abs(full.boundingBox.max.y - simple.boundingBox.max.y) < 0.06, `${kind} ${variant}`);
        }
    }
});

test("stumps and logs lie clear and their colliders match the drawn shapes", () =>
{
    const trees = placeWalkTrees(terrain);
    const views = Object.values(namedViews(terrain));
    const wood = walkDeadwood(terrain, trees, walk, views);
    assert.deepEqual(wood, walkDeadwood(terrain, trees, walk, views));
    assert.equal(new Set(wood.map(({ id }) => id)).size, wood.length);
    const solids = deadwoodSolids(wood);
    assert.ok(solids.every(isDeadwood));
    for (const [i, { kind, variant, x, y, z, turn, pitch, scale }] of wood.entries())
    {
        assert.ok(terrain.roadAt(x, z).edge > 1 && views.every(view => Math.hypot(view.x - x, view.z - z) > 1.5));
        const solid = solids[i];
        if (kind === "stump")
        {
            assert.equal(y, walk(x, z));
            continue;
        }
        const shape = deadwoodShape(kind, variant, 1);
        shape.computeBoundingBox();
        const half = shape.boundingBox.max.x * scale;
        const tip = [x + Math.cos(turn) * Math.cos(pitch) * half, y + Math.sin(pitch) * half, z - Math.sin(turn) * Math.cos(pitch) * half];
        assert.ok(Math.abs(Math.hypot(...tip.map((value, k) => value - solid.to[k])) - solid.radii[1]) < 0.08);
        for (const end of [solid.from, solid.to]) {assert.ok(Math.abs(end[1] - walk(end[0], end[2])) < 0.25);}
    }
    const data = buildTile(terrain, far);
    for (const { kind, x, y, z } of data.deadwood) {assert.ok(kind === "log" || y === tileHeight(far, data.grid.positions, x, z));}
});

test("the 4x4 flattens ferns but no stone", () =>
{
    const flattening = createFlattening();
    const spots = ["fern", "moss", "stone"].map((kind, i) => ({ id: kind, x: 0, z: 1 + i / 10, kind }));
    const vehicle = z => ({ x: 0, z, yaw: 0, dimensions: { width: 1.8, length: 4.6 }, wheels: [] });
    const batches = [{ mesh: { boundingSphere: null }, spots }];
    flattening.drive(vehicle(0), batches);
    flattening.drive(vehicle(0.5), batches);
    assert.deepEqual([...flattening.pressed.keys()], ["fern", "moss"]);
});
