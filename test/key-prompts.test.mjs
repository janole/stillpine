import assert from "node:assert/strict";
import { test } from "node:test";

import { createPrompts, keyRows } from "../src/key-prompts.ts";

const walking = { near: false, driving: false, scripted: false, mode: "full", step: 0.1 };
/** Steps for some seconds and returns what shows at the end. */
const run = (prompts, seconds, changes = {}) =>
{
    let shown;
    for (let i = 0; i < Math.round(seconds * 10); i++) {shown = prompts.step({ ...walking, ...changes });}
    return shown;
};

test("the walking list shows at the start, then nothing until the vehicle is near", () =>
{
    const prompts = createPrompts();
    assert.equal(run(prompts, 8), "list");
    assert.equal(run(prompts, 2), undefined);
    assert.equal(run(prompts, 1, { near: true }), "enter");
    assert.equal(run(prompts, 1), undefined);
    assert.equal(run(createPrompts(), 1, { near: true }), "enter", "coming near ends the opening list");
});

test("the main driving keys show for a few seconds after each time getting in", () =>
{
    const prompts = createPrompts();
    for (let i = 0; i < 2; i++)
    {
        assert.equal(run(prompts, 5, { driving: true }), "entry");
        assert.equal(run(prompts, 2, { driving: true }), undefined);
        assert.equal(run(prompts, 1, { near: true }), "enter");
    }
});

test("K brings up the list, puts it away, and getting in or out ends it", () =>
{
    const prompts = createPrompts();
    run(prompts, 1);
    prompts.toggle();
    assert.equal(run(prompts, 1), undefined, "it also puts the opening list away");
    prompts.toggle();
    assert.equal(run(prompts, 60), "list");
    assert.equal(run(prompts, 1, { driving: true }), "entry");
    prompts.toggle();
    assert.equal(run(prompts, 60, { driving: true }), "list");
    prompts.toggle();
    assert.equal(run(prompts, 1, { driving: true }), undefined);
});

test("without the HUD or in a scripted run only a list asked for shows", () =>
{
    for (const changes of [{ mode: "off" }, { scripted: true }])
    {
        const prompts = createPrompts();
        assert.equal(run(prompts, 1, changes), undefined);
        assert.equal(run(prompts, 1, { ...changes, near: true }), undefined);
        assert.equal(run(prompts, 1, { ...changes, driving: true }), undefined);
        prompts.toggle();
        assert.equal(run(prompts, 1, { ...changes, driving: true }), "list");
    }
    const minimal = createPrompts();
    assert.equal(run(minimal, 1, { mode: "minimal" }), undefined);
    assert.equal(run(minimal, 1, { mode: "minimal", near: true }), "enter");
});

test("the lists name only keys that do something on the page", () =>
{
    const actions = rows => rows.map(([action]) => action);
    const plain = keyRows({ offroad: false, map: false, hud: false, axe: false });
    assert.ok(!actions(plain.walking).some(action => action.startsWith("Get in")));
    assert.ok(!actions(plain.walking).some(action => action.startsWith("Swing")));
    assert.ok(!actions(plain.driving).includes("Map"));
    assert.ok(!actions(plain.anytime).includes("More or less HUD"));
    const full = keyRows({ vehicle: "4×4", offroad: true, map: true, hud: true, axe: true });
    assert.ok(actions(full.walking).includes("Get in the 4×4, beside it"));
    assert.ok(actions(full.walking).some(action => action.startsWith("Swing the axe")));
    assert.ok(actions(full.driving).includes("Map"));
    const ridden = keyRows({ vehicle: "quad bike", astride: true, offroad: true, map: true, hud: true, axe: false });
    assert.ok(actions(ridden.walking).includes("Get on the quad bike, beside it"));
    assert.ok(actions(ridden.driving).includes("Get off") && !actions(ridden.driving).includes("Get out"));
});
