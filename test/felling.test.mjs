import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";
import { Vector3 } from "three/webgpu";

import { bowAt } from "../src/bow.ts";
import { createEdits, decodeEdits, encodeEdits, placementVersion } from "../src/edits.ts";
import { trunkSections } from "../src/fallen.ts";
import { fellNoises } from "../src/fell-sound.ts";
import { felledShape } from "../src/felled-shape.ts";
import { createFelling } from "../src/felling.ts";
import { createRandom } from "../src/noise.ts";
import { notchedShape } from "../src/notch-shape.ts";
import { partingHeight } from "../src/notch.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { solidAfter, trunkSolids } from "../src/forest-solids.ts";
import { restingStem } from "../src/stem.ts";
import { createTerrain } from "../src/terrain.ts";
import { dimensions, stemBow, treeShape } from "../src/tree-shape.ts";
import { createVehicle, released } from "../src/vehicle.ts";
import { physicsWalker } from "../src/character.ts";
import { walkGround } from "../src/walk-ground.ts";

const jolt = await initJolt();
const terrain = createTerrain(1, "shelf");
const flat = { ...terrain, core: { x: 0, z: 0, radius: 60 }, height: () => 0, surface: () => terrain.surface(0, 700) };
const pine = { id: "t1", x: 0, z: 0, height: 18, radius: 0.22, kind: "pine", turn: 0.7, young: false };
const birch = { id: "t2", x: 30, z: 0, height: 13, radius: 0.14, kind: "birch", turn: 2, young: false };
const sapling = { id: "t3", x: -20, z: 0, height: 3.4, radius: 0.047, kind: "birch", turn: 1, young: true };
const spruce = { id: "t100000", x: 0, z: 30, height: 14, radius: 0.16, kind: "spruce", turn: 0.4, young: false };

function setup(t, trees)
{
    const edits = createEdits([]);
    edits.offer(() => trees);
    const curves = new Map(trees.map(({ id, height }) => [id, y => bowAt(stemBow(1), y, height)]));
    const solids = trunkSolids(trees, flat.height);
    const physics = createForestPhysics(jolt, flat, solids, undefined, solidAfter(edits, flat.height, curves));
    edits.watch(physics.refresh);
    const felling = createFelling(physics, edits, flat.height, curves);
    const users = [];
    t.after(() =>
    {
        for (const user of users) {user.dispose();}
        felling.dispose();
        physics.dispose();
    });
    const land = (most = 1600) =>
    {
        const events = [];
        for (let i = 0; i < most && felling.state().falling; i++)
        {
            physics.step();
            events.push(...felling.frame().events.map(({ kind }) => kind));
        }
        return events;
    };
    return { edits, physics, felling, users, land };
}

/** Notches a tree from one side, then from the other until it goes. Returns the blows. */
function chop(edits, target, side)
{
    let blows = 0;
    const strike = at =>
    {
        const edit = edits.strike({ target, height: 0.8, side: at });
        if (edit) {blows++;}
        return edit;
    };
    while (strike(side)?.kind === "notch") {/* As deep as it gets. */}
    while (edits.of(target).kind === "notch") {strike(side + 180);}
    return blows;
}

test("a tree cut from both sides goes over its first notch, lies on the ground and leaves a stump", t =>
{
    const { edits, felling, land } = setup(t, [pine, birch, sapling, spruce]);
    let records = 0;
    felling.onRecord(() => { records++; });
    for (const [tree, side] of [[pine, 40], [birch, 200], [sapling, 300], [spruce, 120]])
    {
        const blows = chop(edits, tree.id, side);
        assert.ok(blows >= 4 && blows <= 20, `${tree.id}: ${blows} blows`);
        assert.equal(edits.of(tree.id).falling, true);
        assert.equal(felling.state().falling, 1);
        const solid = trunkSolids([tree], flat.height)[0];
        assert.deepEqual(solidAfter(edits, flat.height)(solid).map(({ kind }) => kind), ["stump"]);
        assert.deepEqual(land(), ["creak", "thud"], tree.id);
        const edit = edits.of(tree.id);
        assert.equal(edit.falling, undefined);
        assert.equal(edit.lie.length, 6);
        const { base, axis } = restingStem(edit, { x: tree.x, y: 0, z: tree.z }, tree, flat.height, edit.height);
        assert.ok(Math.abs(axis[1]) < 0.15, `${tree.id} lies at ${axis}`);
        assert.ok(axis[0] * Math.cos(side * Math.PI / 180) + axis[2] * Math.sin(side * Math.PI / 180) > 0.8, `${tree.id} went to ${axis}`);
        assert.ok(base[1] > 0 && base[1] < 0.9, String(base));
        assert.ok(Math.hypot(base[0] - tree.x, base[2] - tree.z) < 2.5, `${tree.id} kept near its stump: ${base}`);
        const solids = solidAfter(edits, flat.height)(solid);
        assert.ok(solids.length >= 4 && solids.some(({ kind }) => kind === (tree.young ? "debris" : "log")), `${tree.id}: ${JSON.stringify(solids.map(({ kind, radius }) => [kind, radius]))}`);
    }
    assert.equal(records, 4);
    assert.throws(() => edits.strike({ target: "t1", height: 0.8, side: 0 }), /already/);
    // The log replays to the same wood on the ground, and a reset brings the trees back.
    const code = encodeEdits(1, edits.list());
    const replay = createEdits(decodeEdits(code, 1).edits);
    assert.deepEqual(replay.list(), edits.list());
    assert.deepEqual(replay.marks("t1"), edits.marks("t1"));
    for (const solid of trunkSolids([pine, birch, sapling, spruce], flat.height)) {assert.deepEqual(solidAfter(replay, flat.height)(solid), solidAfter(edits, flat.height)(solid));}
    edits.reset();
    assert.deepEqual(edits.marks("t1"), []);
});

test("the code of a tree still falling lays it straight, and only blows fell one", t =>
{
    const { edits, felling } = setup(t, [pine]);
    chop(edits, "t1", 0);
    const { edits: read } = decodeEdits(encodeEdits(1, edits.list()), 1);
    assert.deepEqual(read.map(({ kind }) => kind), ["notch", "fell"]);
    assert.equal(read[1].falling, undefined);
    const { axis } = restingStem(read[1], { x: 0, y: 0, z: 0 }, pine, flat.height, read[1].height);
    assert.ok(axis[0] > 0.95);
    edits.reset();
    assert.equal(felling.state().falling, 0);
    assert.throws(() => edits.apply({ kind: "fell", target: "t1", height: 0.8, side: 0 }), /blows/);
    for (const wrong of ["d*t1*80*0*0", "n*t1*0*80*0*7.d*t1*80*0", "n*t1*0*80*0*7.d*t1*20*0*1", "n*t1*0*80*0*7.d*t1*80*0*1*1*2", "n*t1*0*80*0*7.d*t1*80*0*1*1*2*3*4*5*9999", "d*t1*80*0*0.n*t1*1*80*0*7"])
    {
        assert.ok(decodeEdits(`${placementVersion}.1.${wrong}`, 1).refused, wrong);
    }
});

test("a falling tree slips past the trunk in its way instead of hanging in it", t =>
{
    for (const aside of [0, 0.2])
    {
        const { edits, land } = setup(t, [pine, { ...pine, id: "t4", x: 5, z: aside }]);
        chop(edits, "t1", 0);
        land();
        const edit = edits.of("t1");
        const { axis } = restingStem(edit, { x: 0, y: 0, z: 0 }, pine, flat.height, edit.height);
        assert.ok(Math.abs(axis[1]) < 0.3, `${aside}: ${axis}`);
    }
});

test("a tree on the 4×4 waits there until it drives away", t =>
{
    const { edits, physics, felling, users, land } = setup(t, [pine]);
    const wagon = createVehicle(physics, flat, "offroad", { x: 7, z: 0, yaw: 0, pitch: 0 });
    users.push(wagon);
    const step = (input, count) =>
    {
        for (let i = 0; i < count; i++)
        {
            wagon.input({ ...released, ...input });
            physics.step();
        }
    };
    step({ brake: 1 }, 60);
    const before = wagon.pose();
    chop(edits, "t1", 0);
    step({ brake: 1 }, 1800);
    assert.equal(felling.state().falling, 1, "it lies on the roof");
    assert.ok(Math.hypot(wagon.pose().x - before.x, wagon.pose().z - before.z) < 0.4);
    for (let i = 0; i < 900 && Math.abs(wagon.pose().z) < 8; i++) {step({ throttle: 0.6 }, 1);}
    step({ brake: 1 }, 60);
    land();
    const edit = edits.of("t1");
    assert.ok(edit.lie, "it came down");
    const { axis } = restingStem(edit, { x: 0, y: 0, z: 0 }, pine, flat.height, edit.height);
    assert.ok(Math.abs(axis[1]) < 0.2, String(axis));
});

test("the walker is stopped by the trunk on the ground and gets out from under it", t =>
{
    const { edits, physics, users, land } = setup(t, [pine]);
    const dry = { ...flat, shore: () => 50 };
    const walker = physicsWalker(physics, walkGround(dry), { x: 4, z: 0, yaw: 0, pitch: 0 }, {});
    users.push(walker);
    chop(edits, "t1", 0);
    land();
    const walk = (yaw, seconds) =>
    {
        walker.move({ yaw: yaw - walker.pose().yaw, pitch: 0 }, { forward: 0, strafe: 0, turn: 0, run: false }, 0);
        for (let i = 0; i < seconds * 60; i++) {walker.move({ yaw: 0, pitch: 0 }, { forward: 1, strafe: 0, turn: 0, run: false }, 1 / 60);}
    };
    const edit = edits.of("t1");
    const { base, axis } = restingStem(edit, { x: 0, y: 0, z: 0 }, pine, flat.height, edit.height);
    const beside = () => ((walker.pose().x - base[0]) * axis[2] - (walker.pose().z - base[2]) * axis[0]) / Math.hypot(axis[0], axis[2]);
    walk(0, 3);
    const side = beside();
    assert.ok(Math.abs(side) > 0.35, `out from under it: ${side}`);
    walk(Math.PI, 2);
    walk(0, 3);
    assert.ok(Math.sign(beside()) === Math.sign(side) && Math.abs(beside()) > 0.35, `still on its side: ${beside()}`);
});

test("both ends of the wood fit, and nothing is lost between them", () =>
{
    for (const { young, kind, height, radius } of [pine, birch, sapling, spruce])
    {
        const size = dimensions({ kind, young });
        const { wood } = treeShape({ kind, young }, 32, true);
        const marks = [{ height: 0.7, side: 0, hits: young ? 3 : 7 }, { height: 0.8, side: 180, hits: young ? 2 : 5 }];
        const notched = notchedShape(wood, { width: radius / size.radius, rise: height / size.height }, marks.map(mark => ({ ...mark, angle: mark.side * Math.PI / 180 })), radius, createRandom(5));
        const { foot, top, limbs } = felledShape(notched, radius, (x, z) => partingHeight(marks, radius, x, z), createRandom(6));
        const area = geometry =>
        {
            const { position } = geometry.attributes;
            const index = geometry.index?.array ?? Array.from({ length: position.count }, (_, i) => i);
            let sum = 0;
            const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
            for (let i = 0; i < index.length; i += 3)
            {
                for (const [k, corner] of [a, b, c].entries()) {corner.fromBufferAttribute(position, index[i + k]);}
                sum += b.sub(a).cross(c.sub(a)).length() / 2;
            }
            return sum;
        };
        for (const geometry of [foot.bark, foot.wood, top.bark, top.wood])
        {
            for (const attribute of Object.values(geometry.attributes)) {assert.ok(attribute.array.every(Number.isFinite));}
        }
        assert.ok(Math.abs(area(foot.bark) + area(top.bark) - area(notched.bark)) < 1e-3 * area(notched.bark), kind);
        const torn = area(foot.wood) + area(top.wood) - area(notched.cut);
        assert.ok(torn > 0 && torn < 4 * Math.PI * radius ** 2, `${kind}: ${torn}`);
        const highest = Math.max(...Array.from({ length: foot.wood.attributes.position.count }, (_, i) => foot.wood.attributes.position.getY(i)));
        assert.ok(highest < 1.1, String(highest));
        const { position } = top.bark.attributes;
        assert.ok(limbs > 0 && limbs < position.count);
        for (let i = 0; i < limbs; i++) {assert.ok(position.getY(i) > 0.55);}
    }
});

test("the sections of a felled trunk follow its curve and taper, and its sounds stay within range", () =>
{
    const curve = y => [0.01 * y, 0];
    const sections = trunkSections(pine, 0.8, new Map([["t1", curve]]));
    for (const [i, { at, radius }] of sections.entries())
    {
        assert.ok(Math.abs(at[0] - 0.01 * (at[1] + 0.8)) < 1e-9);
        assert.ok(!i || radius < sections[i - 1].radius);
    }
    for (const { seconds, fill } of Object.values(fellNoises))
    {
        const samples = new Float32Array(Math.ceil(24000 * seconds));
        fill(samples, 24000, createRandom(3));
        assert.ok(samples.every(value => Math.abs(value) <= 1));
        assert.ok(samples.some(value => Math.abs(value) > 0.2));
        assert.ok(Math.abs(samples.at(-1)) < 0.01);
    }
});
