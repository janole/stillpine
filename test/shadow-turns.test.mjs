import assert from "node:assert/strict";
import { test } from "node:test";

import { vec3 } from "three/tsl";
import { DoubleSide, PerspectiveCamera } from "three/webgpu";

import { daylights } from "../src/daylight.ts";
import { leafMaterial } from "../src/foliage.ts";
import { takingTurns } from "../src/shadows.ts";

// What keeps the low sun affordable: far shadow maps that take turns, and crowns drawn once.

const maps = [0, 1, 2];

test("a steady drive draws the nearest map every frame and the others in turn", () =>
{
    const camera = new PerspectiveCamera();
    const turns = takingTurns();
    assert.deepEqual(maps.filter(turns(camera, "sun")), maps);
    const drawn = [1, 2, 3, 4].map(() =>
    {
        camera.position.z -= 0.25;
        return maps.filter(turns(camera, "sun"));
    });
    assert.deepEqual(drawn[0], drawn[2]);
    assert.deepEqual(drawn[1], drawn[3]);
    assert.deepEqual(drawn.slice(0, 2).sort((a, b) => a[1] - b[1]), [[0, 1], [0, 2]]);
});

test("a jump, a quick turn and another sun draw every map at once", () =>
{
    const camera = new PerspectiveCamera();
    const turns = takingTurns();
    turns(camera, "sun");
    camera.position.x += 5;
    assert.deepEqual(maps.filter(turns(camera, "sun")), maps);
    camera.rotation.y += 0.1;
    assert.deepEqual(maps.filter(turns(camera, "sun")), maps);
    assert.deepEqual(maps.filter(turns(camera, "cloud")), maps);
    assert.equal(maps.filter(turns(camera, "cloud")).length, 2);
});

test("three.js draws sunlit leaves once, with everything opaque", () =>
{
    const { sun, leaves } = daylights.morning;
    const material = leafMaterial({ side: DoubleSide }, { ...leaves, lean: vec3(...sun.direction).mul(leaves.lean) });
    assert.equal(material.transparent, false);
    // three.js draws a material with any of these twice, and again in every shadow map.
    for (const name of ["transmission", "transmissionNode", "backdropNode"]) {assert.ok(!material[name], name);}
});
