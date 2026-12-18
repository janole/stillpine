import assert from "node:assert/strict";
import { test } from "node:test";
import { PerspectiveCamera, Vector3, WebGLCoordinateSystem, WebGPUCoordinateSystem } from "three/webgpu";

import { mirrorCamera } from "../src/renderer.ts";

for (const [backend, system, near] of [["WebGPU", WebGPUCoordinateSystem, 0], ["WebGL", WebGLCoordinateSystem, -1]])
{
    test(`${backend} mirror keeps the bank aligned and clips submerged points after turns and resize`, () =>
    {
        const eye = new PerspectiveCamera(75, 16 / 9, 0.05, 2000);
        const mirror = new PerspectiveCamera();
        const level = -3;
        eye.coordinateSystem = system;
        eye.position.set(6, level + 2, 8);
        for (const yaw of [0, 0.7, -2.5])
        {
            eye.rotation.set(-0.44, yaw, 0.1, "YXZ");
            eye.aspect = yaw === 0 ? 16 / 9 : 0.8;
            eye.updateProjectionMatrix();
            eye.updateMatrixWorld();
            mirrorCamera(eye, mirror, level);
            const bank = new Vector3(3, -2, -15).applyAxisAngle(new Vector3(0, 1, 0), yaw).add(eye.position);
            const direct = bank.clone().project(eye);
            const reflected = bank.clone().project(mirror);
            assert.ok(Math.abs(reflected.x * eye.zoom / mirror.zoom - direct.x) < 1e-8);
            assert.ok(Math.abs(reflected.y * eye.zoom / mirror.zoom + direct.y) < 1e-8);
            assert.ok(Math.abs(reflected.z - near) < 1e-8);
            assert.ok(bank.clone().setY(level - 0.01).project(mirror).z < near);
            assert.ok(bank.clone().setY(level + 0.01).project(mirror).z > near);
        }
    });
}
