import assert from "node:assert/strict";
import { test } from "node:test";

import { greyCoat, growCoat } from "../src/husky-coat.ts";
import { createMotion } from "../src/husky-motion.ts";
import { moves } from "../src/husky-moves.ts";
import { bones } from "../src/husky-rig.ts";
import { huskySkins } from "../src/husky-shape.ts";

const names = moves.map(({ name }) => name);

/** Runs `check` on every tick of a move, from the change into it on. */
function watch(motion, name, seconds, check)
{
    assert.ok(motion.begin(name));
    let last;
    for (let i = 0; i < seconds * 120; i++)
    {
        motion.advance(1 / 120);
        const state = motion.state();
        check(state, last);
        last = state;
    }
}

test("a standing paw keeps its spot on the ground through every change of movement", () =>
{
    const motion = createMotion(1);
    for (const name of [...names, "sit", "gallop", "howl", "turn", "bow", "walk", "stand"])
    {
        watch(motion, name, 2.5, (state, last) =>
        {
            for (const [i, paw] of state.paws.entries())
            {
                assert.ok(paw.y > 0.0279, `${name}: paw ${i} in the ground`);
                const before = last?.paws[i];
                if (!paw.planted || !before?.planted) {continue;}
                assert.ok(Math.hypot(paw.ground.x - before.ground.x, paw.ground.z - before.ground.z) < 1e-6, `${name}: paw ${i} slides`);
            }
        });
    }
});

test("no leg is torn and no joint jumps", () =>
{
    const motion = createMotion(2);
    // Every change there is, each breaking off at another point of the stride.
    const changes = names.flatMap(from => names.filter(to => to !== from).flatMap(to => [from, to]));
    for (const [n, name] of changes.entries())
    {
        watch(motion, name, 1.1 + 0.37 * (n % 7), (state, last) =>
        {
            for (const reach of state.reach) {assert.ok(reach < 1.06, `${name}: leg stretched ${reach}`);}
            for (const [i, { p, q }] of state.places.entries())
            {
                assert.ok([p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite));
                assert.ok(p.y > 0.015, `${name}: ${bones[i].name} in the ground`);
                // At a gallop the ground passes at 5 cm a tick, and a landing paw takes that up at once.
                const gone = last ? p.distanceTo(last.places[i].p) : 0;
                assert.ok(gone < 0.05 + 1.3 * state.speed / 120, `${name}: ${bones[i].name} jumps ${gone}`);
            }
        });
    }
});

test("a paw lands at the ground's pace, so that no leg snaps", () =>
{
    for (const name of ["walk", "trot"])
    {
        const motion = createMotion(4);
        motion.begin(name);
        motion.advance(5);
        let [last, before] = [undefined, []];
        let landings = 0;
        for (let i = 0; i < 240; i++)
        {
            motion.advance(1 / 120);
            const state = motion.state();
            const pace = last ? state.paws.map((paw, leg) => (paw.z - last.paws[leg].z) * 120) : [];
            for (const [leg, paw] of state.paws.entries())
            {
                if (!paw.planted || last?.paws[leg].planted !== false || before[leg] === undefined) {continue;}
                landings++;
                assert.ok(before[leg] > 0.3 * state.speed, `${name}: paw ${leg} lands at ${before[leg]} m/s on ground passing at ${state.speed}`);
            }
            [last, before] = [state, pace];
        }
        assert.ok(landings >= 8);
    }
});

test("the same moves give the same pose at any frame rate", () =>
{
    const run = rate =>
    {
        const motion = createMotion(3);
        for (const name of ["trot", "sit"])
        {
            motion.begin(name);
            for (let i = 0; i < 2 * rate; i++) {motion.advance(1 / rate);}
        }
        return motion.state().places.map(({ p }) => p.toArray());
    };
    assert.deepEqual(run(30), run(60));
});

test("the coat covers three closed skins and follows their bones", () =>
{
    const skins = Object.values(huskySkins());
    for (const skin of skins)
    {
        const edges = new Map();
        for (let i = 0; i < skin.indices.length; i += 3)
        {
            for (const [a, b] of [[0, 1], [1, 2], [2, 0]])
            {
                const [from, to] = [skin.indices[i + a], skin.indices[i + b]];
                const key = Math.min(from, to) + ":" + Math.max(from, to);
                edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
            }
        }
        assert.ok([...edges.values()].every(sum => sum === 0));
        for (let i = 0; i < skin.weights.length; i += 4) {assert.ok(Math.abs(skin.weights.slice(i, i + 4).reduce((a, b) => a + b) - 1) < 1e-5);}
    }
    const strands = growCoat(skins, [greyCoat], { density: 0.1, seed: 5 });
    assert.ok(strands.count > 10000);
    assert.equal(strands.positions.length, strands.count * 15);
    assert.ok(strands.positions.every(Number.isFinite));
    assert.ok(strands.bones.every(bone => bone < bones.length));
});
