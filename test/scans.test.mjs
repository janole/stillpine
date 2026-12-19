import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KHR_DF_MODEL_ETC1S, KHR_DF_MODEL_UASTC, KHR_DF_TRANSFER_LINEAR, KHR_DF_TRANSFER_SRGB, read } from "three/addons/libs/ktx-parse.module.js";

import { createBoard, presetNames, readFx } from "../src/fx.ts";
import { loadScans, sources } from "../src/scans.ts";
import { techniques } from "../src/techniques.ts";

test("the scan library stays opt-in on both backends across presets", () =>
{
    for (const backend of ["webgpu", "webgl"])
    {
        for (const preset of ["", ...presetNames])
        {
            const board = createBoard(techniques, readFx(techniques, `?preset=${preset}`), backend);
            assert.equal(board.option("scans"), "procedural");
            assert.equal(board.set("scans", "preload"), true);
        }
        const board = createBoard(techniques, readFx(techniques, "?fx=scans:preload"), backend);
        assert.equal(board.option("scans"), "preload");
    }
});

test("each credited scan has three complete, correctly encoded 1K mip chains", () =>
{
    const ledger = readFileSync("docs/SCANS.md", "utf8");
    const page = readFileSync("index.html", "utf8");
    for (const [role, url] of Object.entries(sources))
    {
        assert.ok(ledger.includes(url) && page.includes(url), url);
        for (const kind of ["colour", "normal", "surface"])
        {
            const path = `public/scans/${role}-${kind}.ktx2`;
            const file = read(readFileSync(path));
            assert.equal(file.pixelWidth, 1024, path);
            assert.equal(file.pixelHeight, 1024, path);
            assert.equal(file.levels.length, 11, path);
            assert.ok(file.levels.every(level => level.levelData.length > 0), path);
            const [format] = file.dataFormatDescriptor;
            assert.equal(format.colorModel, kind === "colour" ? KHR_DF_MODEL_ETC1S : KHR_DF_MODEL_UASTC, path);
            assert.equal(format.transferFunction, kind === "colour" ? KHR_DF_TRANSFER_SRGB : KHR_DF_TRANSFER_LINEAR, path);
        }
    }
});

test("a failed preload releases all successful uploads and the worker pool", async () =>
{
    let uploaded = 0;
    let disposed = 0;
    let closed = false;
    const loader = {
        async loadAsync(path)
        {
            if (path.endsWith("pine-normal.ktx2")) {throw new Error("Missing file");}
            return { mipmaps: [], dispose() {disposed++;} };
        },
        dispose() {closed = true;},
    };
    await assert.rejects(loadScans(loader, () => {uploaded++;}, performance.now()), /preload/);
    assert.equal(uploaded, 20);
    assert.equal(disposed, uploaded);
    assert.ok(closed);
});
