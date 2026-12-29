import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Vector3 } from "three/webgpu";

import { huskyFactory } from "../src/husky.ts";
import { createPaw } from "../src/husky-gait.ts";

const height = (x, z) => 0.08 * z - 0.06 * x;

test("stance holds all four paws on a banked bend at trot and gallop", () =>
{
    for (const fast of [0, 1])
    {
        for (let i = 0; i < 4; i++)
        {
            const paw = createPaw(i, height);
            const length = fast ? 2.4 : 1.4;
            let last;
            let contacts = 0;
            for (let j = 0; j < 300; j++)
            {
                const stride = j / 100;
                const yaw = stride * length / 4.3;
                const c = Math.cos(yaw);
                const s = Math.sin(yaw);
                const x = 4.3 * c;
                const z = -4.3 * s;
                const y = height(x, z);
                const foot = paw({ x, y, z, yaw }, stride, length, 1, fast);
                const px = x + c * foot.x + s * foot.z;
                const pz = z - s * foot.x + c * foot.z;
                if (!foot.planted) {last = undefined; continue;}
                assert.ok(Math.abs(height(px, pz) - (y + foot.y - 0.037)) < 1e-8);
                if (last) {assert.ok(Math.hypot(last.px - px, last.pz - pz) < 1e-8);}
                else {contacts++;}
                last = { px, pz };
            }
            assert.ok(contacts >= 3);
        }
    }
});

test("the shipping skin glances once, holds a pose, shares no bones and keeps the tug on the hip", async () =>
{
    const bytes = await readFile(new URL("../public/husky.glb", import.meta.url));
    const make = huskyFactory(await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ""));
    const dog = make(height);
    const other = make(height);
    const part = name => dog.group.getObjectByName(name);
    assert.notEqual(part("Hip"), other.group.getObjectByName("Hip"));
    assert.equal(part("Fleece").geometry, other.group.getObjectByName("Fleece").geometry);
    const place = { x: 4, y: height(4, 8), z: 8, yaw: 0.4 };
    dog.group.position.set(place.x, place.y, place.z);
    dog.group.rotation.y = place.yaw;
    const pose = (countdown, speed = 0, travelled = 0, tufts = true) =>
    {
        dog.move({ time: 1, speed, travelled, glance: 0, alert: 0, effort: speed / 8 }, place, countdown, tufts);
        dog.group.updateMatrixWorld();
        const knot = part("Hip").localToWorld(new Vector3(0, 0.049, 0.152));
        assert.ok(knot.distanceTo(dog.tug) < 1e-6);
        return part("Head").getWorldDirection(new Vector3()).z;
    };
    assert.ok(pose(3) > 0.8);
    assert.ok(pose(2) < -0.5);
    assert.ok(pose(0) > 0.8);
    pose(0, 8, 1.2);
    const matrices = () => part("Fleece").skeleton.bones.flatMap(bone => bone.matrixWorld.toArray());
    const held = matrices();
    assert.ok(held.every(Number.isFinite));
    pose(0, 8, 1.2, false);
    assert.equal(part("Tufts").visible, false);
    assert.deepEqual(matrices(), held);
    pose(0, 8, 1.7);
    assert.notDeepEqual(matrices(), held);
});
