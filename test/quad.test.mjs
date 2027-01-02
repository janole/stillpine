import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createDriving, driverCamera } from "../src/driving.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { roadsidePose } from "../src/recovery.ts";
import { rider } from "../src/rider-weight.ts";
import { createTerrain } from "../src/terrain.ts";
import { createVehicle, released, vehicles } from "../src/vehicle.ts";
import { wrapAngle } from "../src/walker.ts";
import { buildTile, span, tileAt } from "../src/world-tile.ts";

const jolt = await initJolt();
const terrain = createTerrain(1, "shelf");
const { quad } = vehicles;
const gravel = {
    ...terrain, core: { x: 0, z: 0, radius: 120 },
    height: () => 0, shore: () => 10, bog: () => 0, surface: () => terrain.surface(0, 700),
};

function setup(t, ground = gravel, at = { x: 0, z: 50, yaw: 0 }, tiles = [])
{
    const physics = createForestPhysics(jolt, ground, []);
    for (const tile of tiles) {physics.addTile(buildTile(terrain, tile).grid.samples, []);}
    const vehicle = createVehicle(physics, ground, "quad", { ...at, pitch: 0 });
    let ended = false;
    /** Frees the world early: Jolt has memory for only a few at once. */
    const end = () =>
    {
        if (ended) {return;}
        ended = true;
        vehicle.dispose();
        physics.dispose();
    };
    t.after(end);
    const run = (steps, input, watch = () => undefined) =>
    {
        for (let i = 0; i < steps; i++)
        {
            vehicle.input({ ...released, ...typeof input === "function" ? input(i) : input });
            physics.step();
            watch(vehicle.state());
        }
    };
    run(60, {});
    return { vehicle, run, end };
}

const upright = ({ pitch, roll }) => Math.cos(pitch) * Math.cos(roll);

/** Reaches `kmh`, holds full lock for `steps` and lets go. */
function turn(t, kmh, steps, power = false)
{
    const { vehicle, run, end } = setup(t);
    for (let i = 0; i < 1200 && vehicle.speed() * 3.6 < kmh; i++) {run(1, { throttle: 1 });}
    let lifted = 0;
    let over = false;
    run(steps + 60, i => ({ steer: i < steps ? 1 : 0, throttle: power ? 1 : vehicle.speed() * 3.6 < kmh ? 0.5 : 0 }), state =>
    {
        // Turning right, the right-hand wheels are on the inside.
        if (state.wheels[1].surface === "air" || state.wheels[3].surface === "air") {lifted++;}
        over ||= upright(state) < 0;
    });
    end();
    return { lifted, over };
}

test("the quad stands level on its tyres with a quarter metre below it", t =>
{
    const { vehicle } = setup(t);
    const state = vehicle.state();
    assert.ok(Math.abs(state.pitch) < 0.002 && Math.abs(state.roll) < 0.002);
    assert.ok(Math.abs(state.y - quad.height / 2 - 0.24) < 0.01);
    for (const { centre, travel } of state.wheels)
    {
        assert.ok(Math.abs(state.y + centre.y - quad.radius) < 0.005);
        assert.ok(travel > 0.04 && travel < 0.09);
    }
});

test("one shaft turns both rear wheels, also in a turn, a slide and off the ground", t =>
{
    const { run } = setup(t);
    let turned = 0;
    let apart = 0;
    run(360, i => ({ throttle: 1, steer: i > 60 ? Math.sign(Math.sin(i / 25)) : 0, handbrake: i % 120 > 100 }), ({ wheels }) =>
    {
        assert.ok(Math.abs(wrapAngle(wheels[2].spin - wheels[3].spin)) < 1e-3);
        turned = Math.max(turned, Math.abs(wheels[2].spin));
        apart = Math.max(apart, Math.abs(wrapAngle(wheels[0].spin - wheels[1].spin)));
    });
    // The front wheels roll on their own.
    assert.ok(turned > 1 && apart > 0.1);
});

test("a turn lifts the inside wheels as the speed rises, and a leaning rider can hold it under power", t =>
{
    assert.deepEqual(turn(t, 6, 45), { lifted: 0, over: false });
    for (const kmh of [20, 30, 50])
    {
        const { lifted, over } = turn(t, kmh, 45);
        assert.ok(lifted > 10 && !over, `${kmh} km/h: ${lifted} steps lifted, over ${over}`);
    }
    assert.ok([36, 44, 52].every(kmh => !turn(t, kmh, 180, true).over));
});

test("a turn under power stays a turn, on gravel and on the soft verge, and the handbrake still swings the tail", t =>
{
    const gravelRoad = terrain.surface(0, 700);
    const verge = { ...gravelRoad, road: { ...gravelRoad.road, edge: 3 } };
    /** The widest angle between where the quad points and where it goes, in degrees, holding left for 1.5 s. */
    const slide = (ground, kmh, handbrake = false) =>
    {
        const { vehicle, run, end } = setup(t, ground);
        for (let i = 0; i < 1200 && vehicle.speed() * 3.6 < kmh; i++) {run(1, { throttle: 1 });}
        let last = vehicle.pose();
        let widest = 0;
        run(90, { throttle: handbrake ? 0 : 1, steer: -1, handbrake }, ({ x, z, yaw, speed }) =>
        {
            if (speed > 1.5) {widest = Math.max(widest, Math.abs(wrapAngle(Math.atan2(last.x - x, last.z - z) - yaw)));}
            last = { x, z };
        });
        end();
        return widest * 180 / Math.PI;
    };
    for (const [name, ground] of [["gravel", gravel], ["verge", { ...gravel, surface: () => verge }]])
    {
        for (const kmh of [15, 25, 40])
        {
            const angle = slide(ground, kmh);
            assert.ok(angle < 12, `${name} at ${kmh} km/h: ${angle.toFixed(0)} degrees`);
        }
        const swung = slide(ground, 30, true);
        assert.ok(swung > 25, `${name} with the handbrake: ${swung.toFixed(0)} degrees`);
    }
});

test("the quad turns round within a few metres at low speed, also with the throttle held", t =>
{
    /** Half the width of a half turn to the left, in metres, started at `kmh`. */
    const radius = (kmh, power) =>
    {
        const { vehicle, run, end } = setup(t);
        for (let i = 0; i < 1200 && vehicle.speed() * 3.6 < kmh; i++) {run(1, { throttle: 1 });}
        const start = vehicle.pose();
        let { yaw } = start;
        let turned = 0;
        let width = 0;
        for (let i = 0; i < 600 && turned < Math.PI; i++)
        {
            run(1, { steer: -1, throttle: power || vehicle.speed() * 3.6 < kmh ? 1 : 0 }, state =>
            {
                turned += wrapAngle(state.yaw - yaw);
                ({ yaw } = state);
                width = Math.max(width, Math.abs(state.x - start.x));
            });
        }
        end();
        assert.ok(turned >= Math.PI);
        return width / 2;
    };
    for (const [kmh, power, most] of [[5, false, 2.6], [12, false, 3.2], [5, true, 3], [8, true, 3.4]])
    {
        const metres = radius(kmh, power);
        assert.ok(metres < most, `${kmh} km/h${power ? " under power" : ""}: ${metres.toFixed(1)} m`);
    }
});

test("the quad holds a gentle side slope and falls off a steep one", t =>
{
    const traverse = degrees =>
    {
        // Level at the start, so it drives onto the slope.
        const rise = z => Math.max(0, Math.min(1, (45 - z) / 15));
        const { vehicle, run } = setup(t, { ...gravel, height: (x, z) => x * Math.tan(degrees * Math.PI / 180) * rise(z) });
        let least = 1;
        run(600, () => ({ throttle: vehicle.speed() < 5 ? 0.4 : 0 }), state => { least = Math.min(least, upright(state)); });
        t.diagnostic(`${degrees} degrees: leant at most ${(Math.acos(least) * 180 / Math.PI).toFixed(0)}`);
        return least;
    };
    assert.ok(traverse(25) > Math.cos(Math.PI / 6));
    assert.ok(traverse(42) < 0);
});

/** Runs the same ride with the rider's weight and without it. */
function withAndWithout(ride)
{
    const { mass } = rider;
    const leaning = ride();
    rider.mass = 0;
    try {return [leaning, ride()];}
    finally {rider.mass = mass;}
}

test("leaning into a turn keeps the quad on its wheels where a stiff rider rolls over", t =>
{
    for (const kmh of [26, 36])
    {
        const [leaning, stiff] = withAndWithout(() => turn(t, kmh, 180));
        assert.ok(!leaning.over && stiff.over, `${kmh} km/h`);
    }
});

test("leaning forward takes the quad up a climb that throws a stiff rider over backwards", t =>
{
    const slope = Math.tan(38 * Math.PI / 180);
    const ground = { ...gravel, height: (_, z) => z > 44 ? 0 : slope * (44 - z) * Math.min(1, (44 - z) / 8) };
    const [leaning, stiff] = withAndWithout(() =>
    {
        const { vehicle, run } = setup(t, ground);
        let least = 1;
        run(500, { throttle: 1 }, state => { least = Math.min(least, upright(state)); });
        return { least, z: vehicle.pose().z };
    });
    assert.ok(leaning.least > Math.cos(65 * Math.PI / 180) && leaning.z < 32);
    assert.ok(stiff.least < 0);
});

test("the rider leans into the turn and uphill, and sits up when parked", t =>
{
    const { vehicle, run } = setup(t);
    run(120, { throttle: 1 });
    run(40, { steer: 1, throttle: 0.5 });
    assert.ok(vehicle.state().lean.side > 0.5);
    run(40, { steer: -1, throttle: 0.5 });
    assert.ok(vehicle.state().lean.side < -0.5);
    vehicle.park(true);
    assert.deepEqual(vehicle.state().lean, { side: 0, fore: 0 });

    // The ground rises to the right.
    const bank = setup(t, { ...gravel, height: x => x * 0.2 });
    bank.run(120, {});
    const { side, fore } = bank.vehicle.state().lean;
    assert.ok(side > 0.2 && side < 0.6 && Math.abs(fore) < 0.1);
});

test("the quad climbs the washboard and gets through the bog", t =>
{
    const tiles = [];
    for (let z = -159; z < -35; z += span) {tiles.push(tileAt(terrain, -420, z));}
    const hill = setup(t, terrain, { x: -420, z: -155, yaw: Math.PI }, tiles);
    for (let i = 0; i < 1800 && hill.vehicle.pose().z < -65; i++)
    {
        const { x, yaw } = hill.vehicle.pose();
        hill.run(1, { throttle: 1, steer: Math.max(-1, Math.min(1, 3 * (wrapAngle(yaw - Math.PI) + (x + 420) / 8))) });
    }
    assert.ok(hill.vehicle.pose().z >= -65 && Math.abs(hill.vehicle.pose().x + 420) < 1.5);

    const bog = setup(t, { ...terrain, core: { x: 295, z: 370, radius: 60 } }, { x: 295, z: 400, yaw: 0 });
    let muddy = 0;
    bog.run(600, () => ({ throttle: bog.vehicle.pose().z > 340 ? 1 : 0 }), ({ wheels }) => { muddy += Number(wheels[2].surface === "mud"); });
    assert.ok(muddy > 60 && bog.vehicle.pose().z < 341);
});

test("the quad parks at the roadside, reverses on a held brake and recovers upright", t =>
{
    assert.ok(roadsidePose(terrain, [], quad));
    const ground = { ...gravel, roadPoint: along => ({ x: 0, z: 3.5 - along, yaw: 0 }) };
    const physics = createForestPhysics(jolt, ground, []);
    const driver = createDriving(physics, ground, [], "quad");
    t.after(() =>
    {
        driver.dispose();
        physics.dispose();
    });
    assert.ok(driver.enter({ x: 0, z: 0 }));
    const run = (steps, input) => { for (let i = 0; i < steps; i++) {driver.advance(physics.stepSeconds, { ...released, ...input });} };
    run(150, { brake: 1 });
    assert.ok(driver.state().gear < 0 && driver.state().speed > 1);
    run(120, { throttle: 1 });
    for (let i = 0; i < 1200 && driver.state().speed < 13.4; i++) {run(1, { throttle: 1 });}
    // Without the rider's weight the turn tips it over.
    const { mass } = rider;
    rider.mass = 0;
    t.after(() => { rider.mass = mass; });
    for (let i = 0; i < 240 && upright(driver.state()) > 0; i++) {run(1, { throttle: 1, steer: 1 });}
    rider.mass = mass;
    assert.ok(upright(driver.state()) < 0);
    driver.right();
    run(30, {});
    assert.ok(upright(driver.state()) > 0.99);
});

test("the rider's eye sits above the bars and the chase view keeps close", t =>
{
    const { vehicle } = setup(t);
    const state = { ...vehicle.state(), occupied: true };
    const riding = driverCamera(gravel, { ...state, camera: "cockpit" });
    const chase = driverCamera(gravel, { ...state, camera: "chase" });
    assert.ok(riding.eye[1] > 1.45 && riding.eye[1] < 1.7);
    assert.ok(chase.eye[2] - state.z > 3 && chase.eye[2] - state.z < 4.5);
});
