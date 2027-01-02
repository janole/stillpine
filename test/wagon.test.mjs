import assert from "node:assert/strict";
import { test } from "node:test";

import { Box3, DoubleSide, FrontSide, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, Raycaster, Scene, Triangle, Vector3 } from "three/webgpu";

import { windowLight } from "../src/cabin-light.ts";
import { wagon } from "../src/car.ts";
import { createConditions } from "../src/conditions.ts";
import { daylights } from "../src/daylight.ts";
import { createBoard, readFx } from "../src/fx.ts";
import { createWeather } from "../src/precipitation.ts";
import { reflectedLight } from "../src/reflected-light.ts";
import { readSettings } from "../src/settings.ts";
import { techniques } from "../src/techniques.ts";
import { createVehicleLayer } from "../src/vehicle-layer.ts";
import { createWagon, wagonModel } from "../src/wagon.ts";
import { wagonPanels } from "../src/wagon-body.ts";
import { allGear, spruce, wornValues } from "../src/wagon-look.ts";
import { surfaceLevel } from "../src/wet-surfaces.ts";

const look = { paint: spruce, seed: 1, dirt: 0 };
const { body, wheel } = createWagon(look, false);
const sculpted = createWagon(look, false, { sculpted: true }).body;
const shaped = createWagon(look, false, { sculpted: true, shaped: true }).body;
const fittedCar = createWagon(look, false, { sculpted: true, shaped: true, fitted: true });
const fitted = fittedCar.body;
const trimmedCar = createWagon({ ...look, trim: true }, false, { sculpted: true, shaped: true, fitted: true });
const trimmed = trimmedCar.body;
const loaded = createWagon({ ...look, trim: true, gear: allGear }, false, { sculpted: true, shaped: true, fitted: true }).body;
const { bonnet, quarters } = wagonPanels();
const axles = [-1, 1].map(end => wagon.axleMidpoint + end * wagon.wheelbase / 2);

test("tyre and lugs fit the cylinder used for contacts", () => { for (const turned of [wheel, fittedCar.wheel]) {fitsContacts(turned);} });

function fitsContacts(turned)
{
    const points = turned(0).geometry.getAttribute("position");
    let radius = 0;
    let half = 0;
    for (let i = 0; i < points.count; i++)
    {
        radius = Math.max(radius, Math.hypot(points.getY(i), points.getZ(i)));
        half = Math.max(half, Math.abs(points.getX(i)));
    }
    assert.ok(Math.abs(radius - wagon.radius) < 0.003, String(radius));
    assert.ok(Math.abs(half - wagon.tyreWidth / 2) < 0.001, String(half));
}

for (const [name, shell] of [["plain", body], ["sculpted", sculpted], ["shaped", shaped], ["fitted", fitted], ["loaded", loaded]])
{
    test(`the ${name} shell clears all four tyres through full travel and steering lock`, () => { for (const mesh of solid(shell)) {clearsTyres(mesh);} });
}

const trimOf = shell => shell.getObjectByName("Wheel arch trim");

/** Everything on the body but its glass. */
function solid(shell)
{
    return [shell.children[0], trimOf(shell), ...gearOf(shell)].filter(Boolean);
}

/** Everything the car carries, the spare wheel itself left out. */
function gearOf(shell)
{
    return allGear.map(name => shell.getObjectByName(name)).filter(Boolean);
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
    const vertices = shell.geometry.getAttribute("position");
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
    for (const shell of [sculpted, shaped, fitted])
    {
        const [kept, own] = [size(body), size(shell)];
        assert.ok(kept.min.distanceTo(own.min) < 1e-6 && kept.max.distanceTo(own.max) < 1e-6, JSON.stringify([kept, own]));
        assert.ok(Array.from(shell.children[0].geometry.getAttribute("position").array).every(Number.isFinite));
    }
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

for (const [name, front] of [["sculpted", sculpted], ["shaped", shaped], ["fitted", fitted], ["loaded", loaded]])
{
    test(`the ${name} body hides next to no verge or road beside and beyond it`, () => keepsView(front));
}

function keepsView(front)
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
            return new Raycaster(eye, direction).intersectObjects(solid(shell)).length === 0;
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
        const lost = horizon(front, heading) - horizon(body, heading);
        // Accepted change: 0.02°, or 0.18° in the sliver. A 0.001° sweep peaks there at 0.171°, 17.389° left.
        assert.ok(lost <= (degrees > 16.8 && degrees < 17.8 ? 0.18 : 0.02), `${degrees}° left loses ${lost}°`);
    }
}

for (const [side, name] of [[-1, "driver's"], [1, "passenger's"]])
{
    for (const [body, shell] of [["sculpted", sculpted], ["shaped", shaped]])
    {
        test(`dark backing closes every joint of the ${body} body on the ${name} side`, () => closesJoints(side, shell.children[0]));
    }
}

function closesJoints(side, shell)
{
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
    // Past the nose's rounded shoulder from beside the car, where the ground behind it would show.
    for (const height of [0.3, 0.6])
    {
        for (const y of [0.03, 0.04, 0.05, 0.055, 0.058])
        {
            for (const z of [-2.2205, -2.219, -2.2175])
            {
                const eye = [side * 3.3, height, -1.1];
                const seen = first(eye, new Vector3(side * 1.045, y, z).sub(new Vector3(...eye)).normalize().toArray());
                assert.ok(side * (seen?.x ?? 0) > 0.85, `nose shoulder from ${height}: ${y} ${z}`);
            }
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

/** The 4×4's body as the page shows it with more parts left out. */
async function drawnCar(off)
{
    const scene = new Scene();
    const conditions = createConditions("morning", () => ({}));
    const layer = await createVehicleLayer("offroad", readSettings(`?off=cockpit,telemetry${off}`), false);
    const fx = createBoard(techniques, readFx(techniques, ""), "webgpu");
    const snowCover = surfaceLevel({ level: () => 0 }, fx, "snowCover");
    layer.add({ scene, conditions, terrain: { wooded: true }, fx, vehicleSteps: [], camera: new PerspectiveCamera(), sceneCopy: () => undefined, weather: createWeather({ kind: "off", intensity: 1 }), snowCover });
    // The four hubs come first.
    return scene.children[0].children.at(-1);
}

test("the 4×4 comes with curved bodywork, shaped doors, small parts, coated paint and real materials unless the address leaves them out", async () =>
{
    const vertices = shell => shell.children[0].geometry.getAttribute("position").count;
    for (const [off, shell, coated, detailed, lifelike = detailed] of [["", fitted, true, true], [",parts", shaped, true, true], [",shape", sculpted, true, true], [",bodywork", body, true, true], [",paint", fitted, false, true], [",materials", fitted, true, false], [",lifelike", fitted, true, true, false], [",bodywork,paint,materials", body, false, false]])
    {
        const drawn = await drawnCar(off);
        assert.equal(vertices(drawn), vertices(shell), off);
        const { material } = drawn.children[0];
        assert.equal(Boolean(material.clearcoatNode), coated, off);
        assert.equal(Boolean(material.metalnessNode), detailed, off);
        assert.equal(Boolean(material.outputNode), lifelike, off);
    }
});

test("the black trim is a part of one car's look, and ours wears it unless the address leaves it out", async () =>
{
    const { car } = wagonModel(false, { sculpted: true, shaped: true });
    assert.deepEqual([car({ ...look, trim: true }), car(look)].map(({ body }) => Boolean(trimOf(body))), [true, false]);
    for (const [off, worn] of [["", true], [",trim", false], [",shape", false]]) {assert.equal(Boolean(trimOf(await drawnCar(off))), worn, off);}
});

test("each piece of gear is an entry in one car's look, and ours carries all of it unless the address leaves some out", async () =>
{
    const carried = shell => gearOf(shell).map(({ name }) => name);
    const { car } = wagonModel(false, { sculpted: true, shaped: true });
    for (const [gear, expected] of [[undefined, []], [["rack"], ["rack"]], [["spare"], ["spare"]], [["bag", "boards"], []], [["rack", "bag"], ["rack", "bag"]]]) {assert.deepEqual(carried(car({ ...look, gear }).body), expected, String(gear));}
    for (const [off, expected] of [["", allGear], [",gear", []], [",spare", ["rack", "boards", "bag"]], [",rack", ["spare"]], [",bag", ["rack", "boards", "spare"]]]) {assert.deepEqual(carried(await drawnCar(off)), expected, off);}
});

test("the gear stands on the roof and behind the bumper, leaves the windows clear and shows no insides", () =>
{
    loaded.updateMatrixWorld(true);
    const [rack, boards, bag] = gearOf(loaded);
    const tyre = new Box3().setFromObject(loaded.getObjectByName("spare wheel"), true);
    assert.ok(tyre.min.z > wagon.length / 2, `the spare's tread touches the bumper: ${tyre.min.z}`);
    assert.ok(tyre.max.x < 0.897, `the spare hides the lamp: ${tyre.max.x}`);
    assert.ok(tyre.max.y < 0.3, `the spare hides the window: ${tyre.max.y}`);
    const [low, ...load] = [rack, boards, bag].map(mesh => new Box3().setFromObject(mesh, true));
    assert.ok(low.min.y > 0.73 && low.min.y < 0.75 && Math.max(-low.min.x, low.max.x) < 1.02, JSON.stringify(low));
    for (const box of load)
    {
        assert.ok(box.min.y > 0.81 && box.min.y < 0.835, `on the slats: ${box.min.y}`);
        assert.ok(low.containsPoint(box.min.clone().setY(0.82)) && low.containsPoint(box.max.clone().setY(0.82)), "within the rails");
    }
    assert.ok(!load[0].intersectsBox(load[1]));
    // Seen from outside, the first face a ray meets must be a front face.
    const seen = (mesh, side, ray) =>
    {
        const probe = new Mesh(mesh.geometry, new MeshBasicNodeMaterial({ side }));
        return ray.intersectObject(probe)[0]?.distance;
    };
    for (const mesh of [boards, bag])
    {
        const middle = new Box3().setFromObject(mesh, true).getCenter(new Vector3());
        for (let i = 0; i < 60; i++)
        {
            const [turn, rise] = [i * 2.4, 0.1 + 0.85 * i / 60];
            const from = new Vector3(Math.cos(turn) * Math.sqrt(1 - rise ** 2), rise, Math.sin(turn) * Math.sqrt(1 - rise ** 2)).multiplyScalar(3);
            const ray = new Raycaster(middle.clone().add(from), from.clone().negate().normalize());
            assert.equal(seen(mesh, FrontSide, ray), seen(mesh, DoubleSide, ray), `${mesh.name} ${i}`);
        }
    }
});

test("every lamp is a bowl behind glass, and every small part has a usable normal", () =>
{
    const [shell, glass] = fitted.children;
    for (const side of [-1, 1])
    {
        for (const [name, x, y, way, depth] of [["headlamp", 0.72, -0.1, -1, 0.02], ["front indicator", 0.998, -0.12, -1, 0.006], ["rear indicator", 1, 0.03, 1, 0.012], ["tail lamp", 1, -0.097, 1, 0.012], ["reversing lamp", 1, -0.224, 1, 0.012]])
        {
            const ray = new Raycaster(new Vector3(side * x, y, way * 3), new Vector3(0, 0, -way));
            const [[pane], [bowl]] = [glass, shell].map(mesh => ray.intersectObject(mesh));
            assert.ok(bowl.distance - pane.distance > depth, `${name} ${side}: ${bowl.distance - pane.distance}`);
        }
    }
    for (const { geometry } of [shell, glass, fittedCar.wheel(0), trimOf(trimmed), ...gearOf(loaded)])
    {
        const normals = geometry.getAttribute("normal");
        for (let i = 0; i < normals.count; i++)
        {
            const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
            assert.ok(Math.abs(length - 1) < 0.01, `${i}: ${length}`);
        }
    }
});

test("through the windows the cabin's carpet lies clear of the shell and no ground shows under the rear panes", () =>
{
    const { body: seen } = createWagon(look, true, { sculpted: true, shaped: true });
    seen.updateMatrixWorld(true);
    for (const x of [-0.25, 0, 0.25])
    {
        for (const z of [0.3, 0.8, 1.3])
        {
            const [first, second] = new Raycaster(new Vector3(x, 0.2, z), new Vector3(0, -1, 0)).intersectObject(seen);
            assert.ok(second.distance - first.distance > 0.004, `${x} ${z}`);
        }
    }
    for (const side of [-1, 1])
    {
        for (const z of [1.1, 1.5, 2.1])
        {
            const through = new Raycaster(new Vector3(side * 0.9, 0.045, z), new Vector3(side, 0, 0), 0, 0.1);
            assert.ok(through.intersectObject(seen).length > 0, `${side} ${z}`);
        }
    }
});

test("the ground throws warm light at the 4×4 in the sun, less under cloud and more off snow", () =>
{
    const light = reflectedLight(daylights.sunny);
    const ground = () => light.groundSeen.value.clone();
    const sunny = ground();
    assert.ok(sunny.x > sunny.y && sunny.y > sunny.z, "bare ground is warm");
    light.whiten(1);
    const snowy = ground();
    assert.ok(snowy.y > sunny.y * 2);
    light.set(daylights.overcast);
    assert.ok(ground().y < snowy.y, "new daylight");
    light.whiten(0);
    assert.ok(ground().y < sunny.y);
    light.set(daylights.sunny);
    assert.deepEqual(ground(), sunny);
});

test("the paint changes the material alone", () =>
{
    const [plain, coated] = [body, createWagon(look, false, { coated: true }).body].map(({ children }) => children[0]);
    assert.ok(coated.material.isMeshPhysicalNodeMaterial && !plain.material.isMeshPhysicalNodeMaterial);
    assert.deepEqual(coated.geometry.getAttribute("position").array, plain.geometry.getAttribute("position").array);
});

test("two cars share every mesh and material and keep their own looks", () =>
{
    const { car } = wagonModel(false, { sculpted: true, coated: true });
    const [first, second] = [car(look), car({ paint: 0x7a2f24, seed: 2, dirt: 1 })];
    first.body.children.forEach((mesh, i) =>
    {
        assert.equal(mesh.geometry, second.body.children[i].geometry);
        assert.equal(mesh.material, second.body.children[i].material);
    });
    const worn = wornValues();
    const seen = ({ body: { children: [object] } }) => Object.fromEntries(Object.entries(worn).map(([name, node]) =>
    {
        node.update({ object });
        return [name, name === "paint" ? node.value.getHex() : node.value];
    }));
    assert.deepEqual(seen(first), { paint: spruce, grain: 1, bonnet: 1, roof: 1 });
    first.values.bonnet = 0.25;
    assert.deepEqual(seen(second), { paint: 0x7a2f24, grain: 2, bonnet: 1, roof: 1 });
    assert.equal(seen(first).bonnet, 0.25);
    assert.deepEqual([first, second].map(({ values }) => values.mud.x), [0, 1]);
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

test("the driver sees the road over plain dials whose needles follow the drive", () =>
{
    const model = createWagon(look, true);
    const named = name => model.body.getObjectByName(name);
    const [tach, speed, steering] = ["Tachometer", "Speedometer", "Steering wheel"].map(named);
    assert.equal(named("Map"), undefined);
    assert.equal(named("Gear"), undefined);
    const eye = new Vector3(...wagon.eye);
    const drive = (steer, rpm, metres) =>
    {
        model.update({ wheels: [{ steer }], rpm, speed: metres, gear: 1 });
        model.body.updateMatrixWorld();
    };
    const hits = direction => new Raycaster(eye, direction.normalize()).intersectObject(model.body).filter(({ object }) => object.name !== "Dial glass");
    const visible = part => hits(part.getWorldPosition(new Vector3()).sub(eye))[0]?.object === part;
    drive(0, 3000, 60 / 3.6);
    assert.ok(visible(tach) && visible(speed));
    assert.equal(tach.rotation.z, 0);
    assert.ok(Math.abs(speed.rotation.z) < 1e-10);
    // The full pitch correction still looks through the windscreen, straight ahead and to both sides,
    // and the padded dash stays below the bonnet's far edge.
    for (const pitch of [-0.095, -0.06, -0.025])
    {
        for (const across of [-0.3, 0, 0.6]) {assert.deepEqual(hits(new Vector3(across, Math.tan(pitch), -1)), [], `${pitch} ${across}`);}
    }
    for (const across of [0.35, 0.6, 0.9]) {assert.notEqual(hits(new Vector3(across, -0.27, -1))[0]?.object.name, "Cabin trim");}
    drive(-wagon.lock, 6000, 40);
    assert.ok(steering.rotation.z < -Math.PI / 2 && steering.rotation.z > -Math.PI, "it never goes round, however fast the keys steer");
    assert.equal(tach.rotation.z, -2 * Math.PI / 3);
    assert.equal(speed.rotation.z, tach.rotation.z);
    drive(0, 1000, 0);
    assert.equal(steering.rotation.z, 0);
    assert.equal(speed.rotation.z, 2 * Math.PI / 3);
});

test("the cabin is lit through its windows and shaded by its own parts", () =>
{
    const sum = shares => shares.reduce((total, share) => total + share, 0);
    const open = windowLight([]);
    const [front, left, right] = open([0, 0.3, -0.5], [0, 0, -1]);
    assert.ok(front > left && Math.abs(left - right) < 0.1);
    const door = open([0.5, 0.4, -0.3], [1, 0, 0]);
    assert.ok(door[2] > 0.3 && door[1] === 0, "a surface facing right sees nothing on the left");
    const lid = { centre: [0, 0.3, -0.6], size: [0.6, 0.02, 0.4] };
    assert.ok(sum(windowLight([lid])([0, 0.25, -0.6], [0, 1, 0])) < 0.3 * sum(open([0, 0.25, -0.6], [0, 1, 0])));
    // A lid leaning up at the front lets in light from behind only.
    const leaning = windowLight([{ ...lid, tilt: 0.6 }])([0, 0.25, -0.6], [0, 1, 0]);
    assert.ok(leaning[0] < open([0, 0.25, -0.6], [0, 1, 0])[0]);
    const shares = createWagon(look, true).body.getObjectByName("Cabin trim").geometry.getAttribute("windows");
    assert.ok(shares.array.every(share => share >= 0 && share <= 1));
});
