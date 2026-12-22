import assert from "node:assert/strict";
import { test } from "node:test";

import { Box3, Raycaster, Triangle, Vector3 } from "three/webgpu";

import { wagon } from "../src/car.ts";
import { defaultFov } from "../src/settings.ts";
import { createWagon } from "../src/wagon.ts";

const { body, wheel } = createWagon(1, false);

test("tyre and lugs fit the cylinder used for contacts", () =>
{
    const points = wheel.geometry.getAttribute("position");
    let radius = 0;
    let half = 0;
    for (let i = 0; i < points.count; i++)
    {
        radius = Math.max(radius, Math.hypot(points.getY(i), points.getZ(i)));
        half = Math.max(half, Math.abs(points.getX(i)));
    }
    assert.ok(Math.abs(radius - wagon.radius) < 0.003, String(radius));
    assert.ok(Math.abs(half - wagon.tyreWidth / 2) < 0.001, String(half));
});

test("the shell clears all four tyres through full travel and steering lock", () =>
{
    // Enclose the rolling cylinder in thin slabs swept vertically through all
    // spring lengths. Test triangles in the steered wheel's coordinate frame.
    const { radius, tyreWidth, track, wheelbase, axleMidpoint, lock, minLength, maxLength } = wagon;
    const slabs = [];
    // Half the angular increment moves the outermost point by < 4 mm.
    const margin = 0.005;
    for (let i = -16; i < 16; i++)
    {
        const z = i * radius / 16;
        const end = (i + 1) * radius / 16;
        const h = Math.sqrt(radius ** 2 - Math.min(z ** 2, end ** 2));
        slabs.push(new Box3(new Vector3(-tyreWidth / 2, -maxLength - h, z), new Vector3(tyreWidth / 2, -minLength + h, end)).expandByScalar(margin));
    }
    const reach = Math.hypot(radius, tyreWidth / 2) + margin;
    const half = tyreWidth / 2 + margin;
    const vertices = body.children[0].geometry.getAttribute("position");
    const triangle = new Triangle();
    const up = new Vector3(0, 1, 0);
    const bounds = new Box3();
    for (const axle of [-1, 1])
    {
        for (const side of [-1, 1])
        {
            const origin = new Vector3(side * track / 2, 0, axleMidpoint + axle * wheelbase / 2);
            for (let i = 0; i < vertices.count; i += 3)
            {
                triangle.setFromAttributeAndIndices(vertices, i, i + 1, i + 2);
                const corners = [triangle.a, triangle.b, triangle.c];
                bounds.setFromPoints(corners);
                if (bounds.min.y > radius - minLength + margin || bounds.max.y < -radius - maxLength - margin) {continue;}
                if (bounds.min.z > origin.z + reach || bounds.max.z < origin.z - reach) {continue;}
                const steps = axle < 0 ? 32 : 0;
                for (let j = -steps; j <= steps; j++)
                {
                    const steer = j * lock / 32;
                    triangle.setFromAttributeAndIndices(vertices, i, i + 1, i + 2);
                    for (const point of corners) {point.sub(origin).applyAxisAngle(up, -steer);}
                    bounds.setFromPoints(corners);
                    if (bounds.min.x > half || bounds.max.x < -half) {continue;}
                    if (slabs.some(slab => slab.intersectsTriangle(triangle)))
                    {
                        assert.fail(JSON.stringify({ origin, steer, triangle }));
                    }
                }
            }
        }
    }
});

test("the driver's sightlines and instruments follow steering, a shift and reset", t =>
{
    // Record the lettering without needing a browser or rasterising the dial textures.
    const labels = [];
    const pen = {
        save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, arc() {}, fill() {}, fillRect() {},
        fillText(text) {labels.push(text);},
    };
    globalThis.document = { createElement: () => ({ getContext: () => pen }) };
    t.after(() => { delete globalThis.document; });
    let refreshes = 0;
    const map = { canvas: { width: 512, height: 336 }, refresh: () => ++refreshes === 1 };
    const model = createWagon(1, true, map);
    const screen = model.body.getObjectByName("Map");
    const tach = model.body.getObjectByName("Tachometer");
    const speed = model.body.getObjectByName("Speedometer");
    const steering = model.body.getObjectByName("Steering wheel");
    const gear = model.body.getObjectByName("Gear");
    const eye = new Vector3(...wagon.eye);
    const firstHit = direction => new Raycaster(eye, direction.normalize()).intersectObject(model.body)[0]?.object;
    const visible = part => firstHit(part.getWorldPosition(new Vector3()).sub(eye)) === part;
    const drive = (steer, rpm, speed, gear) =>
    {
        model.update({ wheels: [{ steer }], rpm, speed, gear });
        model.body.updateMatrixWorld();
    };
    drive(0, 3000, 60 / 3.6, 1);
    assert.ok(visible(tach) && visible(speed) && visible(gear));
    // The full map fits at 16:9 from the seat, or at 4:3 with the wider lens.
    const half = Math.tan(defaultFov.cockpitFov * Math.PI / 360);
    const wide = Math.tan(75 * Math.PI / 360);
    for (const u of [-0.5, 0, 0.5])
    {
        for (const v of [-0.5, 0, 0.5])
        {
            const { width, height } = screen.geometry.parameters;
            const direction = new Vector3(u * width * 0.99, v * height * 0.99, 0).applyMatrix4(screen.matrixWorld).sub(eye);
            assert.equal(firstHit(direction.clone())?.name, "Map", `${u} ${v}`);
            direction.applyAxisAngle(new Vector3(1, 0, 0), 0.06);
            assert.ok(direction.x / -direction.z < Math.min(half * 16 / 9, wide * 4 / 3) && -direction.y / -direction.z < half);
        }
    }
    // The full pitch correction still looks through the windscreen. Roll
    // turns about the sightline and the eye never leaves the seat.
    for (const pitch of [-0.095, -0.06, -0.025])
    {
        assert.equal(firstHit(new Vector3(0, Math.tan(pitch), -1)), undefined);
    }
    assert.equal(tach.rotation.z, 0);
    assert.ok(Math.abs(speed.rotation.z) < 1e-10);
    assert.equal(labels.at(-1), "1");
    const { version } = screen.material.map;
    const count = labels.length;
    drive(-wagon.lock, 6000, 40, 1);
    assert.equal(labels.length, count);
    assert.equal(refreshes, 2);
    assert.equal(screen.material.map.version, version);
    assert.equal(steering.rotation.z, -3 * Math.PI);
    assert.equal(tach.rotation.z, -2 * Math.PI / 3);
    assert.equal(speed.rotation.z, tach.rotation.z);
    drive(-0.102, 2044, 6.66, 2);
    assert.ok(visible(gear));
    assert.equal(labels.at(-1), "2");
    drive(0, 1000, 0, 0);
    assert.equal(steering.rotation.z, 0);
    assert.equal(speed.rotation.z, 2 * Math.PI / 3);
    assert.equal(labels.at(-1), "N");
});
