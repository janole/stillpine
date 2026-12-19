import assert from "node:assert/strict";
import { test } from "node:test";

import { Color } from "three/webgpu";

import { createBoard, readFx } from "../src/fx.ts";
import { createPalette } from "../src/palette.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { techniques } from "../src/techniques.ts";

test("forest links preserve the view and palette, omitting neutral controls", () =>
{
    const base = "?view=grove&pause&fx=palette:001";
    const link = base + "&warmth=-25&greens=65";
    const settings = readSettings(link);
    assert.deepEqual(settings.forest, { warmth: -25, greens: 65 });
    assert.equal(viewSearch(link, settings), link);
    settings.forest = readSettings("?warmth=101&greens=bad").forest;
    assert.equal(viewSearch(link, settings), base);
});

test("live gains start from each palette and reset exactly after repeated edits", () =>
{
    const board = createBoard(techniques, readFx(techniques, ""), "webgpu");
    const neutral = { warmth: 0, greens: 0 };
    const palette = createPalette(board, neutral);
    const litter = palette.swatch("litter", 0x453526, 0x40342c).value;
    const pine = new Color();
    const leaf = new Color();
    const base = new Color(0.58, 0.62, 1.65);
    palette.tint(pine, "pine", new Color(), base);
    palette.tint(leaf, "birch", new Color(), base);
    const brown = new Color(0x40342c);
    assert.deepEqual(litter, brown);
    palette.set({ warmth: 100, greens: 0 });
    assert.deepEqual(pine, base);
    assert.ok(litter.r > brown.r && litter.b < brown.b);
    const warmer = litter.clone();
    const lively = { warmth: 100, greens: 100 };
    palette.set(lively);
    assert.deepEqual(litter, warmer);
    assert.ok(leaf.g > pine.g && pine.g > base.g);
    const bright = leaf.clone();
    board.set("palette", "001");
    palette.set(neutral);
    assert.deepEqual(leaf, new Color());
    assert.deepEqual(litter, new Color(0x453526));
    palette.set(lively);
    board.set("palette", "duff");
    assert.deepEqual(leaf, bright);
    palette.set(neutral);
    assert.deepEqual(leaf, base);
    assert.deepEqual(litter, brown);
});

test("season links keep seed, pose, clock, quality and slider edits together", () =>
{
    const base = "?seed=42&view=shore&t=8&pause&preset=low";
    for (const season of ["spring", "summer", "autumn", "winter"])
    {
        const link = base + "&season=" + season + "&warmth=30&greens=-40";
        const settings = readSettings(link);
        assert.deepEqual(settings.forest, { season, warmth: 30, greens: -40 });
        assert.equal(viewSearch(base, settings), link);
    }
    const invalid = base + "&season=unknown";
    assert.equal(viewSearch(invalid, readSettings(invalid)), base);
});

test("seasons tint each group before slider edits and restore both palettes exactly", () =>
{
    const board = createBoard(techniques, readFx(techniques, ""), "webgl");
    const neutral = readSettings("").forest;
    const palette = createPalette(board, neutral);
    const groups = ["birch", "pine", "bilberry", "grass", "moss", "litter", "reeds", "aquatic"];
    const colours = groups.map(group => palette.swatch(group, 0x777777, 0x888888).value);
    for (const option of ["duff", "001"])
    {
        board.set("palette", option);
        const base = colours.map(colour => colour.clone());
        palette.set({ warmth: 50, greens: 70 });
        const adjusted = colours.map(colour => colour.clone());
        for (const season of ["spring", "summer", "autumn", "winter"])
        {
            palette.set({ ...neutral, season });
            const seasonal = colours.map(colour => colour.clone());
            seasonal.forEach((colour, i) => assert.notDeepEqual(colour, base[i], groups[i]));
            const [birch, pine, bilberry] = seasonal;
            if (season === "autumn")
            {
                assert.ok(birch.r > birch.g && bilberry.r > bilberry.g);
                assert.ok(pine.r < birch.r);
            }
            palette.set({ warmth: 50, greens: 70, season });
            colours.forEach((colour, i) =>
            {
                for (const channel of ["r", "g", "b"])
                {
                    const gain = adjusted[i][channel] / base[i][channel];
                    assert.ok(Math.abs(colour[channel] - seasonal[i][channel] * gain) < 1e-12);
                }
            });
        }
        palette.set(neutral);
        assert.deepEqual(colours, base);
    }
});
