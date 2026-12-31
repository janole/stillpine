import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { stretchPoint } from "../src/dense-stretch.ts";
import { distanceGrid } from "../src/distance-grid.ts";
import { groundSamples } from "../src/ground-samples.ts";
import { lakeWorkshop } from "../src/lake-stream.ts";
import { surveyWorld } from "../src/map-survey.ts";
import { plantBeds } from "../src/plant-beds.ts";
import { packPlants, placePlants } from "../src/plant-placement.ts";
import { plantings } from "../src/roadside-planting.ts";
import { sampleGround } from "../src/sample-ground.ts";
import { readSettings } from "../src/settings.ts";
import { streamWorld } from "../src/stream.ts";
import { vistaFeed } from "../src/vista-feed.ts";
import { chooseWorld, createWorld, keepWorld, worldKey } from "../src/world.ts";
import { survey } from "../src/world-map.ts";
import { buildTile } from "../src/world-tile.ts";

// The page and its six workers build the same world. The real senders talk to the real worker
// modules here, through a stand-in for `Worker` that clones every message as the browser does.

// Nothing in this world is what `createTerrain` falls back to, so a field lost on the way shows.
const world = { name: "forest", seed: 2, bed: "shelf", dense: true, shores: true };
const terrain = createWorld(world);
const onRoad = stretchPoint(terrain, 20, 0);

let broken = false;
let sent = [];
let instances = 0;
let loading = Promise.resolve();

class LocalWorker extends EventTarget
{
    constructor(url)
    {
        super();
        this.name = url.pathname.split("/").pop();
        loading = this.ready = loading.then(async () =>
        {
            globalThis.addEventListener = (_, listener) => { this.listener = listener; };
            // A query of its own gives every worker fresh module state.
            await import(`${url.href}?${++instances}`);
        });
    }

    postMessage(message)
    {
        const data = structuredClone(message);
        sent.push({ worker: this.name, data });
        void this.ready.then(() =>
        {
            if (this.stopped) {return;}
            if (broken)
            {
                this.dispatchEvent(new Event("error"));
                return;
            }
            globalThis.postMessage = (answer, options) =>
            {
                const copy = structuredClone(answer, options);
                setImmediate(() => { this.dispatchEvent(new MessageEvent("message", { data: copy })); });
            };
            this.listener({ data });
        });
    }

    terminate() { this.stopped = true; }
}

const globals = ["Worker", "addEventListener", "postMessage"].map(name => [name, globalThis[name]]);

beforeEach(() =>
{
    broken = false;
    sent = [];
    globalThis.Worker = LocalWorker;
});

afterEach(() => { for (const [name, value] of globals) {globalThis[name] = value;} });

/** The world is the page's own, whichever worker was asked. */
function sentTo(worker, described = ({ data }) => data.world)
{
    const messages = sent.filter(message => message.worker === worker);
    assert.ok(messages.length > 0, worker);
    return messages.map(described);
}

async function until(done)
{
    for (let i = 0; i < 2000; i++)
    {
        if (done()) {return;}
        await new Promise(resolve => { setImmediate(resolve); });
    }
    assert.fail("no answer");
}

/** Everything but the build time agrees. Says no more than that, since printing how large buffers differ takes minutes. */
function same(actual, expected)
{
    assert.ok(isDeepStrictEqual({ ...actual, buildMs: 0 }, { ...expected, buildMs: 0 }), "the worker's data is not the page's");
}

test("the address decides the world, and a description survives a clone", () =>
{
    const asked = (search, options = {}) => chooseWorld(readSettings(search), { options });
    assert.deepEqual(asked("?seed=2", { stretch: "dense" }), world);
    assert.deepEqual(asked("?seed=2&off=lakebed", { stretch: "open" }), { ...world, bed: "001", dense: false, shores: false });
    for (const [search, options] of [["?seed=2&water=gravel:material", {}], ["?seed=2&water=water:001", {}], ["?seed=2&world=highland", {}], ["?seed=2", { tiling: "stochastic" }]])
    {
        assert.equal(asked(search, options).shores, false, search);
    }
    assert.deepEqual(structuredClone(world), world);
    assert.deepEqual(JSON.parse(JSON.stringify(terrain.world)), world);
    const others = [world, { ...world, seed: 1 }, { ...world, bed: "001" }, { ...world, dense: false }, { ...world, shores: false }];
    assert.equal(new Set(others.map(worldKey)).size, others.length);
});

test("a worker keeps its terrain and refuses another world", () =>
{
    const terrainOf = keepWorld();
    assert.equal(terrainOf(world), terrainOf(structuredClone(world)));
    assert.throws(() => terrainOf({ ...world, dense: false }), /holds forest\/2\/shelf\/dense\/shores, not forest\/2\/shelf\/plain\/shores/);
});

test("the ground worker samples the page's ground", async () =>
{
    const samples = await sampleGround(world);
    assert.deepEqual(sentTo("ground-worker.ts", ({ data }) => data), [world]);
    same(samples, groundSamples(terrain));
});

test("the map worker surveys the page's world", async () =>
{
    const map = await survey(world);
    assert.deepEqual(sentTo("map-worker.ts", ({ data }) => data), [world]);
    // The outlines need the same heights and lakes as the picture, which takes seconds to repeat.
    same(map.lakes, surveyWorld(terrain, 16).lakes);
});

for (const fails of [false, true])
{
    const source = fails ? "page, once the worker has failed," : "worker";

    test(`the ${source} builds the tiles of the page's world`, async () =>
    {
        broken = fails;
        const built = [];
        const stream = streamWorld(terrain, false, [data => { built.push(data); }], [], undefined, { add: () => () => undefined }, { trees: true, deadwood: true, boulders: true });
        await until(() =>
        {
            stream.update(onRoad.x, onRoad.z, 170);
            return built.length >= 4;
        });
        assert.equal(stream.stats().failed, fails);
        for (const described of sentTo("world-worker.ts")) {assert.deepEqual(described, world);}
        assert.ok(built.some(({ rocks }) => rocks.length > 0), "no rocks of the dense stretch");
        for (const data of built) {same(data, buildTile(terrain, data.tile, false));}
    });

    test(`the ${source} plants the page's world`, async () =>
    {
        broken = fails;
        const build = (tile, verge) => packPlants(placePlants(terrain, tile, plantings[verge](terrain)));
        const beds = plantBeds(terrain, build);
        await until(() =>
        {
            beds.update(onRoad.x, onRoad.z, 1, "001");
            return beds.stats().waiting === 0;
        });
        for (const described of sentTo("plants-worker.ts")) {assert.deepEqual(described, world);}
        assert.ok(beds.live.size > 0);
        for (const [key, { batches }] of beds.live)
        {
            const [x, z] = key.split(",").map(Number);
            same(batches, build({ x, z, core: false }, "001"));
        }
    });

    test(`the ${source} lays out the lakes of the page's world`, async () =>
    {
        broken = fails;
        const workshop = lakeWorkshop(terrain, { water: readSettings("?seed=2").water, layers: ["lake", "lakebed"] });
        const lake = terrain.lakes[1];
        const data = await workshop.build(lake);
        assert.equal(workshop.failed(), fails);
        assert.deepEqual(sentTo("lake-worker.ts")[0], world);
        same(data, workshop.now(lake));
    });

    test(`the ${source} samples the page's far land`, async () =>
    {
        broken = fails;
        const feed = vistaFeed(terrain);
        assert.deepEqual(feed.update(0, 0).middle, { x: 0, z: 0 });
        let next;
        await until(() =>
        {
            next = feed.update(20, 0);
            return next;
        });
        const { steps, jumps, failed } = feed.stats();
        assert.deepEqual({ steps, jumps, failed }, { steps: 1, jumps: fails ? 2 : 1, failed: fails });
        for (const described of sentTo("vista-worker.ts")) {assert.deepEqual(described, world);}
        same(next, distanceGrid(terrain).sample({ x: 32, z: 0 }));
        // A jump cannot wait for an answer.
        assert.deepEqual(feed.update(640, 0).middle, { x: 640, z: 0 });
    });
}
