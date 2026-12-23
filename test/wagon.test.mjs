import assert from "node:assert/strict";
import { test } from "node:test";

import { Box3, DoubleSide, Mesh, MeshBasicNodeMaterial, Raycaster, Scene, Triangle, Vector3 } from "three/webgpu";

import { wagon } from "../src/car.ts";
import { createConditions } from "../src/conditions.ts";
import { defaultFov, readSettings } from "../src/settings.ts";
import { createVehicleLayer } from "../src/vehicle-layer.ts";
import { createWagon } from "../src/wagon.ts";
import { wagonPanels } from "../src/wagon-body.ts";

const { body, wheel } = createWagon(1, false);
const sculpted = createWagon(1, false, undefined, { sculpted: true }).body;
const { bonnet, quarters } = wagonPanels();
const axles = [-1, 1].map(end => wagon.axleMidpoint + end * wagon.wheelbase / 2);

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

for (const [name, shell] of [["plain", body], ["sculpted", sculpted]])
{
    test(`the ${name} shell clears all four tyres through full travel and steering lock`, () => clearsTyres(shell));
}

function clearsTyres(shell)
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
    const vertices = shell.children[0].geometry.getAttribute("position");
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
}

test("the sculpted panels keep the wagon's outline and the view over the bonnet", () =>
{
    const size = shell => new Box3().setFromBufferAttribute(shell.children[0].geometry.getAttribute("position"));
    assert.deepEqual(size(sculpted), size(body));
    const positions = Array.from(sculpted.children[0].geometry.getAttribute("position").array);
    assert.ok(positions.every(Number.isFinite));
    const skins = [bonnet, ...quarters.map(({ wing }) => wing)].map(({ skin }) => new Mesh(skin));
    for (const { geometry } of skins)
    {
        const box = new Box3().setFromBufferAttribute(geometry.getAttribute("position"));
        assert.ok(box.min.x >= -wagon.width / 2 && box.max.x <= wagon.width / 2 && box.min.z >= -wagon.length / 2);
    }
    // Look forward and down across the bonnet. The curved one must never hide more road.
    const eye = new Vector3(...wagon.eye);
    const blocked = (panels, x, y) => new Raycaster(eye, new Vector3(x, y, -2.8).sub(eye).normalize(), 0.7, 2.6).intersectObjects(panels).length > 0;
    const plain = [body.children[0]];
    for (let x = -0.95; x <= 0.8; x += 0.05)
    {
        for (let y = -0.8; y <= 0.1; y += 0.01)
        {
            if (!blocked(plain, x, y)) {assert.ok(!blocked(skins, x, y), `${x} ${y}`);}
        }
    }
});

test("the sculpted front hides next to no verge or road beside and beyond it", () =>
{
    // Find the steepest clear look downwards per heading, in degrees left of straight ahead. The whole
    // shell counts, so the wing beside the pillar and the raised latch are included.
    const eye = new Vector3(...wagon.eye);
    const horizon = (shell, heading) =>
    {
        const clear = degrees =>
        {
            const pitch = degrees * Math.PI / 180;
            const direction = new Vector3(-Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), -Math.cos(heading) * Math.cos(pitch));
            return new Raycaster(eye, direction).intersectObject(shell.children[0]).length === 0;
        };
        let high = -30;
        while (high < 5 && !clear(high)) {high++;}
        let low = high - 1;
        for (let i = 0; i < 7; i++)
        {
            const middle = (low + high) / 2;
            if (clear(middle)) {high = middle;}
            else {low = middle;}
        }
        return high;
    };
    // The wing's top edge comes into view in a sliver beside the driver's pillar, so sample that finely.
    const beside = Array.from({ length: 10 }, (_, i) => 16.89 + i * 0.1);
    for (const degrees of [...Array.from({ length: 91 }, (_, i) => i - 30), ...beside])
    {
        // The pillar itself fills these headings.
        if (degrees > 20 && degrees < 32) {continue;}
        const heading = degrees * Math.PI / 180;
        const lost = horizon(sculpted, heading) - horizon(body, heading);
        // Accepted change: 0.02°, or 0.18° in the sliver. A 0.001° sweep peaks there at 0.171°, 17.389° left.
        assert.ok(lost <= (degrees > 16.8 && degrees < 17.8 ? 0.18 : 0.02), `${degrees}° left loses ${lost}°`);
    }
});

for (const [side, name] of [[-1, "driver's"], [1, "passenger's"]])
{
    test(`dark backing closes every joint on the ${name} side`, () => closesJoints(side));
}

function closesJoints(side)
{
    const shell = sculpted.children[0];
    const first = (from, direction) => new Raycaster(new Vector3(...from), new Vector3(...direction)).intersectObject(shell)[0]?.point;
    const depth = (y, z) => side * (first([side * 1.6, y, z], [-side, 0, 0])?.x ?? 0);
    // Down through the joint behind the nose, out to the side of the car.
    for (let x = 0.8; x <= 1.0525; x += 0.0025)
    {
        for (const z of [-2.224, -2.2185, -2.2175, -2.217])
        {
            assert.ok(first([side * x, 1, z], [0, -1, 0])?.y > 0, `nose ${x} ${z}`);
        }
    }
    // Down along the shut line between the bonnet and the wing, up to the windscreen.
    for (let z = -2.262; z <= -1.01; z += 0.004)
    {
        assert.ok(first([side * 0.803, 1, z], [0, -1, 0])?.y > 0, `shut line ${z}`);
    }
    // Inwards through the joints at the nose, both ends of the doors and the rear corner.
    for (let y = -0.55; y <= 0.158; y += 0.004)
    {
        for (const [joint, z] of [["front door", -1.1275], ["rear door", 1.0265], ["corner", 2.1055], ["corner post", 2.113]])
        {
            assert.ok(depth(y, z) > 0.95, `${joint} ${y}`);
        }
        // The bumper takes over below the nose.
        if (y > -0.44 && y < 0.05) {assert.ok(depth(y, -2.2185) > 0.95, `nose side ${y}`);}
    }
    // Outwards from the wheel's middle, the liner must take over before the panel's lip ends.
    for (const [i, hub] of axles.entries())
    {
        const { wing, liner } = quarters[i * 2 + (side + 1) / 2];
        const arch = [wing.skin, wing.recess, liner].map(geometry => new Mesh(geometry, new MeshBasicNodeMaterial({ side: DoubleSide })));
        for (let x = 0.6; x <= 1.055; x += 0.0025)
        {
            for (let degrees = 0; degrees <= 180; degrees += 3)
            {
                const angle = degrees * Math.PI / 180;
                const ray = new Raycaster(new Vector3(side * x, -0.29, hub), new Vector3(0, Math.sin(angle), Math.cos(angle)), 0, 0.72);
                assert.ok(ray.intersectObjects(arch).length > 0, `arch ${hub} ${x} ${degrees}°`);
            }
        }
    }
}

test("the 4×4 comes with curved bodywork and coated paint unless the address leaves them out", async () =>
{
    const vertices = shell => shell.children[0].geometry.getAttribute("position").count;
    for (const [off, shell, coated] of [["", sculpted, true], [",bodywork", body, true], [",paint", sculpted, false], [",bodywork,paint", body, false]])
    {
        const scene = new Scene();
        const conditions = createConditions("morning", () => ({}));
        const layer = await createVehicleLayer("offroad", readSettings(`?off=cockpit,telemetry${off}`), false);
        layer.add({ scene, conditions });
        // The four hubs come first.
        const drawn = scene.children[0].children.at(-1);
        assert.equal(vertices(drawn), vertices(shell), off);
        assert.equal(drawn.children[0].material.isMeshPhysicalNodeMaterial === true, coated, off);
    }
});

test("the paint changes the material alone", () =>
{
    const [plain, coated] = [body, createWagon(1, false, undefined, { coated: true }).body].map(({ children }) => children[0]);
    assert.ok(coated.material.isMeshPhysicalNodeMaterial && !plain.material.isMeshPhysicalNodeMaterial);
    assert.deepEqual(coated.geometry.getAttribute("position").array, plain.geometry.getAttribute("position").array);
});

test("each sculpted panel closes on itself with outward normals", () =>
{
    for (const { skin, recess } of [bonnet, ...quarters.map(({ wing }) => wing)])
    {
        const points = skin.getAttribute("position");
        const normals = skin.getAttribute("normal");
        const corner = (source, i) => new Vector3().fromBufferAttribute(source, i);
        const open = new Map();
        for (const { index } of [skin, recess])
        {
            for (let i = 0; i < index.count; i += 3)
            {
                const [a, b, c] = [0, 1, 2].map(j => index.getX(i + j));
                const face = new Triangle(corner(points, a), corner(points, b), corner(points, c));
                assert.ok(face.getNormal(new Vector3()).dot(corner(normals, a)) > 0);
                for (const [from, to] of [[a, b], [b, c], [c, a]])
                {
                    if (!open.delete(`${to},${from}`)) {open.set(`${from},${to}`, from);}
                }
            }
        }
        // Only the hidden inner end of the flange stays open: one loop, each vertex left once.
        assert.equal(new Set(open.values()).size, open.size);
        const [first] = open.keys();
        const next = new Map([...open.keys()].map(edge => edge.split(",")));
        let at = first.split(",")[0];
        let length = 0;
        do {at = next.get(at); length++;} while (at !== first.split(",")[0] && length <= open.size);
        assert.equal(length, open.size);
    }
});

test("each wheel liner faces its tyre", () =>
{
    for (const [i, { liner }] of quarters.entries())
    {
        const hub = new Vector3(i % 2 === 0 ? -0.8 : 0.8, -0.3, axles[Math.floor(i / 2)]);
        const corner = i => new Vector3().fromBufferAttribute(liner.getAttribute("position"), liner.index.getX(i));
        for (let i = 0; i < liner.index.count; i += 3)
        {
            const face = new Triangle(corner(i), corner(i + 1), corner(i + 2));
            assert.ok(face.getNormal(new Vector3()).dot(hub.clone().sub(face.a)) > 0);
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
