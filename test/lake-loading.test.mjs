import assert from "node:assert/strict";
import { test } from "node:test";
import { BoxGeometry, Mesh, MeshBasicMaterial, Scene } from "three/webgpu";

import { buffersOf, createLakeBuilder } from "../src/lake-data.ts";
import { lakeReach, sight, streamLakes, wantedLake } from "../src/lake-stream.ts";
import { shoreRocks } from "../src/lakebed-placement.ts";
import { lakeApproach } from "../src/route.ts";
import { createTerrain } from "../src/terrain.ts";
import { readWater } from "../src/water.ts";
import { createWaterSampler } from "../src/water-sampler.ts";
import { createWorld } from "../src/world.ts";
import { buildTile, drawnHeight, tileAt, tileHeight } from "../src/world-tile.ts";

// Two lakes that don't ship: a small one, and a large one with an island.
const further = [
    { name: "small", x: -455, z: 478, radius: 60, seed: 901 },
    { name: "large", x: 560, z: 620, radius: 150, seed: 905, islands: [{ x: 480, z: 600, radius: 17 }] },
];
const terrain = createTerrain(1, "shelf", further);
const [home, small, large] = terrain.lakes;
const layers = ["ground", "lake", "lakebed", "reeds", "aquatic"];

test("ground heights far from the walk are those of the drawn tiles", () =>
{
    const drawn = drawnHeight(terrain);
    const tile = tileAt(terrain, small.x + small.radius, small.z);
    const { positions } = buildTile(terrain, tile).grid;
    for (let i = 0; i < 200; i++)
    {
        const x = tile.x + (i * 0.618 % 1) * 33.9;
        const z = tile.z + (i * 0.755 % 1) * 33.9;
        assert.ok(Math.abs(drawn(x, z) - tileHeight(tile, positions, x, z)) < 1e-5);
    }
});

test("only ground near a lake shows its sediment", () =>
{
    const exposed = (x, z) => Math.max(...buildTile(terrain, tileAt(terrain, x, z), true).grid.exposure);
    assert.ok(exposed(small.x + small.radius, small.z) > 0);
    assert.equal(exposed(-600, -400), 0);
});

test("a further lake is dressed on its own banks, its island's included", () =>
{
    const builder = createLakeBuilder(terrain, { water: readWater(null), layers });
    const data = builder.build(large);
    assert.equal(data.name, "large");
    assert.deepEqual(data.approach, lakeApproach(terrain, large));
    assert.ok(Math.abs(large.shore(data.approach.x, data.approach.z)) < 10);
    const [island] = large.islands;
    let ashore = 0;
    for (const { matrices } of data.reeds)
    {
        for (let i = 0; i < matrices.length; i += 16)
        {
            const [x, y, z] = matrices.slice(i + 12, i + 15);
            assert.ok(Math.abs(large.shore(x, z)) < 11 && Math.abs(y - large.level) < 2);
            if (Math.abs(island.distance(x, z)) < 8) {ashore++;}
        }
    }
    assert.ok(ashore > 0, "no reeds on the island");
    assert.ok(data.stones.length && data.stands.length);
    // Handing the lake to the page must not need a copy.
    const buffers = [...buffersOf(data)];
    assert.ok(buffers.length > 10);
    structuredClone(data, { transfer: buffers });
    assert.ok(buffers.every(buffer => buffer.byteLength === 0));
});

test("stones keep their places on the present lake and differ on the others", () =>
{
    const rocks = lake => shoreRocks(terrain, createWaterSampler(terrain, undefined, lake)).map(({ x, z }) => [x - lake.x, z - lake.z]);
    assert.deepEqual(rocks(home), shoreRocks(createTerrain(1, "shelf"), createWaterSampler(createTerrain(1, "shelf"))).map(({ x, z }) => [x - home.x, z - home.z]));
    assert.notDeepEqual(rocks(small).slice(0, 5), rocks(home).slice(0, 5));
    assert.ok(rocks(large).length > rocks(small).length);
});

test("a lake is wanted near its bank, and a loaded one a little longer", () =>
{
    const off = d => ({ x: small.x - small.radius - d, z: small.z });
    assert.equal(wantedLake(terrain, off(300)), small);
    assert.equal(wantedLake(terrain, off(350)), undefined);
    assert.equal(wantedLake(terrain, off(350), small), small);
    assert.equal(wantedLake(terrain, off(400), small), undefined);
});

// Each lake is five meshes, one a frame.
function stream()
{
    const scene = new Scene();
    const material = new MeshBasicMaterial();
    const log = [];
    const level = { value: 0 };
    function* layer({ lake })
    {
        log.push("+" + lake.name);
        for (let i = 0; i < 5; i++)
        {
            yield new Mesh(new BoxGeometry(), material);
            yield undefined;
        }
        return { release: () => log.push("-" + lake.name) };
    }
    const data = lake => ({ approach: { x: lake.x, z: lake.z, yaw: 0, pitch: 0 }, buildMs: 1 });
    const requests = [];
    const workshop = {
        now: data,
        build: lake => new Promise(resolve => { requests.push(() => { resolve(data(lake)); }); }),
        shape: () => new Promise(() => undefined),
        failed: () => false,
    };
    const lakes = streamLakes(terrain, workshop, { water: readWater(null), layers: [] }, [layer], scene, level);
    const at = d => ({ x: small.x - small.radius - d, z: small.z });
    const step = async d =>
    {
        const { x, z } = at(d);
        lakes.update({ time: 1, eye: [x, 0, z] }, 1 / 60);
        await Promise.resolve();
        await Promise.resolve();
        return lakes.state();
    };
    return { scene, log, level, requests, lakes, step, data, at };
}

test("a lake arrives over several frames, out of sight, and leaves nothing behind", async () =>
{
    const { scene, log, level, requests, step } = stream();
    let left;
    for (let visit = 1; visit <= 10; visit++)
    {
        await step(340);
        assert.equal(requests.length, 0);
        assert.equal((await step(320)).coming, "small");
        assert.equal(requests.length, 1);
        requests.pop()();
        await step(315);
        let frames = 0;
        let state = await step(310);
        for (; !state.ready; frames++) {state = await step(310 - frames);}
        assert.ok(frames >= 4 && !state.visible);
        assert.equal(level.value, small.level);
        assert.equal((await step(sight + 1)).visible, false);
        assert.equal((await step(sight - 1)).visible, true);
        for (let d = sight; d < 380; d += 20) {assert.equal((await step(d)).name, "small");}
        assert.equal((await step(385)).name, undefined);
        for (let i = 0; i < 10; i++) {await step(385 + i);}
        assert.equal(log.filter(entry => entry === "-small").length, visit);
        left ??= scene.children.length;
        assert.equal(scene.children.length, left);
    }
    assert.equal(log.length, 20);
});

test("a jump to a lake has it ready in the same frame", async () =>
{
    const { log, lakes, step } = stream();
    await step(600);
    const state = await step(5);
    assert.ok(state.ready && state.visible);
    lakes.update({ time: 1, eye: [large.x + large.radius, 0, large.z] }, 1 / 60);
    assert.equal(lakes.state().name, "large");
    assert.deepEqual(log, ["+small", "-small", "+large"]);
});

test("leaving before a lake is ready drops it", async () =>
{
    const { log, requests, step } = stream();
    await step(320);
    assert.equal((await step(360)).coming, "small");
    assert.equal((await step(385)).coming, undefined);
    requests.pop()();
    for (let i = 0; i < 5; i++) {await step(385 + i);}
    assert.deepEqual(log, []);
});

test("a lake prepared at the start of a race waits out of sight and retires normally", async () =>
{
    const { lakes, data, at, requests, step, log } = stream();
    await lakes.start(at(700), small, Promise.resolve(data(small)));
    lakes.ensure(at(700), 0);
    for (const distance of [700, 500, 350, 320, sight + 1])
    {
        const state = await step(distance);
        assert.ok(state.ready && !state.visible);
    }
    assert.ok((await step(sight - 1)).visible);
    assert.equal((await step(385)).name, undefined);
    assert.deepEqual(log, ["+small", "-small"]);
    assert.equal(requests.length, 0);
});

test("open country asks for a lake in time to show it from afar", () =>
{
    const { lakeSight } = createWorld({ name: "highland", seed: 1, bed: "shelf", dense: false });
    const { sight: shown, dressed, ahead, behind } = lakeReach({ lakeSight });
    assert.equal(shown, lakeSight);
    assert.ok(dressed < shown && shown < ahead && ahead < behind);
    assert.deepEqual(lakeReach({}), { sight, dressed: sight, ahead: 330, behind: 380 });
});
