import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { KHR_DF_MODEL_ETC1S, KHR_DF_MODEL_UASTC, KHR_DF_TRANSFER_LINEAR, KHR_DF_TRANSFER_SRGB, read } from "three/addons/libs/ktx-parse.module.js";
import { color, float, vec3 } from "three/tsl";
import { CompressedTexture, MeshStandardNodeMaterial, Scene } from "three/webgpu";

import { createBoard, fxSearch, presetNames, readFx } from "../src/fx.ts";
import { loadScans, sources } from "../src/scans.ts";
import { groundTechniques, needsScans, techniques } from "../src/techniques.ts";
import { tilingLayer } from "../src/tiling.ts";

test("the scan library stays opt-in on both backends across presets", () =>
{
    for (const backend of ["webgpu", "webgl"])
    {
        for (const preset of ["", ...presetNames])
        {
            const board = createBoard(techniques, readFx(techniques, `?preset=${preset}`), backend);
            assert.equal(board.option("scans"), "procedural");
            assert.equal(board.option("tiling"), "procedural");
            assert.equal(needsScans(board.choice()), false);
            assert.equal(board.set("scans", "preload"), true);
        }
        const board = createBoard(techniques, readFx(techniques, "?fx=scans:preload"), backend);
        assert.equal(board.option("scans"), "preload");
        assert.equal(needsScans(board.choice()), true);
    }
});

test("either scan tiling loads once, compares live and keeps the chosen address", () =>
{
    for (const backend of ["webgpu", "webgl"])
    {
        for (const [mode, cheaper] of [["plain", "procedural"], ["stochastic", "plain"]])
        {
            const cold = createBoard(groundTechniques(false), readFx(techniques, ""), backend);
            assert.equal(cold.set("tiling", mode), true);
            const search = fxSearch(techniques, "?view=verge", cold.choice());
            const choice = readFx(techniques, search);
            assert.ok(needsScans(choice));
            const live = createBoard(groundTechniques(true), choice, backend);
            assert.equal(live.hold("tiling"), true);
            assert.equal(live.option("tiling"), cheaper);
            assert.equal(fxSearch(techniques, search, live.choice()), search);
            live.release();
            assert.equal(live.option("tiling"), mode);
            assert.equal(live.set("tiling", "procedural"), false);
            assert.equal(fxSearch(techniques, search, live.choice()), "?view=verge");
            assert.equal(live.set("tiling", mode), false);
        }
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

test("the tiling layer swaps all three ground channels and restores the original nodes", () =>
{
    const fx = createBoard(groundTechniques(true), readFx(techniques, "?fx=tiling:stochastic"), "webgpu");
    const material = new MeshStandardNodeMaterial();
    material.colorNode = vec3(0.5);
    material.roughnessNode = float(0.7);
    material.normalNode = vec3(0, 1, 0);
    const channels = () => [material.colorNode, material.roughnessNode, material.normalNode];
    const original = channels();
    const scan = () => ({ colour: new CompressedTexture(), normal: new CompressedTexture(), surface: new CompressedTexture() });
    const scans = { gravel: scan(), litter: scan(), moss: scan() };
    const palette = { swatch: () => color(0x66523d) };
    tilingLayer.add({ scene: new Scene(), ground: { material, roadCover: float(0.5) }, scans, terrain: { seed: 1 }, fx, palette });
    const stochastic = channels();
    fx.hold("tiling");
    const plain = channels();
    fx.release();
    channels().forEach((node, i) =>
    {
        assert.equal(node, stochastic[i]);
        assert.notEqual(node, plain[i]);
        assert.notEqual(plain[i], original[i]);
    });
    fx.set("tiling", "procedural");
    channels().forEach((node, i) => assert.equal(node, original[i]));
});
