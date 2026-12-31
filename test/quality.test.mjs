import assert from "node:assert/strict";
import { test } from "node:test";

import { createBoard, fxSearch, readFx } from "../src/fx.ts";
import { createQuality } from "../src/quality.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { groundTechniques, techniques } from "../src/techniques.ts";

// Quality picks how things are drawn and Puddles whether there are any in the rain; links from
// before either keep their picture, and neither touches what describes the scene.

function open(search, backend = "webgpu", floatTargets = true)
{
    const settings = readSettings(search);
    const board = createBoard(groundTechniques(false, floatTargets), readFx(techniques, search), backend);
    const quality = createQuality(board, settings);
    return {
        settings, quality,
        drawn: name => board.option(name ?? "puddles"),
        scene: (name, option) => { board.set(name, option); },
        rain: kind =>
        {
            settings.precipitation = { ...settings.precipitation, kind };
            quality.follow();
        },
        address: () => viewSearch(fxSearch(techniques, search, board.choice()), settings),
    };
}

test("links from before the settings keep their picture and their address", () =>
{
    const links = {
        "": "off",
        "?preset=high": "off",
        "?light=rainy&precipitation=rain:0.8": "off",
        "?precipitation=rain&preset=high": "off",
        "?precipitation=rain&preset=medium": "off",
        "?precipitation=rain&fx=puddles:probe": "probe",
        "?light=rainy&precipitation=rain:0.8&preset=low&fx=stretch:dense,puddles:planar": "planar",
        "?fx=puddles:ssr": "ssr",
    };
    for (const [search, option] of Object.entries(links))
    {
        const page = open(search);
        assert.equal(page.drawn(), option, search);
        assert.deepEqual(new Set(new URLSearchParams(page.address())), new Set(new URLSearchParams(search)), search);
    }
});

test("rain from the menu brings puddles, drawn as the level says, and they go with it", () =>
{
    for (const [preset, option] of [["", "planar"], ["preset=low", "off"], ["preset=medium", "probe"], ["preset=high", "planar"], ["preset=ultra", "planar"]])
    {
        const page = open(`?${preset}`);
        page.rain("rain");
        assert.equal(page.drawn(), option, preset);
        assert.equal(new URLSearchParams(page.address()).get("puddles"), "on");
        assert.equal(open(page.address()).drawn(), option, "the copied link shows the same");
        page.rain("off");
        assert.equal(page.drawn(), "off");
        assert.equal(new URLSearchParams(page.address()).get("puddles"), null);
    }
    const old = open("?precipitation=rain");
    old.rain("off");
    old.rain("rain");
    assert.equal(old.drawn(), "planar", "choosing rain again is a new choice");
    const fallback = open("?precipitation=rain&puddles=on", "webgl", false);
    assert.equal(fallback.drawn(), "probe");
});

test("puddles switched off stay off through rain, levels and a copied link", () =>
{
    const page = open("");
    page.quality.setPuddles(false);
    assert.equal(page.address(), "?puddles=off");
    page.rain("rain");
    page.quality.choose("medium");
    assert.equal(page.drawn(), "off");
    assert.equal(page.quality.puddles.shown(), false);
    assert.equal(open(page.address()).drawn(), "off");
    page.quality.setPuddles(true);
    assert.equal(page.drawn(), "probe");
});

test("a low level takes the puddles away and says so, and a higher one brings them back", () =>
{
    const page = open("?precipitation=rain&puddles=on");
    page.quality.choose("low");
    assert.deepEqual([page.drawn(), page.drawn("shadows"), page.drawn("undergrowth")], ["off", "single", "off"]);
    assert.deepEqual([page.quality.puddles.shown(), page.quality.puddles.available()], [false, false]);
    page.quality.choose("high");
    assert.deepEqual([page.drawn(), page.quality.puddles.shown(), page.quality.puddles.available()], ["planar", true, true]);
    assert.equal(page.address(), "?precipitation=rain&puddles=on");
});

test("the switch is out of reach at a low level, unless a link draws puddles there itself", () =>
{
    const { available } = open("?preset=low&precipitation=rain&fx=puddles:off").quality.puddles;
    assert.equal(available(), false);
    assert.equal(open("?preset=low&precipitation=rain&fx=puddles:planar").quality.puddles.available(), true);
});

test("a level replaces a link's own techniques and leaves the scene's alone", () =>
{
    const page = open("?precipitation=rain&fx=stretch:dense,plants:001,spray:on,trunks:simple,puddles:ssr");
    assert.equal(page.quality.level(), undefined);
    page.quality.choose("medium");
    assert.equal(page.quality.level(), "medium");
    assert.deepEqual([page.drawn(), page.drawn("trunks")], ["probe", "detailed"]);
    assert.deepEqual([page.drawn("stretch"), page.drawn("plants"), page.drawn("spray")], ["dense", "001", "on"]);
    const without = open("?precipitation=rain&fx=puddles:off");
    without.quality.choose("medium");
    assert.equal(without.drawn(), "off");
});

test("the switch takes over from a link's own option, and a single off outlives a copied link", () =>
{
    const page = open("?precipitation=rain&fx=puddles:planar");
    assert.equal(page.quality.level(), "high");
    assert.equal(page.quality.puddles.shown(), true);
    page.quality.setPuddles(false);
    assert.equal(page.drawn(), "off");
    assert.equal(page.address(), "?precipitation=rain&puddles=off");
    const off = "?precipitation=rain&puddles=on&fx=puddles:off";
    assert.equal(open(off).drawn(), "off");
    assert.equal(open(open(off).address()).drawn(), "off");
});

test("a change of scene leaves the player's level and puddles as they are", () =>
{
    const page = open("?preset=medium&puddles=off");
    page.scene("stretch", "dense");
    page.rain("rain");
    assert.deepEqual([page.quality.level(), page.drawn()], ["medium", "off"]);
    page.quality.reset();
    assert.deepEqual([page.quality.level(), page.drawn(), page.drawn("stretch")], ["high", "planar", "dense"]);
});

test("the undergrowth a player picks outlasts levels and a copied link", () =>
{
    const drawn = { off: ["off", "mixed"], simple: ["procedural", "001"], full: ["procedural", "mixed"] };
    for (const [amount, options] of Object.entries(drawn))
    {
        const page = open("");
        page.quality.setUndergrowth(amount);
        assert.equal(page.quality.level(), "high", amount);
        page.quality.choose("low");
        assert.deepEqual([page.drawn("undergrowth"), page.quality.undergrowth.available()], ["off", false]);
        page.quality.choose("medium");
        assert.equal(page.quality.level(), "medium", amount);
        for (const { quality, drawn: option } of [page, open(page.address())])
        {
            assert.equal(quality.undergrowth.shown(), amount);
            assert.deepEqual([option("undergrowth"), option("plants")], options);
        }
        page.quality.reset();
        assert.equal(page.quality.undergrowth.shown(), "full");
        assert.equal(page.address(), "");
    }
});

test("the forest floor a player picks outlasts levels and a copied link", () =>
{
    const page = open("");
    assert.equal(page.quality.forestFloor(), "duff");
    page.quality.setForestFloor("001");
    page.quality.choose("medium");
    for (const { quality, drawn } of [page, open(page.address())]) {assert.deepEqual([quality.forestFloor(), drawn("palette"), quality.level()], ["001", "001", "medium"]);}
    page.quality.setForestFloor("duff");
    assert.equal(page.address(), "?preset=medium");
    page.quality.setForestFloor("001");
    page.quality.reset();
    assert.equal(page.address(), "");
});

test("links with undergrowth of their own keep it and the setting takes over from there", () =>
{
    assert.equal(open("?fx=plants:mixed,verge:001").quality.undergrowth.shown(), undefined);
    const page = open("?preset=low&fx=undergrowth:procedural,verge:001");
    assert.equal(page.quality.undergrowth.available(), true);
    page.quality.setUndergrowth("simple");
    assert.deepEqual([page.quality.undergrowth.shown(), page.drawn("undergrowth")], ["simple", "procedural"]);
});
