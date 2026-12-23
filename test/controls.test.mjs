import assert from "node:assert/strict";
import { test } from "node:test";

import { attachControls } from "../src/controls.ts";
import { released } from "../src/vehicle.ts";

test("one recovery per R gesture, with fresh pedal presses required afterwards", t =>
{
    t.mock.timers.enable({ apis: ["setTimeout"] });
    globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
    globalThis.document = new EventTarget();
    globalThis.HTMLElement = class {};
    t.after(() =>
    {
        delete globalThis.window;
        delete globalThis.document;
        delete globalThis.HTMLElement;
    });
    let wagon = true;
    const resets = [];
    const controls = attachControls(new EventTarget(), road =>
    {
        resets.push(road);
        controls.release();
    }, () => {}, () => {}, () => wagon);
    const key = (code, down = true, repeat = false) =>
    {
        window.dispatchEvent(Object.assign(new Event(down ? "keydown" : "keyup"), { code, repeat }));
    };
    key("KeyW");
    key("ArrowLeft");
    key("Space");
    key("KeyR");
    t.mock.timers.tick(500);
    assert.deepEqual(resets, []);
    key("KeyR", false);
    key("KeyW", true, true);
    assert.deepEqual(controls.drive(), released);
    key("KeyW", false);
    key("KeyW");
    assert.equal(controls.drive().throttle, 1);

    key("KeyR");
    t.mock.timers.tick(750);
    assert.deepEqual(resets, [false, true]);
    assert.deepEqual(controls.drive(), released);
    key("KeyR", true, true);
    t.mock.timers.tick(1000);
    key("KeyR", false);
    assert.deepEqual(resets, [false, true]);

    key("KeyR");
    window.dispatchEvent(new Event("blur"));
    t.mock.timers.tick(1000);
    key("KeyR", false);
    assert.deepEqual(resets, [false, true]);
    wagon = false;
    key("KeyR");
    assert.deepEqual(resets, [false, true, false]);
});

test("Escape asks for the menu once and is not a held key", t =>
{
    globalThis.window = new EventTarget();
    globalThis.document = new EventTarget();
    globalThis.HTMLElement = class {};
    t.after(() =>
    {
        delete globalThis.window;
        delete globalThis.document;
        delete globalThis.HTMLElement;
    });
    const asked = [];
    const controls = attachControls(new EventTarget(), () => {}, () => {}, key => asked.push(key), () => false);
    const press = repeat => Object.assign(new Event("keydown", { cancelable: true }), { code: "Escape", repeat });
    const first = press(false);
    window.dispatchEvent(first);
    window.dispatchEvent(press(true));
    assert.deepEqual(asked, ["Escape"]);
    assert.ok(first.defaultPrevented, "the same press would close the menu it opened");
    assert.deepEqual(controls.drive(), released);
});
