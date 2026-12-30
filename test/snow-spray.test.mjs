import assert from "node:assert/strict";
import { test } from "node:test";

import { createMotion } from "../src/husky-motion.ts";
import { surveyCourse } from "../src/race-course.ts";
import { createRace } from "../src/race.ts";
import { createSnowSpray, snowFlow } from "../src/snow-spray.ts";
import { alive } from "../src/spray-ring.ts";
import { createTerrain } from "../src/terrain.ts";

const terrain = createTerrain(1, "shelf");
const course = surveyCourse(terrain);
const idle = { kick: false, mat: false, brake: false, calls: [] };
const sled = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, vx: 0, vz: -8, turning: 0, distance: 50, aside: 0 };

/** Runs a race for some seconds at a frame rate, feeding its steps to the snow. */
function ride({ race, snow }, seconds, fps, input = () => idle)
{
    for (let i = 0; i < Math.round(seconds * fps); i++) {race.advance(1 / fps, input(race.state()), snow.step);}
}
const fresh = () =>
{
    const made = { race: createRace(course, terrain), snow: createSnowSpray(1, 0.05) };
    made.race.begin();
    return made;
};
const written = ({ snow }) => snow.grains.written + snow.puffs.written;

test("the outer runner, the mat and the brake throw snow, a standing sled none", () =>
{
    const straight = snowFlow({ sled, mat: 0, brake: 0 });
    assert.equal(straight.runner, 0);
    assert.ok(straight.wisps > 0);
    const [left, right] = [1, -1].map(turning => snowFlow({ sled: { ...sled, vz: -4.5, turning }, mat: 0, brake: 0 }));
    assert.ok(left.runner > 0.5 && right.runner > 0.5);
    assert.deepEqual([left.outer, right.outer], [1, -1]);
    const still = snowFlow({ sled: { ...sled, vz: 0 }, mat: 1, brake: 1 });
    assert.deepEqual([still.runner, still.wisps, still.mat, still.brake], [0, 0, 0, 0]);
});

test("the sled throws the same snow at any frame rate, most under the brake, and it settles", () =>
{
    const brake = ({ clock }) => ({ ...idle, brake: clock > 9.99 });
    const runs = [30, 60, 120].map(fps =>
    {
        const run = fresh();
        ride(run, 13, fps);
        const before = written(run);
        ride(run, 2, fps, brake);
        assert.ok(written(run) - before > 10 * before / 5, "the brake throws little");
        ride(run, 8, fps, brake);
        assert.equal(run.race.state().team.sled.vx ** 2 + run.race.state().team.sled.vz ** 2 < 0.01, true);
        const { clock } = run.race.state();
        assert.equal(alive(run.snow.grains, clock) + alive(run.snow.puffs, clock), 0);
        return run.snow;
    });
    for (const { grains, puffs } of runs)
    {
        assert.equal(grains.written, runs[0].grains.written);
        assert.deepEqual(grains.origin, runs[0].grains.origin);
        assert.deepEqual(puffs.launch, runs[0].puffs.launch);
    }
});

test("a retry leaves nothing in the air", () =>
{
    const run = fresh();
    ride(run, 12, 60, () => ({ ...idle, mat: true }));
    assert.ok(alive(run.snow.puffs, run.race.state().clock) > 0);
    run.race.restart();
    run.snow.follow(run.race.state().attempt);
    assert.equal(written(run), 0);
    assert.equal(run.snow.puffs.ends, 0);
});

test("every footfall of a led dog is told once, on the ground, and only it throws snow", () =>
{
    for (const fps of [30, 60, 144])
    {
        const motion = createMotion(3);
        const snow = createSnowSpray(1, 0);
        const falls = [];
        const down = [true, true, true, true];
        let z = 0;
        for (let i = 0; i <= 8 * fps; i++)
        {
            const now = i / fps;
            const speed = Math.min(8.5, now * 2);
            z -= i ? speed / fps : 0;
            motion.lead({ x: 0, z, yaw: 0, speed, effort: 0.5, glance: 0, alert: 0, idle: "stand" }, 0, i ? 1 / fps : 0);
            for (const contact of motion.contacts())
            {
                assert.ok(contact.ago >= 0 && contact.ago < 1 / fps + 1e-9);
                assert.notEqual(down[contact.leg], contact.lands, "a paw lands or leaves twice");
                down[contact.leg] = contact.lands;
                assert.ok(Math.abs(contact.z - z) < 1, "a footfall far from its dog");
                falls.push({ ...contact, now });
                snow.paw({ ...contact, y: 0, yaw: 0, speed }, now);
            }
            assert.deepEqual(motion.state().paws.map(({ planted }) => planted), down);
        }
        assert.ok(falls.length > 100);
        // A frame that takes no time, as in a pause, tells nothing again.
        motion.lead({ x: 0, z, yaw: 0, speed: 8.5, effort: 0.5, glance: 0, alert: 0, idle: "stand" }, 0, 0);
        assert.equal(motion.contacts().length, 0);
        // Grains start at a footfall and fly low.
        const { origin, launch, written: count, capacity } = snow.grains;
        assert.ok(count > 200);
        for (let i = 0; i < Math.min(count, capacity); i++)
        {
            const [x, , at, born] = origin.slice(i * 4, i * 4 + 4);
            assert.ok(falls.some(fall => Math.abs(fall.now - fall.ago - born) < 1e-3 && Math.hypot(fall.x - x, fall.z - at) < 0.05));
            assert.ok(launch[i * 4 + 1] ** 2 / 19.62 < 0.3, "a grain reaches the dogs' faces");
        }
    }
});

test("fewer grains on Low, as many puffs", () =>
{
    const [full, low] = [1, 0.4].map(share =>
    {
        const run = fresh();
        run.snow.thin(share);
        ride(run, 14, 60, () => ({ ...idle, mat: true }));
        return run.snow;
    });
    assert.ok(Math.abs(low.grains.written / full.grains.written - 0.4) < 0.02);
    assert.equal(low.puffs.written, full.puffs.written);
});
