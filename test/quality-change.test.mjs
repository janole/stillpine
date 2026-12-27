import assert from "node:assert/strict";
import { test } from "node:test";

import { createBoard, readFx } from "../src/fx.ts";
import { createQuality } from "../src/quality.ts";
import { createQualityChange } from "../src/quality-change.ts";
import { readSettings } from "../src/settings.ts";
import { groundTechniques, techniques } from "../src/techniques.ts";

// A new quality is prepared while the old one is drawn, and drawn once every view is ready.

function open(search, steps = 1)
{
    const settings = readSettings(search);
    const board = createBoard(groundTechniques(false, true), readFx(techniques, search), "webgpu");
    const quality = createQuality(board, settings);
    const seen = [];
    const waiting = [];
    const views = [0, 1].map(view =>
    {
        let step = 0;
        return first =>
        {
            step = first ? 1 : step + 1;
            const more = step < steps;
            seen.push(`${view}.${step} ${board.option("shadows")} ${board.option("puddles")}`);
            return new Promise((resolve, reject) => { waiting.push({ go: () => { resolve(more); }, fail: () => { reject(new Error("no shader")); } }); });
        };
    });
    let told = 0;
    const change = createQualityChange(quality, { views, pause: () => Promise.resolve(), changed: () => { told++; } });
    const next = async () =>
    {
        for (let turn = 0; turn < 20 && waiting.length === 0; turn++) {await Promise.resolve();}
        return waiting.shift();
    };
    return { settings, board, quality, change, seen, next, told: () => told };
}

const high = "?precipitation=rain&puddles=on";

test("the old picture stays until every view has taken all its steps", async () =>
{
    const page = open(high, 2);
    const before = page.board.choice();
    const done = page.change.change(settings => { settings.choose("low"); });
    assert.equal(page.change.waiting(), true);
    assert.equal(page.change.chosen().level(), "low", "the menu shows the choice at once");
    for (let step = 0; step < 4; step++)
    {
        const compiling = await page.next();
        assert.deepEqual(page.board.choice(), before);
        assert.equal(page.quality.level(), "high");
        compiling.go();
    }
    await done;
    const low = open(`${high}&preset=low`).board;
    const look = `${low.option("shadows")} ${low.option("puddles")}`;
    assert.deepEqual(page.seen, [`0.1 ${look}`, `0.2 ${look}`, `1.1 ${look}`, `1.2 ${look}`]);
    assert.equal(page.quality.level(), "low");
    assert.equal(page.change.waiting(), false);
    assert.equal(page.told(), 2);
});

test("a second choice replaces the first, which is never drawn", async () =>
{
    const page = open(high);
    const drawn = [];
    page.board.onChange(() => { drawn.push(page.quality.level()); });
    const first = page.change.change(settings => { settings.choose("low"); });
    const compiling = await page.next();
    const second = page.change.change(settings => { settings.choose("medium"); });
    compiling.go();
    for (let view = 0; view < 2; view++) {(await page.next()).go();}
    await Promise.all([first, second]);
    assert.equal(page.seen.length, 3);
    assert.deepEqual(new Set(drawn), new Set(["medium"]));
});

test("a shader that fails does not keep the change from being drawn", async () =>
{
    const page = open(high);
    const done = page.change.change(settings => { settings.setPuddles(false); });
    (await page.next()).fail();
    (await page.next()).go();
    await done;
    assert.equal(page.board.option("puddles"), "off");
    assert.equal(page.settings.puddles, false);
});

test("a change that is dropped leaves everything as it was", async () =>
{
    const page = open(high);
    const done = page.change.change(settings => { settings.choose("low"); });
    const compiling = await page.next();
    page.change.drop();
    compiling.go();
    await done;
    assert.equal(page.quality.level(), "high");
    assert.equal(page.settings.puddles, true);
    assert.equal(page.change.chosen(), page.quality);
    assert.equal(page.told(), 2, "the page can take its message back");
});

test("whoever changes the board meanwhile has the last word", async () =>
{
    const page = open(high);
    const done = page.change.change(settings => { settings.choose("low"); });
    const compiling = await page.next();
    page.board.set("palette", "001");
    compiling.go();
    await done;
    assert.deepEqual([page.quality.level(), page.board.option("palette")], ["high", "001"]);
    assert.equal(page.change.waiting(), false);
});

test("a rehearsal that throws gives the change up and leaves the board working", async () =>
{
    const page = open(high);
    let broken = true;
    page.board.watch("shadows", () => { if (broken) {throw new Error("no sun");} });
    await assert.rejects(page.change.change(settings => { settings.choose("low"); }));
    assert.equal(page.change.waiting(), false);
    broken = false;
    let heard = 0;
    page.board.onChange(() => { heard++; });
    page.board.set("palette", "001");
    assert.equal(heard, 1);
});

test("rain that stops meanwhile takes the puddles of the waiting choice along", async () =>
{
    const page = open(`${high}&preset=low`);
    const done = page.change.change(settings => { settings.choose("high"); });
    const compiling = await page.next();
    page.settings.precipitation = { ...page.settings.precipitation, kind: "off" };
    page.change.follow();
    compiling.go();
    for (let view = 0; view < 2; view++) {(await page.next()).go();}
    await done;
    assert.deepEqual([page.quality.level(), page.board.option("puddles")], ["high", "off"]);
});
