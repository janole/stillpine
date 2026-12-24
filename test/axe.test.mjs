import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";

import { attachControls } from "../src/controls.ts";
import { axeNoises } from "../src/axe-sound.ts";
import { createAxe, swingTimes } from "../src/axe.ts";
import { swingHold } from "../src/axe-layer.ts";
import { createEdits, decodeEdits, encodeEdits, placementVersion } from "../src/edits.ts";
import { createRandom } from "../src/noise.ts";
import { notchDepth, struck, woodLeft } from "../src/notch.ts";
import { notchedShape } from "../src/notch-shape.ts";
import { createPhysics } from "../src/physics.ts";
import { solidAfter, trunkSolids } from "../src/solids.ts";
import { createTerrain } from "../src/terrain.ts";
import { dimensions, treeShape } from "../src/tree-shape.ts";

const pine = { id: "t1", x: 0, z: -1.5, height: 18, radius: 0.22, kind: "pine", turn: 0.7, young: false };
const birch = { id: "t2", x: 4, z: -1.4, height: 13, radius: 0.14, kind: "birch", turn: 2, young: false };
const sapling = { id: "t3", x: 8, z: -1.2, height: 3.4, radius: 0.047, kind: "birch", turn: 1, young: true };
const forest = [pine, birch, sapling];

function log(start = [])
{
    const edits = createEdits(start);
    edits.offer(() => forest);
    return edits;
}

test("blows on one side deepen one notch, and the last hinge of wood stays", () =>
{
    let marks = [];
    let blows = 0;
    const chop = side =>
    {
        for (let next = struck(marks, { height: 0.8, side }, 0.22); next; next = struck(marks, { height: 0.8, side }, 0.22))
        {
            assert.ok(woodLeft(next, 0.22) < woodLeft(marks, 0.22) || !marks.length);
            marks = next;
            blows++;
        }
    };
    chop(10);
    assert.equal(marks.length, 1);
    assert.ok(Math.abs(notchDepth(marks[0].hits, 0.22) - 0.242) < 1e-9);
    chop(190);
    assert.equal(marks.length, 2);
    assert.ok(blows >= 9 && blows <= 16, `${blows} blows`);
    assert.ok(woodLeft(marks, 0.22) >= 0.12 && woodLeft(marks, 0.22) < 0.35, `${woodLeft(marks, 0.22)}`);
    assert.deepEqual(struck([], { height: 1.7, side: -90 }, 0.2), [{ height: 1.1, side: 270, hits: 1 }]);
    assert.deepEqual(struck([], { height: 0.1, side: 359.6 }, 0.2), [{ height: 0.45, side: 0, hits: 1 }]);
    // Across the turn from 359 to 0 degrees it is still the same notch.
    assert.equal(struck([{ height: 0.8, side: 350, hits: 1 }], { height: 0.85, side: 10 }, 0.2)[0].hits, 2);
});

test("a notched tree can still be felled, and the log replays both", () =>
{
    const edits = log();
    for (const side of [0, 5, 180]) {edits.apply({ kind: "notch", target: "t1", height: 0.8, side });}
    edits.apply({ kind: "notch", target: "t2", height: 0.6, side: 90 });
    assert.equal(edits.of("t1").kind, "notch");
    edits.apply({ kind: "notch", target: "t1", height: 0.8, side: 0 });
    edits.apply({ kind: "cut", target: "t1", height: 0.8, side: 0 });
    assert.equal(edits.of("t1").kind, "cut");
    const code = encodeEdits(1, edits.list());
    assert.equal(code, `${placementVersion}.1.n*t1*0*80*0*3*80*180*1.n*t2*1*60*90*1.c*t1*80*0*2`);
    const replay = log(decodeEdits(code, 1).edits);
    assert.deepEqual(replay.list(), edits.list());
    assert.equal(replay.of("t1").kind, "cut");
    assert.throws(() => replay.apply({ kind: "notch", target: "t1", height: 0.8, side: 0 }), /already/);
    // Going on from a replay gives what going on without it does.
    for (const each of [edits, replay]) {each.apply({ kind: "notch", target: "t2", height: 0.62, side: 80 });}
    assert.deepEqual(replay.list(), edits.list());
    const seen = [];
    replay.watch(ids => { seen.push([...ids].sort()); });
    replay.reset();
    assert.deepEqual(seen, [["t1", "t2"]]);
    assert.deepEqual(replay.list(), []);
    const wrong = ["n*t1*0", "n*t1*0*80*0", "n*t1*0*20*0*1", "n*t1*0*80*360*1", "n*t1*0*80*0*0", "n*f1*0*80*0*1", "n*t1*0*80*0*1.n*t1*1*80*0*1", "c*t1*80*0*0.n*t1*1*80*0*1", `n*t1*0${"*80*0*1".repeat(5)}`];
    for (const record of wrong) {assert.ok(decodeEdits(`${placementVersion}.1.${record}`, 1).refused, record);}
    for (const blow of [{ target: "t9", height: 1, side: 0 }, { target: "t2", height: Number.NaN, side: 0 }]) {assert.throws(() => log().apply({ kind: "notch", ...blow }));}
});

test("a notch is hewn out of the struck side and leaves the rest of the tree where it was", () =>
{
    for (const { young, kind, height, radius } of forest)
    {
        const size = dimensions(kind === "birch", young);
        const { wood } = treeShape(kind === "birch", young, 32, true);
        const scale = { width: radius / size.radius, rise: height / size.height };
        const shape = (hits, angle = 1) => notchedShape(wood, scale, [{ height: 0.7, angle, hits }, { height: 0.75, angle: angle + Math.PI, hits: 1 }], radius, createRandom(5));
        assert.deepEqual(shape(2).cut.attributes.position.array, shape(2).cut.attributes.position.array);
        let before = 0;
        for (const hits of [1, 2, 4])
        {
            const { bark, cut } = shape(hits);
            for (const geometry of [bark, cut])
            {
                for (const attribute of Object.values(geometry.attributes)) {assert.ok(attribute.array.every(Number.isFinite));}
            }
            assert.ok(bark.index.array.every(i => i < bark.attributes.position.count));
            const { position, normal } = cut.attributes;
            let deepest = 0;
            for (let i = 0; i < position.count; i++)
            {
                assert.ok(Math.abs(position.getY(i) - 0.72) < 0.5);
                const out = position.getX(i) * Math.cos(1) + position.getZ(i) * Math.sin(1);
                deepest = Math.max(deepest, radius - out * Math.sign(out));
                // Every hewn face can be seen from the side it was struck from.
                assert.ok((normal.getX(i) * Math.cos(1) + normal.getZ(i) * Math.sin(1)) * Math.sign(out) > -0.2 || Math.abs(out) < 0.4 * radius);
            }
            assert.ok(deepest > before - 0.002, `${kind} ${hits}: ${deepest}`);
            before = deepest;
        }
    }
});

test("an axe swung at eye level cuts pine, birch and sapling, and glances off the rest", async t =>
{
    const jolt = await initJolt();
    const terrain = { ...createTerrain(1, "shelf"), core: { x: 0, z: 0, radius: 60 }, height: () => 0 };
    const edits = log();
    const stone = { kind: "stone", id: "f1", x: 12, y: 0.1, z: -1, scale: [0.4, 0.3, 0.4], rotation: [0, 0, 0] };
    const physics = createPhysics(jolt, terrain, [...trunkSolids(forest, () => 0), stone], undefined, solidAfter(edits));
    edits.watch(physics.refresh);
    t.after(() => { physics.dispose(); });
    const heard = [];
    let records = 0;
    const axe = createAxe(physics, edits, { sound: noise => { heard.push(noise); }, record: () => { records++; } });
    const swing = (x, pitch, z = 0) =>
    {
        const { swings } = axe.state();
        axe.swing();
        for (let i = 0; i < 90; i++) {axe.advance(1 / 60, { eye: [x, 1.75, z], yaw: 0, pitch });}
        assert.equal(axe.state().swings, swings + 1);
        return axe.state().last;
    };
    for (const { id, x } of forest)
    {
        assert.deepEqual(swing(x, -0.3), { kind: "notch", target: id });
        const [mark] = edits.of(id).marks;
        assert.ok(Math.abs(mark.side - 90) <= 1, `${id} from ${mark.side}`);
        assert.ok(mark.height > 1 && mark.height <= 1.1);
    }
    assert.deepEqual([heard, records], [["swing", "wood", "swing", "wood", "swing", "wood"], 3]);
    assert.equal(swing(12, -1.05).kind, "stone");
    assert.equal(swing(14, -1.4).kind, "ground");
    assert.equal(swing(14, 0.2).kind, "miss");
    assert.equal(swing(0, -0.3, 1).kind, "miss");
    assert.equal(edits.list().length, 3);
    for (let i = 0; i < 20; i++) {swing(0, -0.3);}
    assert.equal(axe.state().last.kind, "hinge");
    edits.apply({ kind: "cut", target: "t2", height: 1, side: 0 });
    assert.equal(swing(4, -0.55).kind, "wood");
    // Held, one swing follows the other; let go, it is put away in the end.
    const { swings } = axe.state();
    for (let i = 0; i < 180; i++) {axe.advance(1 / 60, { eye: [14, 1.75, 0], yaw: 0, pitch: 0 }, true);}
    assert.equal(axe.state().swings, swings + 4);
    for (let i = 0; i < 600; i++) {axe.advance(1 / 60, { eye: [14, 1.75, 0], yaw: 0, pitch: 0 });}
    assert.equal(axe.frame(), undefined);
    assert.deepEqual(axe.kick(), { pitch: 0, roll: 0 });
});

test("only a click while the mouse looks swings, and the walking keys go on", t =>
{
    globalThis.window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
    globalThis.document = new EventTarget();
    globalThis.HTMLElement = class {};
    t.after(() =>
    {
        delete globalThis.window;
        delete globalThis.document;
        delete globalThis.HTMLElement;
    });
    const canvas = new EventTarget();
    const controls = attachControls(canvas, () => {}, () => {}, () => {}, () => false);
    const mouse = (target, type, button = 0) => { target.dispatchEvent(Object.assign(new Event(type), { button })); };
    window.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyW" }));
    mouse(canvas, "mousedown");
    assert.deepEqual(controls.takeSwing(), { pressed: false, held: false });
    document.pointerLockElement = canvas;
    mouse(canvas, "mousedown", 2);
    assert.deepEqual(controls.takeSwing(), { pressed: false, held: false });
    mouse(canvas, "mousedown");
    assert.deepEqual(controls.takeSwing(), { pressed: true, held: true });
    assert.deepEqual(controls.takeSwing(), { pressed: false, held: true });
    mouse(window, "mouseup");
    assert.deepEqual(controls.takeSwing(), { pressed: false, held: false });
    assert.equal(controls.walk().forward, 1);
    mouse(canvas, "mousedown");
    controls.release();
    assert.deepEqual(controls.takeSwing(), { pressed: false, held: false });
});

test("a swing moves without a jump and its sounds stay within range", () =>
{
    const contact = swingHold(swingTimes.strike, undefined, undefined);
    for (const [end, met] of [[contact, "notch"], [contact, "stone"], [undefined, "miss"]])
    {
        let last = swingHold(0, end, met);
        for (let t = 0; t <= swingTimes.over; t += 1 / 240)
        {
            const next = swingHold(t, end, met);
            assert.ok(next.head.distanceTo(last.head) < 0.09, `${met} at ${t}`);
            last = next;
        }
        assert.ok(last.head.distanceTo(swingHold(0, end, met).head) < 0.02);
    }
    for (const [name, { seconds, fill }] of Object.entries(axeNoises))
    {
        const samples = new Float32Array(Math.ceil(24000 * seconds));
        fill(samples, 24000, createRandom(3));
        const peak = samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
        assert.ok(samples.every(Number.isFinite) && peak > 0.1 && peak <= 1, `${name}: ${peak}`);
        assert.ok(Math.abs(samples.at(-1)) < 0.02, name);
    }
});
