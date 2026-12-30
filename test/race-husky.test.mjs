import assert from "node:assert/strict";
import { test } from "node:test";

import { blackCoat, growCoat, silverCoat } from "../src/husky-coat.ts";
import { huskyHarness, tugPoint } from "../src/husky-harness.ts";
import { createMotion } from "../src/husky-motion.ts";
import { moves } from "../src/husky-moves.ts";
import { bones, pawHome } from "../src/husky-rig.ts";
import { bodyField, huskySkins } from "../src/husky-shape.ts";
import { teamLooks } from "../src/husky-team.ts";

const height = (x, z) => 0.08 * z - 0.06 * x;
const bearing = { effort: 0.5, glance: 0, alert: 0, idle: "stand" };

/** Leads a dog round a banked bend while its speed follows `pace`, and hands `check` every frame. */
function run(motion, { seconds, fps, pace }, check)
{
    let gone = 0;
    for (let i = 0; i <= seconds * fps; i++)
    {
        const speed = pace(i / fps);
        gone += i ? speed / fps : 0;
        const yaw = gone / 25;
        const to = { x: 25 * Math.cos(yaw), z: -25 * Math.sin(yaw), yaw, speed, ...bearing };
        motion.lead(to, height(to.x, to.z), i ? 1 / fps : 0);
        check({ to, state: motion.state(), seconds: i / fps });
    }
}

test("led round a banked bend, a dog changes gait with its pace and its paws hold the trail", () =>
{
    for (const fps of [30, 60, 144])
    {
        const motion = createMotion(3, height);
        const seen = new Set();
        let last;
        // Off from a stand, up to a gallop and back to a stand.
        const pace = t => t < 1 ? 0 : t < 7 ? Math.min(8.6, (t - 1) * 2.2) : Math.max(0, 8.6 - (t - 7) * 2.6);
        run(motion, { seconds: 12, fps, pace }, ({ to, state, seconds }) =>
        {
            seen.add(state.move);
            assert.ok(state.places.every(({ p, q }) => [p.x, p.y, p.z, q.w].every(Number.isFinite)));
            assert.ok(Math.hypot(motion.place.x - to.x, motion.place.z - to.z) < 1e-9, "the dog is not where it is led");
            for (const [i, paw] of state.paws.entries())
            {
                const before = last?.paws[i];
                if (!paw.planted || !before?.planted) {continue;}
                const slid = Math.hypot(paw.ground.x - before.ground.x, paw.ground.z - before.ground.z);
                // Below the rate of its own steps a paw may lift and land again between two frames.
                assert.ok(slid < 1e-6 || fps < 120 && (slid < 0.005 || slid > 0.2), `${fps} fps, ${seconds} s: paw ${i} slides ${slid}`);
            }
            last = state;
        });
        assert.deepEqual([...seen], ["stand", "walk", "trot", "gallop"]);
        assert.equal(last.speed, 0);
    }
});

test("standing paws are on the ground of a slope, and a dog put elsewhere runs on there", () =>
{
    const motion = createMotion(4, height);
    const place = { x: 3, z: -8, yaw: 0.7 };
    motion.lead({ ...place, speed: 0, ...bearing }, height(place.x, place.z), 0);
    const { places } = motion.state();
    const names = ["pawL", "pawR", "footL", "footR"];
    for (const [leg, name] of names.entries())
    {
        const { p } = places[bones.findIndex(bone => bone.name === name)];
        const [c, s] = [Math.cos(place.yaw), Math.sin(place.yaw)];
        const ground = height(place.x + p.x * c + p.z * s, place.z - p.x * s + p.z * c) - height(place.x, place.z);
        assert.ok(Math.abs(p.y - ground - pawHome(leg).y) < 1e-3, `${name} is ${p.y - ground} m up`);
    }
    motion.lead({ x: 90, z: 40, yaw: 2, speed: 8, ...bearing }, height(90, 40), 1 / 60);
    assert.equal(motion.state().move, "gallop");
    assert.ok(motion.state().reach.every(reach => reach < 1.06));
});

test("the harness lies on the body, and the fur under it is flat", () =>
{
    const { webbing, pressed } = huskyHarness();
    assert.ok(webbing.positions.every(Number.isFinite));
    for (let i = 0; i < webbing.positions.length; i += 3)
    {
        const off = bodyField(...webbing.positions.subarray(i, i + 3));
        assert.ok(off > -0.002 && off < 0.02, `a strap is ${off} m off the skin`);
    }
    for (let i = 0; i < webbing.weights.length; i += 4) {assert.ok(Math.abs(webbing.weights.subarray(i, i + 4).reduce((a, b) => a + b) - 1) < 1e-5);}
    assert.equal(pressed(...tugPoint) > 0.9, true);
    assert.equal(pressed(0, 0.15, 0.3), 0);
});

test("the coats share their strands and differ in colour, and each sowing covers the whole dog", () =>
{
    const skins = Object.values(huskySkins(2.5));
    const strands = growCoat(skins, [blackCoat, silverCoat], { density: 0.04, seed: 5, sowings: 4 });
    assert.equal(strands.sown.at(-1), strands.count);
    assert.equal(strands.colours.length, 2);
    assert.notDeepEqual(strands.colours[0], strands.colours[1]);
    let from = 0;
    for (const to of strands.sown)
    {
        const z = strands.positions.subarray(15 * from, 15 * to).filter((_, i) => i % 3 === 2);
        assert.ok(Math.min(...z) < -0.44 && Math.max(...z) > 0.55, "a sowing leaves out an end of the dog");
        from = to;
    }
});

test("every pastime of the team is a movement", () =>
{
    for (const { waits } of teamLooks) {for (const wait of waits) {assert.ok(moves.some(({ name }) => name === wait), wait);}}
});
