import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { createEdits, decodeEdits, encodeEdits } from "../src/edits.ts";
import { createFlattening } from "../src/flattening.ts";
import { createImpacts } from "../src/impacts.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { solidAfter, trunkSolids } from "../src/forest-solids.ts";
import { splinterAt, splinterBurst } from "../src/splinters.ts";
import { bendStem, breakHeight, lieAt, restingStem, snapImpulse, tipped } from "../src/stem.ts";
import { createTerrain } from "../src/terrain.ts";
import { createTrunkList } from "../src/trunk-list.ts";
import { createVehicle, released, vehicles } from "../src/vehicle.ts";

const jolt = await initJolt();
const terrain = createTerrain(1, "shelf");
const flat = { ...terrain, core: { x: 0, z: 0, radius: 60 }, height: () => 0, surface: () => terrain.surface(0, 700) };
const sapling = (height, x = 0, z = -30, id = "t1") => ({ id, x, z, height, radius: height * 0.01375, kind: "pine", turn: 0.7, young: true });
const pine = { id: "t9", x: 0, z: -30, height: 14, radius: 0.18, kind: "pine", turn: 0, young: false };

/** The 4×4 at the origin, facing a stand of trees on flat ground. */
function setup(t, trees, { on = true, start = [] } = {})
{
    const edits = createEdits(start);
    edits.offer(() => trees);
    const physics = createForestPhysics(jolt, flat, trunkSolids(trees, flat.height), undefined, solidAfter(edits, flat.height));
    edits.watch(physics.refresh);
    const wagon = createVehicle(physics, flat, "offroad", { x: 0, z: 0, yaw: 0, pitch: 0 });
    // The momentum the stems take, apart from what the wheels lose on the broken wood.
    const pushed = { back: 0 };
    const impacts = createImpacts(physics, edits, () => ({ ...wagon.hull, push: (ix, iz, ...at) =>
    {
        pushed.back += iz;
        wagon.hull.push(ix, iz, ...at);
    } }));
    impacts.enable(on);
    t.after(() =>
    {
        impacts.dispose();
        wagon.dispose();
        physics.dispose();
    });
    const step = (input, count = 1) =>
    {
        for (let i = 0; i < count; i++)
        {
            wagon.input({ ...released, ...input });
            physics.step();
        }
    };
    /** Holds a speed until the wagon's middle is at `z`; the lowest speed within `near` metres of the trees counts as after. */
    const drive = (speed, z, limit = 1500) =>
    {
        let before = 0;
        let after = Infinity;
        for (let i = 0; i < limit && wagon.pose().z > z; i++)
        {
            const now = wagon.speed();
            step({ throttle: Math.max(0, Math.min(1, (speed - now) * 0.8)) });
            if (wagon.pose().z > -30 + 2.6) {before = now;}
            else {after = Math.min(after, wagon.speed());}
        }
        return { before, after };
    };
    step({ brake: 1 }, 60);
    return { edits, physics, wagon, impacts, step, drive, pushed };
}

test("a hard hit breaks a young tree once, a square one costing more than a glancing one", t =>
{
    const losses = {};
    for (const [name, x, speed] of [["slow", 0, 2], ["square", 0, 9], ["glancing", 1.05, 9]])
    {
        const { edits, drive, wagon, pushed } = setup(t, [sapling(5.5, x)]);
        const { before, after } = drive(speed, -36);
        losses[name] = pushed.back / vehicles.offroad.mass;
        t.diagnostic(`${name}: ${before.toFixed(2)} m/s, ${losses[name].toFixed(2)} lost to the stem, lowest ${after.toFixed(2)}`);
        assert.ok(wagon.pose().z <= -36, `${name} drove through`);
        assert.ok(after > before * 0.4, `${name} was never stopped`);
        assert.equal(edits.list().length, 1);
        assert.equal(edits.list()[0].kind, "break");
        assert.ok(Math.abs(wagon.pose().x) < 0.6);
    }
    assert.ok(losses.square > losses.glancing);
});

test("a young tree with a notch from the axe still breaks, and the log keeps both", t =>
{
    const { edits, drive } = setup(t, [sapling(5.5)], { start: [{ kind: "notch", target: "t1", index: 0, marks: [{ height: 0.8, side: 90, hits: 1 }] }] });
    drive(9, -36);
    assert.deepEqual(edits.list().map(({ kind }) => kind), ["notch", "break"]);
    assert.deepEqual(decodeEdits(encodeEdits(1, edits.list()), 1).edits, edits.list());
});

test("a gentle glancing touch leans a young tree and lets it swing back", t =>
{
    const { edits, drive, impacts, step } = setup(t, [sapling(4.4, 1.1)]);
    let most = 0;
    for (let z = -26; z > -36; z -= 0.2)
    {
        drive(2, z);
        for (const { lean } of impacts.frame().leaning.values()) {most = Math.max(most, lean);}
    }
    assert.ok(most > 0.05 && most < 0.7, String(most));
    assert.equal(edits.list().length, 0);
    step({ brake: 1 }, 600);
    assert.deepEqual(impacts.state(), { on: true, leaning: 0, falling: 0 });
});

test("brush is pressed flat without slowing the wagon much", t =>
{
    const { edits, drive } = setup(t, [sapling(1.8, 0.3), sapling(2, -0.5, -31, "t2")]);
    const { before, after } = drive(6, -36);
    assert.deepEqual(edits.list().map(({ kind }) => kind), ["bend", "bend"]);
    assert.ok(before - after < 0.3);
});

test("a grown tree still stops the wagon, and so does a young one with the impacts off", t =>
{
    for (const [trees, on] of [[[pine], true], [[sapling(5.5)], false]])
    {
        const { edits, drive, wagon } = setup(t, trees, { on });
        drive(6, -36, 900);
        assert.ok(wagon.pose().z > -28.5, String(wagon.pose().z));
        assert.equal(edits.list().length, 0);
    }
});

test("the fallen stem settles into the log, never pushes the wagon and leaves the way free", t =>
{
    const { edits, drive, impacts, step, wagon, physics } = setup(t, [sapling(5, 0.2)]);
    drive(7, -36);
    const speed = wagon.speed();
    step({}, 2);
    assert.ok(Math.abs(wagon.speed() - speed) < 0.3);
    step({ brake: 1 }, 700);
    const [edit] = edits.list();
    assert.equal(impacts.state().falling, 0);
    assert.equal(edit.lie.length, 6);
    const { base, axis, length } = restingStem(edit, { x: 0.2, y: 0, z: -30 }, sapling(5), flat.height);
    assert.ok(base[1] > -0.1 && base[1] < 0.6, String(base[1]));
    assert.ok(Math.abs(axis[1]) < 0.3, "it lies down");
    assert.ok(Math.abs(length - 5 * (1 - breakHeight)) < 1e-9);
    // Back over the break and forwards again: nothing new, nothing in the way.
    for (let i = 0; i < 1500 && wagon.pose().z < -22; i++) {step({ throttle: wagon.speed() < 3 ? -0.6 : 0 });}
    assert.ok(wagon.pose().z >= -22);
    step({ brake: 1 }, 120);
    drive(4, -36);
    assert.ok(wagon.pose().z <= -36);
    assert.deepEqual(edits.list(), [edit]);
    // The log replays to the same colliders, and a reset brings the tree back.
    const replayed = decodeEdits(encodeEdits(1, edits.list()), 1).edits;
    assert.deepEqual(replayed, edits.list());
    const [solid] = physics.saplings(0.2, -30, 1);
    assert.deepEqual(solidAfter(createEdits(replayed), flat.height)(solid), solidAfter(edits, flat.height)(solid));
    edits.reset();
    assert.deepEqual(solidAfter(edits, flat.height)(solid), [solid]);
});

test("a reset takes down a stem that is still falling, and its tree breaks again", t =>
{
    const { edits, drive, impacts, step, wagon } = setup(t, [sapling(5)]);
    drive(7, -28);
    assert.equal(impacts.state().falling, 1);
    edits.reset();
    assert.equal(impacts.state().falling, 0);
    step({ brake: 1 }, 200);
    for (let i = 0; i < 1500 && wagon.pose().z < -15; i++) {step({ throttle: wagon.speed() < 3 ? -0.6 : 0 });}
    step({ brake: 1 }, 120);
    if (!edits.list().length) {drive(6, -36);}
    assert.equal(edits.list().length, 1);
});

test("a break takes a bounded share of the momentum", () =>
{
    for (const height of [2.4, 4, 5.6])
    {
        for (const speed of [0.2, 1, 5, 15])
        {
            const impulse = snapImpulse(sapling(height), speed, 3400);
            assert.ok(impulse > 0 && impulse <= 3400 * speed / 5 + 1e-9);
        }
    }
    assert.ok(snapImpulse(sapling(5.6), 8, 3400) > snapImpulse(sapling(3), 8, 3400));
    assert.equal(snapImpulse(sapling(4), -1, 3400), 0);
});

test("a bent stem keeps its foot and its length", () =>
{
    const rest = Float32Array.from(Array.from({ length: 41 }, (_, i) => [0, i / 10, 0]).flat());
    const bent = new Float32Array(rest.length);
    bendStem(rest, rest, bent, 4, 1.2, [0.6, 0.8]);
    let length = 0;
    for (let i = 3; i < bent.length; i += 3) {length += Math.hypot(bent[i] - bent[i - 3], bent[i + 1] - bent[i - 2], bent[i + 2] - bent[i - 1]);}
    assert.ok(Math.abs(length - 4) < 0.01, String(length));
    assert.deepEqual([...bent.slice(0, 3)], [0, 0, 0]);
    assert.ok(bent.at(-3) > 1 && Math.abs(bent.at(-3) / bent.at(-1) - 0.75) < 1e-4);
    bendStem(rest, rest, bent, 4, 0, [1, 0]);
    assert.deepEqual(bent, rest);
});

test("a resting pose survives the log to the centimetre", () =>
{
    const rotation = tipped(2, 0.6, -0.8, 1.5);
    const edits = createEdits([{ kind: "break", target: "t1", side: 10, index: 0 }]);
    edits.settle("t1", lieAt({ x: 1.234, y: 0.2, z: -0.5 }, rotation));
    const { base, rotation: read } = restingStem(edits.list()[0], { x: 10, y: 5, z: 20 }, sapling(4), flat.height);
    assert.ok(Math.hypot(base[0] - 11.234, base[1] - 5.2, base[2] - 19.5) < 0.01);
    assert.ok(read.angleTo(rotation) < 0.005);
});

test("splinters repeat, land on the ground and fade", () =>
{
    const snap = { id: "t1", x: 1, y: 0.2, z: 2, dx: 0, dz: -1, speed: 6, radius: 0.05, index: 3 };
    const pieces = splinterBurst(snap, 10, () => 0);
    assert.deepEqual(pieces, splinterBurst(snap, 10, () => 0));
    for (const piece of pieces)
    {
        const { position, scale } = splinterAt(piece, 5);
        assert.ok(Math.abs(position[1]) < 0.12);
        assert.equal(scale, 1);
        assert.equal(splinterAt(piece, 60).scale, 0);
    }
});

test("only what the tyres or the belly pass over is flattened", () =>
{
    const spots = [["wheel", 0.91, -4], ["belly", 0, -4], ["beside", 1.6, -4], ["ahead", 0.91, -30]].map(([id, x, z]) => ({ id, x, z, kind: "grass" }));
    const wheels = [[-0.91, -1.7], [0.91, -1.7], [-0.91, 1.6], [0.91, 1.6]].map(([x, z]) => ({ centre: { x, z }, surface: "moss" }));
    const flattening = createFlattening();
    for (let z = 0; z > -8; z -= 0.7) {flattening.drive({ x: 0, z, yaw: 0, dimensions: { width: 2.18, length: 4.7 }, wheels }, [{ mesh: { boundingSphere: null }, spots }]);}
    assert.equal(flattening.pressed.get("wheel"), 1);
    assert.ok(flattening.pressed.get("belly") > 0 && flattening.pressed.get("belly") < 1);
    assert.equal(flattening.pressed.size, 2);
    flattening.clear();
    assert.equal(flattening.pressed.size, 0);
});

test("the trunk list drops broken and flattened trees and takes them back", () =>
{
    const edits = createEdits([]);
    const trees = [sapling(4), sapling(2, 1, 1, "t2"), { ...pine }];
    edits.offer(() => trees);
    const list = createTrunkList(edits);
    const { standing } = list;
    const release = list.add(trees);
    edits.apply({ kind: "break", target: "t1", side: 0 });
    edits.apply({ kind: "bend", target: "t2", side: 0 });
    edits.apply({ kind: "cut", target: "t9", height: 0.4, side: 0 });
    assert.deepEqual(standing.map(({ id }) => id), ["t9"]);
    edits.reset();
    assert.equal(standing.length, 3);
    release();
    assert.equal(standing.length, 0);
});

test("streaming changes only the arriving and departing trunk ranges, even after edits", () =>
{
    let checks = 0;
    let refresh;
    const broken = new Set();
    const list = createTrunkList({
        of: id =>
        {
            checks++;
            return broken.has(id) ? { kind: "break" } : undefined;
        },
        watch: listener => { refresh = listener; },
    });
    const first = list.add([{ id: "a" }, { id: "b" }]);
    const middle = list.add([{ id: "c" }, { id: "d" }]);
    const last = list.add([{ id: "e" }]);
    assert.equal(checks, 5);
    broken.add("a");
    broken.add("d");
    refresh();
    assert.equal(checks, 10);
    middle();
    assert.deepEqual(list.standing, [{ id: "b" }, { id: "e" }]);
    first();
    assert.deepEqual(list.standing, [{ id: "e" }]);
    last();
    assert.deepEqual(list.standing, []);
    assert.equal(checks, 10);
});
