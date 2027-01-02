import assert from "node:assert/strict";
import { test } from "node:test";

import { Box3, Vector3 } from "three/webgpu";

import { quad } from "../src/car.ts";
import { createQuad } from "../src/quad.ts";
import { hangs } from "../src/quad-gear.ts";
import { clearsTyres } from "./tyre-clearance.mjs";

const { body, wheel, update } = createQuad();
const shell = body.getObjectByName("Quad");
const meshes = [];
body.traverse(object => { if (object.isMesh) {meshes.push(object);} });

test("the quad's body clears all four tyres through full travel and steering lock", () => { clearsTyres(quad, shell); });

test("its tyres end on the cylinder used for contacts", () =>
{
    const at = wheel().geometry.getAttribute("position");
    let [radius, half] = [0, 0];
    for (let i = 0; i < at.count; i++)
    {
        radius = Math.max(radius, Math.hypot(at.getY(i), at.getZ(i)));
        half = Math.max(half, Math.abs(at.getX(i)));
    }
    assert.ok(Math.abs(radius - quad.radius) < 0.003, String(radius));
    assert.ok(Math.abs(half - quad.tyreWidth / 2) < 0.006, String(half));
});

test("bodywork stays within the tyres and every corner has a place, a direction and its share of sky", () =>
{
    const { min, max } = new Box3().setFromBufferAttribute(shell.geometry.getAttribute("position"));
    assert.ok(-min.x <= quad.width / 2 && max.x <= quad.width / 2, `${min.x} ${max.x}`);
    assert.ok(min.z > -quad.length / 2 - 0.05 && max.z < quad.length / 2 + 0.05, `${min.z} ${max.z}`);
    assert.ok(min.y > -quad.height / 2, String(min.y));
    for (const { geometry } of [...meshes, wheel()])
    {
        for (const name of ["position", "normal"]) {assert.ok(geometry.getAttribute(name).array.every(Number.isFinite));}
        assert.ok(geometry.getAttribute("open").array.every(open => open >= 0 && open <= 1));
    }
});

test("the front arms reach the wheels at both ends of their travel", () =>
{
    const { track, wheelbase, minLength, maxLength } = quad;
    for (const length of [minLength, maxLength])
    {
        const wheels = [-1, 1].flatMap(end => [-1, 1].map(side => ({ centre: new Vector3(side * track / 2, -length, end * wheelbase / 2), steer: 0.3, spin: 1 })));
        update({ wheels });
        body.updateMatrixWorld(true);
        const arms = meshes.filter(({ name }) => name === "Lower arm");
        for (const { x, y, z } of wheels.slice(0, 2).map(({ centre }) => centre))
        {
            const ball = new Vector3(Math.sign(x) * hangs.carrier, y + hangs.lowerBall, z);
            const gap = Math.min(...arms.map(arm => new Box3().setFromObject(arm, true).distanceToPoint(ball)));
            assert.ok(gap < 1e-6, `${length} ${gap}`);
        }
        for (const { matrixWorld } of meshes) {assert.ok(matrixWorld.elements.every(Number.isFinite));}
    }
});
