import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";

import { createBoard, fxSearch, readFx } from "../src/fx.ts";
import { chooseVehicle } from "../src/driving.ts";
import { isPosed, wantsHud } from "../src/hud.ts";
import { createQuality } from "../src/quality.ts";
import { directSearch, fullSearch, opensCards, readScene, retired, sceneGroups, scenes, sceneSearch, shortSearch } from "../src/scenes.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { techniques } from "../src/techniques.ts";

// Scenes are short names for longer addresses. Whatever the menu and the switchboard change in one
// must survive the way into the address and back.

/** Every scene with an ordinary address, on a card or not. */
const playable = [...scenes, ...retired];

/** A page at an address, and the short one it writes after `change`. */
function open(search)
{
    const full = fullSearch(search);
    const settings = readSettings(full);
    const board = createBoard(techniques, readFx(techniques, full), "webgpu");
    const quality = createQuality(board, settings);
    return { settings, board, quality, address: () => shortSearch(fxSearch(techniques, viewSearch(full, settings), board.choice())) };
}

/** All a page shows. The lake reads its sky from the light when the page opens. */
const drawn = ({ settings, board }) => ({ settings: { ...settings, water: { ...settings.water, sky: undefined } }, options: Object.fromEntries(techniques.map(({ name }) => [name, board.option(name)])) });

test("every scene is a known place with a picture in a known group", () =>
{
    assert.equal(new Set(playable.map(({ id }) => id)).size, playable.length);
    for (const { id, group, picture, search } of playable)
    {
        assert.ok(sceneGroups.some(known => known.id === group), id);
        assert.ok(existsSync(new URL(picture)), id);
        const wanted = new URLSearchParams(search);
        const { settings, board } = open(`?scene=${id}`);
        assert.equal(settings.view, wanted.get("view") ?? undefined, id);
        assert.equal(settings.world, wanted.get("world") ?? "forest", id);
        assert.equal(settings.start, wanted.get("start") ?? undefined, id);
        for (const pair of (wanted.get("fx") ?? "").split(",").filter(Boolean)) {assert.equal(`${pair.split(":")[0]}:${board.option(pair.split(":")[0])}`, pair, id);}
    }
});

test("the cards offer two drives and three walks, and a retired scene has none", () =>
{
    assert.deepEqual(scenes.map(({ id }) => id), ["rain-and-sun", "mountains", "forest", "misty-morning", "summer-lake"]);
    for (const { id } of retired)
    {
        assert.ok(!opensCards(`?scene=${id}`), id);
        assert.equal(readScene(`?scene=${id}`)?.id, id);
    }
});

test("a scene's address stays short until something is changed", () =>
{
    for (const { id } of playable) {assert.equal(open(`?scene=${id}`).address(), `?scene=${id}`);}
    assert.equal(open("?scene=rain-drive&preset=low&pause").address(), "?scene=rain-drive&pause&preset=low");
});

test("the rainy drive draws what its long link does", () =>
{
    const long = open("?view=spruces&vehicle=offroad&light=rainy&precipitation=rain:0.8&puddles=on&fx=plants:mixed,verge:bands,stretch:dense,spray:on");
    assert.deepEqual(drawn(open("?scene=rain-drive")), drawn(long));
    assert.equal(long.board.option("puddles"), "planar");
});

test("changes in a scene survive the short address", () =>
{
    const changes = [
        page => { page.settings.light = "overcast"; },
        page => { page.settings.light = "morning"; },
        page =>
        {
            page.settings.precipitation = { ...page.settings.precipitation, kind: "off", intensity: 0.6 };
            page.quality.follow();
        },
        page => { page.settings.precipitation = { kind: "rain", intensity: 0.3 }; page.quality.follow(); },
        page => { page.quality.setPuddles(false); },
        page => { page.quality.choose("low"); },
        page => { page.quality.setUndergrowth("off"); },
        page => { page.quality.setUndergrowth("simple"); },
        page => { page.quality.setForestFloor("001"); },
        page => { page.board.set("plants", "001"); },
        page => { page.board.set("spray", "on"); page.board.set("trunks", "simple"); },
        page => { page.board.set("puddles", "ssr"); },
        page => { page.board.setPreset("medium"); },
        page => { page.board.setPreset(undefined); },
    ];
    for (const { id } of playable)
    {
        for (const change of changes)
        {
            const page = open(`?scene=${id}`);
            change(page);
            const address = page.address();
            const again = open(address);
            assert.deepEqual(drawn(again), drawn(page), `${address} after ${String(change)}`);
            assert.equal(again.address(), address);
        }
    }
});

test("addresses without a scene are left alone", () =>
{
    for (const search of ["", "?view=bend&pause", "?fx=plants:mixed&seed=3", "?scene=nowhere&light=rainy", "?t=1%2B1"])
    {
        assert.equal(fullSearch(search), search);
        assert.equal(shortSearch(search), search);
    }
});

test("only the plain address and an open choice show the cards", () =>
{
    for (const search of ["", "?", "?scene", "?scene=", "?scene&preset=low", "?scene=nowhere", "?utm_source=x&fbclid=y"]) {assert.ok(opensCards(search), search);}
    for (const search of ["?scene=lake", "?view=bend", "?route", "?light=rainy", "?preset=low", "?renderer=webgl", "?pause", "?seed=2", "?edits=local", "?v=12"]) {assert.ok(!opensCards(search), search);}
});

test("picking a scene keeps the player's settings and leaves the old scene behind", () =>
{
    const next = (search, id = "forest") => sceneSearch(search, id);
    assert.equal(next(""), "?scene=forest");
    assert.equal(next("?scene&preset=low&utm_source=x"), "?scene=forest&preset=low");
    assert.equal(next("?scene=rain-drive&light=morning&precipitation=off&edits=1&t=4&pause"), "?scene=forest");
    assert.equal(next("?scene=rain-drive&puddles=off&look=rally&hud=minimal&walk=footsteps:off&season=autumn"), "?scene=forest&puddles=off&look=rally&hud=minimal&walk=footsteps:off&season=autumn");
    assert.equal(next("?view=bend&vehicle=car&precipitation=rain&puddles=on&off=vehicle,lake&renderer=webgl", "lake"), "?scene=lake&off=lake&renderer=webgl");
    assert.equal(next("?route&fx=puddles:off,plants:001,trunks:simple"), "?scene=forest&fx=plants:001,trunks:simple&puddles=off");
    assert.equal(next("?fx=puddles:planar,stretch:dense"), "?scene=forest");
    assert.equal(next("?scene=mountains&hud=minimal"), "?scene=forest&hud=minimal");
    for (const amount of ["off", "simple", "full"])
    {
        const page = open("?scene=rain-drive");
        page.quality.setUndergrowth(amount);
        assert.equal(open(next(page.address())).quality.undergrowth.shown(), amount);
    }
    const mossy = open("?scene=rain-drive");
    mossy.quality.setForestFloor("001");
    assert.equal(open(next(mossy.address())).quality.forestFloor(), "001");
    // The calm water belongs to the scene, a lake of the player's own does not.
    assert.equal(next("?scene=summer-lake"), "?scene=forest");
    assert.equal(next("?scene=summer-lake&water=wind:0.6"), "?scene=forest&water=wind:0.6");
});

test("a scene has the 4×4 and the HUD, and shows the menu button like the plain page", () =>
{
    for (const { id } of playable)
    {
        const search = fullSearch(`?scene=${id}`);
        const settings = readSettings(search);
        assert.deepEqual(chooseVehicle(search, settings), { kind: "offroad", opening: true }, id);
        assert.ok(wantsHud(search, settings), id);
        assert.ok(!isPosed(search, settings), id);
        assert.equal(readScene(search)?.id, id);
    }
});

test("a running game never writes an address that opens the cards", () =>
{
    assert.equal(directSearch(""), "?seed=1");
    assert.equal(opensCards(directSearch("?utm_source=a")), false);
    assert.equal(directSearch("?scene=lake"), "?scene=lake");
    assert.equal(directSearch("?view=bend"), "?view=bend");
});
