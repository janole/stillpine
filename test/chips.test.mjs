import assert from "node:assert/strict";
import { test } from "node:test";

import { Quaternion, Scene, Vector3 } from "three/webgpu";

import { chipAt, chipBurst } from "../src/chip-burst.ts";
import { barkFlake, woodChip } from "../src/chip-shape.ts";
import { createChips, mostChips } from "../src/chips.ts";
import { createEdits, decodeEdits, encodeEdits } from "../src/edits.ts";
import { flight, legAt } from "../src/flight.ts";

const pine = { id: "t1", x: 0, z: 0, height: 18, radius: 0.2, kind: "pine", turn: 0.7, young: false };
const birch = { id: "t2", x: 3, z: 1, height: 13, radius: 0.14, kind: "birch", turn: 2, young: false };
const slope = (x, z) => 0.2 * x - 0.1 * z + 0.05 * Math.sin(3 * x);

function setup({ start = [], trees = [pine, birch], option = "full" } = {})
{
    const edits = createEdits(start);
    edits.offer(() => trees);
    const scene = new Scene();
    const chosen = { option };
    const chips = createChips(scene, edits, slope, () => chosen.option);
    const release = chips.add(trees);
    /** The drawn instances, in no particular order. */
    const drawn = () => scene.children.flatMap(mesh => Array.from({ length: mesh.count }, (_, i) => Array.from(mesh.instanceMatrix.array.slice(16 * i, 16 * i + 16)).join())).sort();
    return { edits, scene, chosen, chips, release, drawn };
}

const chop = (edits, target, side, times) => { for (let i = 0; i < times; i++) {edits.strike({ target, height: 0.8, side });} };

test("a thrown piece comes down on the ground, hops once and stops there", () =>
{
    for (const drag of [0, 1.5])
    {
        const legs = flight([0, 0.8, 0], [2, 1, 0.5], { drag, bounce: 0.4 }, slope);
        assert.equal(legs.length, 2);
        for (const leg of legs)
        {
            const [x, y, z] = legAt(leg, leg.seconds);
            assert.ok(Math.abs(y - slope(x, z)) < 1e-3, `${y}`);
            for (let t = 0.01; t < leg.seconds; t += 0.01)
            {
                const [ax, ay, az] = legAt(leg, t);
                assert.ok(ay > slope(ax, az) - 1e-3);
            }
        }
        assert.ok(legAt(legs[0], legs[0].seconds).every((value, i) => Math.abs(value - legs[1].from[i]) < 1e-3));
    }
});

test("a blow throws 5 to 20 chips of 2 to 6 cm out of the notch, and they fly without a jump", () =>
{
    for (const tree of [pine, birch, { ...pine, radius: 0.04 }])
    {
        for (let hit = 1; hit <= 8; hit++)
        {
            const chips = chipBurst(tree, 0, { height: 0.8, side: 30 }, hit, 77 + hit, new Map(), slope);
            assert.ok(chips.length >= 5 && chips.length <= 20, `${chips.length}`);
            for (const chip of chips)
            {
                assert.ok(chip.size[0] >= 0.02 && chip.size[0] <= 0.06);
                // Away from the trunk, on the side that was struck.
                const [x, y, z] = chip.position;
                assert.ok((x - tree.x) * Math.cos(Math.PI / 6) + (z - tree.z) * Math.sin(Math.PI / 6) > 0);
                assert.ok(Math.hypot(x - tree.x, z - tree.z) < 5);
                assert.ok(y > slope(x, z) && y < slope(x, z) + 0.12, `${y - slope(x, z)}`);
                const now = { position: new Vector3(), quaternion: new Quaternion() };
                const before = { position: new Vector3(), quaternion: new Quaternion() };
                chipAt(chip, 0, before);
                for (let age = 1 / 240; age < chip.seconds + 0.05; age += 1 / 240)
                {
                    chipAt(chip, age, now);
                    assert.ok(now.position.distanceTo(before.position) < 0.06);
                    assert.ok(now.quaternion.angleTo(before.quaternion) < 0.2);
                    before.position.copy(now.position);
                    before.quaternion.copy(now.quaternion);
                }
                assert.ok(now.position.distanceTo(new Vector3(...chip.position)) < 1e-9);
                assert.ok(now.quaternion.angleTo(chip.rest) < 1e-6);
            }
        }
    }
});

test("chips heap up where many come down", () =>
{
    const heap = new Map();
    const above = hit => chipBurst(pine, 0, { height: 0.6, side: 0 }, hit, hit, heap, () => 0).reduce((sum, { position }) => sum + position[1], 0);
    const first = above(2);
    for (let hit = 3; hit < 30; hit++) {above(hit);}
    assert.ok(above(30) > first);
    assert.ok(Math.max(...heap.values()) > 0.015 && Math.max(...heap.values()) < 0.2, `${Math.max(...heap.values())}`);
});

test("a replayed log lays the piles that chopping left, whatever the order of the blows", () =>
{
    const { edits, chips, drawn } = setup();
    chips.update(0, 1, 1);
    assert.deepEqual(chips.state(), { lying: 0, flying: 0 });
    // Two notches in turn, then another tree.
    for (let i = 0; i < 3; i++)
    {
        chop(edits, "t1", 0, 1);
        chop(edits, "t1", 180, 1);
    }
    chop(edits, "t2", 90, 3);
    chips.update(1, 1, 1);
    const { flying } = chips.state();
    assert.ok(flying > 60 && chips.state().lying === 0);
    chips.update(1.7, 1, 1);
    assert.ok(chips.state().lying > 0);
    chips.update(5, 1, 1);
    assert.deepEqual(chips.state(), { lying: flying, flying: 0 });

    const replay = setup({ start: decodeEdits(encodeEdits(1, edits.list()), 1).edits });
    replay.chips.update(0, 1, 1);
    assert.deepEqual(replay.chips.state(), { lying: flying, flying: 0 });
    assert.deepEqual(replay.drawn(), drawn());

    // They outlast the tree, go with the log and its switch, and leave with their tile.
    edits.apply({ kind: "cut", target: "t1", height: 0.5, side: 0 });
    chips.update(6, 1, 1);
    assert.equal(chips.state().lying, flying);
    edits.show(false);
    chips.update(7, 1, 1);
    assert.equal(chips.state().lying, 0);
    edits.show(true);
    chips.update(8, 1, 1);
    assert.deepEqual(chips.state(), { lying: flying, flying: 0 });
    replay.release();
    replay.chips.update(1, 1, 1);
    assert.equal(replay.chips.state().lying, 0);
    edits.reset();
    chips.update(9, 1, 1);
    assert.deepEqual(chips.state(), { lying: 0, flying: 0 });
});

test("simple chips are few and vanish, off draws none, and full brings the piles back", () =>
{
    const { edits, scene, chosen, chips } = setup({ option: "simple" });
    chop(edits, "t1", 0, 2);
    chips.update(1, 1, 1);
    const { flying } = chips.state();
    assert.ok(flying > 0 && flying < 16);
    for (let time = 1; time < 5; time += 0.1) {chips.update(time, 1, 1);}
    assert.deepEqual(chips.state(), { lying: 0, flying: 0 });
    chosen.option = "off";
    chips.sync();
    chips.update(5, 1, 1);
    assert.ok(scene.children.every(mesh => !mesh.visible));
    chop(edits, "t1", 0, 1);
    chosen.option = "full";
    chips.sync();
    chips.update(6, 1, 1);
    assert.ok(chips.state().lying > 2 * flying && chips.state().flying === 0);
});

test("above the cap the oldest chips shrink away, and far ones are left out", () =>
{
    const trees = Array.from({ length: 40 }, (_, i) => ({ ...pine, id: `t${i + 1}`, x: (i % 7) * 2, z: Math.floor(i / 7) * 2 }));
    const { edits, chips } = setup({ trees });
    for (const { id } of trees) {chop(edits, id, 0, 5);}
    for (const { id } of trees.slice(0, 20)) {chop(edits, id, 180, 4);}
    for (let time = 0; time < 5; time += 0.1) {chips.update(time, 5, 5);}
    const { lying } = chips.state();
    assert.ok(lying <= mostChips && lying > mostChips - 21, `${lying}`);
    chop(edits, "t40", 180, 2);
    chips.update(5, 5, 5);
    assert.ok(chips.state().lying + chips.state().flying > mostChips, "the old ones are still shrinking");
    for (let time = 5; time < 9; time += 0.1) {chips.update(time, 5, 5);}
    assert.ok(chips.state().lying <= mostChips);
    chips.update(10, 200, 5);
    assert.equal(chips.state().lying, 0);
});

test("the chip shapes face outwards", () =>
{
    for (const geometry of [woodChip(), barkFlake()])
    {
        const at = geometry.getAttribute("position");
        const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
        let volume = 0;
        for (let i = 0; i < at.count; i += 3)
        {
            a.fromBufferAttribute(at, i);
            b.fromBufferAttribute(at, i + 1);
            c.fromBufferAttribute(at, i + 2);
            volume += a.dot(b.cross(c)) / 6;
        }
        assert.ok(volume > 0.1, `${volume}`);
    }
});
