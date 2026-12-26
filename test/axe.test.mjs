import assert from "node:assert/strict";
import { test } from "node:test";

import initJolt from "jolt-physics/wasm";
import { Euler, Matrix4, Quaternion, Vector3 } from "three/webgpu";

import { attachControls } from "../src/controls.ts";
import { axeNoises } from "../src/axe-sound.ts";
import { createAxe, struckSide, swingTimes } from "../src/axe.ts";
import { armLengths, inSight } from "../src/arm-pose.ts";
import { axeArms, axeHold, contactHold, swingHold, upperHand } from "../src/axe-pose.ts";
import { axeShape, edgeReach, eye, gripBelow, neck } from "../src/axe-shape.ts";
import { gloveShapes } from "../src/glove-shape.ts";
import { createEdits, decodeEdits, encodeEdits, placementVersion } from "../src/edits.ts";
import { createRandom } from "../src/noise.ts";
import { hingeOf, notchDepth, partingHeight, severed, struck, woodLeft } from "../src/notch.ts";
import { notchedShape } from "../src/notch-shape.ts";
import { createForestPhysics } from "../src/forest-physics.ts";
import { sleeves } from "../src/sleeve-shape.ts";
import { solidAfter, trunkSolids } from "../src/forest-solids.ts";
import { createTerrain } from "../src/terrain.ts";
import { dimensions, treeShape } from "../src/tree-shape.ts";

const pine = { id: "t1", x: 0, z: -1.5, height: 18, radius: 0.22, kind: "pine", turn: 0.7, young: false };
const birch = { id: "t2", x: 4, z: -1.4, height: 13, radius: 0.14, kind: "birch", turn: 2, young: false };
const sapling = { id: "t3", x: 8, z: -1.2, height: 3.4, radius: 0.047, kind: "birch", turn: 1, young: true };
const spruce = { id: "t4", x: 12, z: -1.5, height: 14, radius: 0.16, kind: "spruce", turn: 0.4, young: false };
const forest = [pine, birch, sapling];

function log(start = [])
{
    const edits = createEdits(start);
    edits.offer(() => forest);
    return edits;
}

test("blows on one side deepen one notch, and the other side brings the tree down", () =>
{
    let marks = [];
    let blows = 0;
    const chop = side =>
    {
        for (let next = struck(marks, { height: 0.8, side }, 0.22); next && !severed(marks, 0.22); next = struck(marks, { height: 0.8, side }, 0.22))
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
    assert.ok(severed(marks, 0.22) && !severed([marks[0]], 0.22));
    // It is pushed from the far side of the first, deeper notch, and so goes over it; with two side by side, between them.
    assert.ok(Math.abs(hingeOf(marks, 0.22).side - 190) <= 1);
    assert.ok(Math.abs(hingeOf([{ height: 0.8, side: 0, hits: 4 }, { height: 0.8, side: 90, hits: 4 }], 0.22).side - 225) <= 1);
    const parting = (x, z) => partingHeight([{ height: 0.7, side: 0, hits: 7 }, { height: 0.9, side: 180, hits: 5 }], 0.22, x, z);
    assert.ok(parting(0.1, 0) < 0.71 && parting(-0.2, 0) > 0.89);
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
    for (const { young, kind, height, radius } of [...forest, spruce])
    {
        const size = dimensions({ kind, young });
        const { wood } = treeShape({ kind, young }, 32, true);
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
    const physics = createForestPhysics(jolt, terrain, [...trunkSolids(forest, () => 0), stone], undefined, solidAfter(edits));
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
        assert.ok(Math.abs(mark.side - 55) <= 1, `${id} from ${mark.side}`);
        assert.ok(mark.height > 1 && mark.height <= 1.1);
    }
    assert.deepEqual([heard, records], [["swing", "wood", "swing", "wood", "swing", "wood"], 3]);
    assert.equal(swing(12, -1.05).kind, "stone");
    assert.equal(swing(14, -1.4).kind, "ground");
    assert.equal(swing(14, 0.2).kind, "miss");
    assert.equal(swing(0, -0.3, 1).kind, "miss");
    assert.equal(edits.list().length, 3);
    // Aimed a little off, the next blow still goes into the bottom of the notch, less steeply.
    const slants = [];
    for (let i = 0; i < 2; i++)
    {
        axe.swing();
        do {axe.advance(1 / 60, { eye: [0.05, 1.75, 0], yaw: 0, pitch: -0.4 });} while (!axe.frame().met);
        const { aim } = axe.frame();
        const [mark] = edits.of("t1").marks;
        assert.equal(aim.at[1], mark.height);
        assert.ok(Math.abs(Math.hypot(aim.at[0], aim.at[2] + 1.5) - (0.22 - notchDepth(mark.hits - 1, 0.22))) < 0.03);
        slants.push(aim.slant);
        for (let j = 0; j < 60; j++) {axe.advance(1 / 60, { eye: [0, 1.75, 0], yaw: 0, pitch: -0.3 });}
    }
    assert.ok(slants[0] < 0.2 && slants[1] > 0.7);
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

const degrees = 180 / Math.PI;

/** The place on a trunk at the origin that a blow reaches, aimed `aside` of its middle from `distance` in front of it; `further` round is an open notch it goes into. */
function landing(radius, aside, distance, further = 0)
{
    const z = Math.sqrt(radius ** 2 - aside ** 2);
    const angle = (struckSide([aside, z], [aside, z + distance]) - further) / degrees;
    return { z, out: [Math.cos(angle), Math.sin(angle)] };
}

test("a cut opens to the right of where one aims, and blows from one spot stay in it", () =>
{
    const on = (angle, far) => [far * Math.cos(angle / degrees), far * Math.sin(angle / degrees)];
    for (const radius of [0.07, 0.16, 0.35]) {for (const distance of [0.35, 0.8, 1.6]) {for (const from of [0, 90, 179, 200, 350])
    {
        // Everything in degrees to the right of the trunk's middle, as seen by someone standing at `from`.
        const side = aimed => struckSide(on(from - aimed, radius), on(from, radius + distance));
        const right = aimed => ((from - side(aimed)) % 360 + 540) % 360 - 180;
        const edge = Math.acos(radius / (radius + distance)) * degrees;
        assert.ok(Math.abs(right(0) - 35) < 1e-6);
        let last = -Infinity;
        for (let aimed = -edge; aimed <= edge; aimed += edge / 20)
        {
            const next = right(aimed);
            assert.ok(next > last && next > aimed - 25 && next < edge, `${radius} at ${distance}: ${aimed} gives ${next}`);
            last = next;
        }
        // Aim that wavers by a third of the trunk to either side goes on with the notch it began.
        let marks = struck([], { height: 0.8, side: side(0) }, radius);
        for (const aimed of [-19, 19]) {marks = struck(marks, { height: 0.8, side: side(aimed) }, radius);}
        assert.deepEqual(marks.map(({ hits }) => hits), [3]);
    }}}
});

const headOf = ({ grip, turn }) => new Vector3(0, gripBelow, 0).applyQuaternion(turn).add(grip);

test("the edge goes into the trunk from any stance, across the grain and edge first", () =>
{
    const radius = 0.16;
    for (const distance of [0.6, 1, 1.4]) {for (const aside of [-0.13, -0.06, 0, 0.06, 0.13]) {for (const height of [0.45, 0.8, 1.1]) {for (const slant of [43, 6]) {for (const further of [-30, 0, 20, 30])
    {
        const label = `${distance} m, ${aside} aside, ${height} high, ${slant} degrees, ${further} further`;
        const { z, out } = landing(radius, aside, distance, further);
        const seen = new Matrix4().compose(new Vector3(aside, 1.7, z + distance), new Quaternion().setFromEuler(new Euler(Math.atan2(height - 1.7, distance), 0, 0)), new Vector3(1, 1, 1));
        const contact = contactHold({ at: [out[0] * radius, height, out[1] * radius], out, slant: slant * Math.PI / 180 }, seen);
        const edge = new Vector3(1, 0, 0).applyQuaternion(contact.turn);
        const world = edge.clone().transformDirection(seen);
        assert.ok(Math.abs(Math.asin(-world.y) * 180 / Math.PI - slant) < 0.1, label);
        const level = new Vector3(world.x, 0, world.z).normalize();
        assert.ok(level.dot(new Vector3(-out[0], 0, -out[1])) > Math.cos(40.1 * Math.PI / 180), label);
        const shaft = new Vector3(0, 1, 0).applyQuaternion(contact.turn).transformDirection(seen);
        assert.ok(Math.abs(shaft.y) < 0.62, label);
        // The tip of the edge is in the wood and the lower hand outside, short of the trunk's middle.
        const tip = new Vector3(edgeReach, gripBelow, 0).applyQuaternion(contact.turn).add(contact.grip).applyMatrix4(seen);
        assert.ok(Math.hypot(tip.x, tip.z) < radius, label);
        const hand = contact.grip.clone().applyMatrix4(seen);
        assert.ok(Math.hypot(hand.x, hand.z) > 0.5 && hand.y > 0, `${label}: hand at ${hand.toArray()}`);
        const before = headOf(swingHold(swingTimes.strike - 0.004, contact, undefined));
        assert.ok(headOf(contact).sub(before).normalize().dot(edge) > 0.95, label);
    }}}}}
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
            assert.ok(headOf(next).distanceTo(headOf(last)) < 0.1, `${met} at ${t}`);
            last = next;
        }
        assert.ok(headOf(last).distanceTo(headOf(swingHold(0, end, met))) < 0.02);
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

const seenFrom = (x, eye, z, pitch) => new Matrix4().compose(new Vector3(x, eye, z), new Quaternion().setFromEuler(new Euler(pitch, 0, 0)), new Vector3(1, 1, 1));

/** Blows at a trunk over distance, aim, height, slant, eye height and where one looks, at the ground, and past everything. */
function* blows()
{
    const radius = 0.16;
    for (const eye of [1, 1.4, 1.75, 2]) {for (const distance of [0.35, 0.6, 1, 1.4, 1.75]) {for (const aside of [-0.13, 0, 0.13]) {for (const [height, look] of [[0.45, 0.1], [0.45, 0.45], [0.8, 0.8], [1.1, 1.1], [1.1, 1.8]]) {for (const slant of [43, 6]) {for (const further of [-30, 0, 20, 30])
    {
        if (Math.hypot(distance, look - eye) > 1.8) {continue;}
        const { z, out } = landing(radius, aside, distance, further);
        const aim = { at: [out[0] * radius, height, out[1] * radius], out, slant: slant / degrees, above: height };
        yield { label: `eye ${eye}, ${distance} m, ${aside} aside, ${height} high seen at ${look}, ${slant} degrees, ${further} further`, met: "notch", aim, radius, seen: seenFrom(aside, eye, z + distance, Math.atan2(look - eye, distance)) };
    }}}}}}
    for (const eye of [1, 1.4, 1.75]) {for (const pitch of [-1.48, -1.3])
    {
        yield { label: `the ground from ${eye} at ${pitch}`, met: "ground", aim: { at: [0, 0, eye / Math.tan(pitch)], out: [0, 1] }, seen: seenFrom(0, eye, 0, pitch) };
    }}
    yield { label: "a miss", met: "miss", seen: seenFrom(0, 1.75, 0, 0) };
}

const bent = ({ shoulder, elbow, wrist }) => shoulder.clone().sub(elbow).angleTo(wrist.clone().sub(elbow)) * degrees;
// Within the widest view there is.
const shown = place => place.z < -0.05 && Math.abs(place.y) < -1.1 * place.z;

test("the arms keep their length and hold the handle through every swing without a jump", () =>
{
    for (const { label, met, aim, radius, seen } of blows())
    {
        let last;
        for (let t = 0; t <= swingTimes.over; t += 1 / 120)
        {
            const hold = swingHold(t, aim && contactHold(aim, seen), met);
            const arms = axeArms(hold, upperHand(t));
            const inverse = hold.turn.clone().invert();
            for (const [i, arm] of arms.entries())
            {
                const at = `${label}, ${i ? "right" : "left"} at ${t.toFixed(3)}`;
                assert.ok(Math.abs(arm.shoulder.distanceTo(arm.elbow) - armLengths.upper) < 1e-6, at);
                assert.ok(Math.abs(arm.elbow.distanceTo(arm.wrist) - armLengths.fore) < 1e-6, at);
                assert.ok(Math.abs(arm.wrist.distanceTo(arm.grip) - armLengths.hand) < 1e-6, at);
                assert.ok(bent(arm) > 50 && bent(arm) < 155, `${at}: elbow at ${bent(arm)}`);
                // The elbow points to its own side of the arm.
                const middle = arm.shoulder.clone().lerp(arm.wrist, 0.5);
                assert.ok((arm.elbow.x - middle.x) * arm.side > -0.04, `${at}: elbow ${arm.elbow.x - middle.x}`);
                // The fist is on the handle, between its end and the head.
                const held = arm.grip.clone().sub(hold.grip).applyQuaternion(inverse);
                assert.ok(Math.hypot(held.x, held.z) < 0.02 && held.y > -1e-6 && held.y < gripBelow - 0.13, at);
                assert.ok(inSight(arm.chest) < 0, `${at}: chest in view`);
                const before = last?.[i];
                if (!before) {continue;}
                assert.ok(arm.grip.distanceTo(before.grip) < 0.25, `${at}: hand jumps`);
                if (shown(arm.elbow) || shown(before.elbow))
                {
                    assert.ok(arm.elbow.distanceTo(before.elbow) - arm.grip.distanceTo(before.grip) < 0.1, `${at}: elbow jumps`);
                }
                if (shown(arm.grip)) {assert.ok(arm.hand.angleTo(before.hand) * degrees < 25, `${at}: hand turns`);}
            }
            assert.ok(arms[0].grip.distanceTo(arms[1].grip) > 0.11, `${label}: hands meet`);
            // In the wood and coming back out, hands and forearms are clear of trunk and ground.
            if (t > swingTimes.strike - 0.01 && t < swingTimes.strike + 0.13 && aim)
            {
                for (const { grip, wrist, elbow } of arms)
                {
                    for (const place of [grip, wrist, elbow].filter(shown).map(each => each.clone().applyMatrix4(seen)))
                    {
                        if (radius) {assert.ok(Math.hypot(place.x, place.z) > radius + 0.05, `${label}: in the trunk`);}
                    }
                    assert.ok(grip.clone().applyMatrix4(seen).y > 0.05, `${label}: hand in the ground`);
                }
            }
            last = arms;
        }
    }
});

test("put away, neither axe nor arms are in any view, and they come up without a jump", () =>
{
    const seen = seenFrom(0, 1.75, 0, 0);
    const at = raised =>
    {
        const hold = axeHold({ raised }, seen);
        return { hold, arms: axeArms(hold, upperHand(undefined)) };
    };
    const { hold, arms } = at(0);
    assert.ok(inSight(headOf(hold), 0.12) < 0);
    for (const arm of arms)
    {
        for (const [part, room] of [["grip", 0.06], ["wrist", 0.05], ["elbow", 0.065], ["shoulder", 0.08], ["chest", 0.08]]) {assert.ok(inSight(arm[part], room) < 0.001, `${arm.side} ${part}: ${inSight(arm[part], room)}`);}
    }
    let last = arms;
    for (let raised = 0; raised <= 1; raised += 1 / 26)
    {
        const next = at(raised).arms;
        for (const [i, arm] of next.entries()) {assert.ok(arm.elbow.distanceTo(last[i].elbow) < 0.1, `${raised}`);}
        last = next;
    }
});

test("gloves and sleeves are closed, and the blade is as large as drawn", () =>
{
    const closed = (geometry, name) =>
    {
        const { index, attributes: { position, normal } } = geometry;
        assert.ok([position, normal].every(({ array }) => array.every(Number.isFinite)), name);
        // Every edge is met from both sides; places that coincide count as one.
        const ids = new Map();
        const same = Array.from({ length: position.count }, (_, i) =>
        {
            const key = [position.getX(i), position.getY(i), position.getZ(i)].map(value => Math.round(value * 1e6)).join();
            return ids.get(key) ?? ids.set(key, i).get(key);
        });
        const open = new Map();
        const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
        let volume = 0;
        for (let i = 0; i < index.count; i += 3)
        {
            const corners = [0, 1, 2].map(j => same[index.getX(i + j)]);
            for (const j of [0, 1, 2])
            {
                const [from, to] = [corners[j], corners[(j + 1) % 3]];
                if (from !== to) {for (const [key, by] of [[`${from},${to}`, 1], [`${to},${from}`, -1]]) {open.set(key, (open.get(key) ?? 0) + by);}}
            }
            [a, b, c].forEach((corner, j) => { corner.fromBufferAttribute(position, corners[j]); });
            volume += a.dot(b.clone().cross(c)) / 6;
        }
        return { gaps: [...open.values()].filter(Boolean).length, volume };
    };
    for (const glove of Object.values(gloveShapes()))
    {
        const { gaps, volume } = closed(glove, "glove");
        assert.equal(gaps, 0);
        assert.ok(volume > 2e-4 && volume < 9e-4, `${volume}`);
    }
    const { geometry, lay } = sleeves();
    lay(axeArms(axeHold({ raised: 1 }, new Matrix4()), upperHand(undefined)));
    const { gaps, volume } = closed(geometry, "sleeves");
    // Only the cuffs' small rings are open, inside the gloves.
    assert.equal(gaps, 2 * 2 * 26);
    assert.ok(volume > 0, `${volume}`);
    const { head } = axeShape();
    head.computeBoundingBox();
    const size = head.boundingBox.getSize(new Vector3());
    assert.ok(size.x > 0.18 && size.x < 0.19 && size.y > 0.13 && size.y < 0.14, size.toArray().join());
});

test("head and handle meet where the shade between them is drawn", () =>
{
    const { head, handle } = axeShape();
    const points = ({ attributes: { position } }) => Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
    const beside = points(head).filter(({ x }) => Math.abs(x) <= neck.wide);
    assert.ok(beside.length > 0);
    for (const { y, z } of beside) {assert.ok(Math.abs((Math.abs(y) / eye.tall) ** (2 / eye.square) + (Math.abs(z) / eye.thick) ** (2 / eye.square) - 1) < 1e-3);}
    const inside = points(handle).filter(({ y }) => Math.abs(y) <= eye.tall);
    assert.ok(inside.length > 0);
    for (const { x, z } of inside) {assert.ok(Math.abs(Math.hypot(x / neck.wide, z / neck.thick) - 1) < 0.08);}
    assert.ok(Math.abs(Math.max(...points(handle).map(({ y }) => y)) - neck.top) < 1e-6);
});
