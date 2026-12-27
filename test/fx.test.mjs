import assert from "node:assert/strict";
import { test } from "node:test";

import { cheaperOption, createBoard, fxSearch, presetOption, readFx } from "../src/fx.ts";
import { techniques } from "../src/techniques.ts";

// The switchboard reads presets, single options, band edges and old aliases from the address,
// writes back only what differs, swaps live techniques without a reload, falls back on WebGL 2,
// and holds one technique at its cheaper option for comparison.

const sample = [
    { name: "bark", label: "Bark", options: ["off", "procedural", "scan", "scan+pom"], default: "procedural", presets: { low: "off", ultra: "scan+pom" }, band: { near: 6, mid: 25 }, live: true, webgl: { "scan+pom": "scan" } },
    { name: "puddles", label: "Puddles", options: ["off", "probe", "ssr"], default: "probe", live: false, alias: "wet" },
];

test("the address picks a preset, overrides single options and moves declared band edges only", () =>
{
    assert.deepEqual(readFx(sample, ""), { preset: undefined, options: {}, bands: {} });
    assert.deepEqual(readFx(sample, "?preset=low&fx=bark:scan,puddles:nope,ghost:on&band=bark:near4mid30.5,puddles:far9,bark:far3"),
        { preset: "low", options: { bark: "scan" }, bands: { bark: { near: 4, mid: 30.5 } } });
    assert.deepEqual(readFx(sample, "?preset=extreme&wet=ssr").options, { puddles: "ssr" });
    assert.equal(readFx(sample, "?wet=ssr&fx=puddles:off").options.puddles, "off");
});

test("writing back keeps other parameters, drops the preset's own options, declared edges and aliases", () =>
{
    const choice = { preset: "low", options: { bark: "off", puddles: "ssr" }, bands: { bark: { near: 6, mid: 20 } } };
    assert.equal(fxSearch(sample, "?view=bend&pause&wet=probe&fx=bark:scan", choice), "?view=bend&pause&preset=low&fx=puddles:ssr&band=bark:mid20");
    assert.equal(fxSearch(sample, "?seed=2", { preset: undefined, options: {}, bands: {} }), "?seed=2");
    for (const search of ["?preset=ultra&fx=puddles:off&band=bark:near3", "?fx=bark:scan+pom"])
    {
        assert.deepEqual(readFx(sample, fxSearch(sample, "", readFx(sample, search))), readFx(sample, search));
    }
});

test("presets and cheaper options follow each technique's list", () =>
{
    const [bark] = sample;
    assert.equal(presetOption(bark, undefined), "procedural");
    assert.equal(presetOption(bark, "ultra"), "scan+pom");
    assert.equal(presetOption(bark, "medium"), "procedural");
    assert.equal(cheaperOption(bark, "scan"), "procedural");
    assert.equal(cheaperOption(bark, "off"), "off");
});

test("live changes reach their watchers, others ask for a reload, and WebGL 2 falls back", () =>
{
    const board = createBoard(sample, readFx(sample, "?preset=ultra"), "webgl");
    let applied = 0;
    let changes = 0;
    board.watch("bark", () => { applied++; });
    board.onChange(() => { changes++; });
    assert.equal(board.option("bark"), "scan");
    assert.equal(board.state().techniques.bark.fallback, "scan");
    assert.equal(board.state().techniques.bark.chosen, "scan+pom");

    assert.equal(board.set("bark", "procedural"), false);
    assert.equal(applied, 1);
    assert.equal(board.set("puddles", "ssr"), true);
    assert.equal(applied, 1);
    assert.equal(changes, 2);
    assert.throws(() => board.set("bark", "chrome"));
    assert.throws(() => board.option("ghost"));

    board.setBand("bark", "mid", 18);
    board.setBand("bark", "far", 50);
    assert.deepEqual(board.band("bark"), { near: 6, mid: 18 });
    assert.equal(applied, 2);
    assert.deepEqual(board.choice(), { preset: "ultra", options: { bark: "procedural", puddles: "ssr" }, bands: { bark: { mid: 18 } } });

    assert.equal(board.setPreset("low"), true);
    assert.equal(board.option("bark"), "off");
    assert.equal(board.option("puddles"), "probe");
});

test("holding swaps a live technique to its cheaper option until released", () =>
{
    const board = createBoard(sample, readFx(sample, "?fx=bark:scan"), "webgpu");
    let applied = 0;
    board.watch("bark", () => { applied++; });
    assert.equal(board.hold("puddles"), false);
    assert.equal(board.hold("bark"), true);
    assert.equal(board.option("bark"), "procedural");
    assert.equal(board.state().held, "bark");
    assert.equal(board.state().techniques.bark.chosen, "scan");
    board.release();
    assert.equal(board.option("bark"), "scan");
    assert.equal(applied, 2);
    board.set("bark", "off");
    assert.equal(board.hold("bark"), false);
});

test("the registered techniques are well formed and preserve the shadows alias", () =>
{
    const names = new Set();
    for (const technique of techniques)
    {
        assert.ok(!names.has(technique.name), technique.name);
        names.add(technique.name);
        assert.ok(technique.options.includes(technique.default), technique.name);
        for (const option of Object.values(technique.presets ?? {})) {assert.ok(technique.options.includes(option), technique.name);}
        for (const [from, to] of Object.entries(technique.webgl ?? {})) {assert.ok(technique.options.includes(from) && technique.options.includes(to), technique.name);}
    }
    const board = createBoard(techniques, readFx(techniques, "?shadows=single"), "webgpu");
    assert.equal(board.option("shadows"), "single");
    assert.equal(board.option("trunks"), "detailed");
    assert.equal(board.option("undergrowth"), "procedural");
    assert.deepEqual(board.band("trunks"), { near: 48 });
});

test("the forest starts in duff and compares live with the original palette on both backends", () =>
{
    for (const backend of ["webgpu", "webgl"])
    {
        const board = createBoard(techniques, readFx(techniques, ""), backend);
        assert.equal(board.option("palette"), "duff");
        assert.equal(board.hold("palette"), true);
        assert.equal(board.option("palette"), "001");
        assert.equal(fxSearch(techniques, "", board.choice()), "");
        board.release();
        assert.equal(board.option("palette"), "duff");
        assert.equal(board.set("palette", "001"), false);
        assert.equal(fxSearch(techniques, "", board.choice()), "?fx=palette:001");
    }
});

test("a rehearsal reaches the watchers, tells nobody else and leaves no trace", () =>
{
    const board = createBoard(sample, readFx(sample, "?preset=ultra"), "webgpu");
    const heard = [];
    let changes = 0;
    board.watch("bark", () => { heard.push(board.option("bark")); });
    board.onChange(() => { changes++; });
    const before = board.choice();
    const plan = { preset: "low", options: { puddles: "ssr" } };
    const tried = board.rehearse(() =>
    {
        board.load(plan);
        return [board.option("bark"), board.option("puddles")];
    });
    assert.deepEqual(tried, ["off", "ssr"]);
    assert.deepEqual(heard, ["off", "scan+pom"]);
    assert.equal(changes, 0);
    assert.deepEqual(board.choice(), before);
    assert.throws(() => board.rehearse(() => { throw new Error("no"); }));
    assert.deepEqual(board.choice(), before);

    board.load(plan);
    assert.equal(changes, 1);
    assert.deepEqual(board.choice(), { ...before, ...plan });
});
