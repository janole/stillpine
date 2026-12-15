import assert from "node:assert/strict";
import { test } from "node:test";

import { requestedBackend, startFailureMessage } from "../src/backend.ts";

// The page asks for WebGPU with automatic fallback unless `?renderer=webgl` forces WebGL 2, and
// explains what it tried when neither starts.

test("only ?renderer=webgl forces the fallback", () =>
{
    assert.equal(requestedBackend(""), "auto");
    assert.equal(requestedBackend("?renderer=webgl"), "webgl");
    assert.equal(requestedBackend("?seed=3&renderer=webgl"), "webgl");
    assert.equal(requestedBackend("?renderer=webgpu"), "auto");
    assert.equal(requestedBackend("?renderer=WEBGL"), "auto");
});

test("the start failure names what was tried and why it failed", () =>
{
    const auto = startFailureMessage("auto", new Error("no adapter"));
    assert.match(auto, /neither WebGPU nor the WebGL 2 fallback/);
    assert.match(auto, /\(no adapter\)$/);
    const forced = startFailureMessage("webgl", "context lost");
    assert.match(forced, /forced by \?renderer=webgl/);
    assert.match(forced, /\(context lost\)$/);
});
