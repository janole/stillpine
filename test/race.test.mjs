import assert from "node:assert/strict";
import { test } from "node:test";

import { chooseVehicle } from "../src/driving.ts";
import { keyRows } from "../src/key-prompts.ts";
import { createRace, raceCaption, raceGates, raceTable, raceTime, timeGates } from "../src/race.ts";
import { createRaceCamera, nextView } from "../src/race-camera.ts";
import { surveyCourse } from "../src/race-course.ts";
import { groomed } from "../src/race-ground.ts";
import { trailLift } from "../src/race-trail.ts";
import { drafts, fullSearch, opensCards, readScene, scenes, shortSearch } from "../src/scenes.ts";
import { readSettings } from "../src/settings.ts";
import { teamTable } from "../src/sled-team.ts";
import { createTerrain } from "../src/terrain.ts";

const terrain = createTerrain(1, "shelf");
const course = surveyCourse(terrain);
const ground = { height: groomed(course, terrain.height) };
const still = { calls: [], kick: false, mat: false, brake: false };
const [, second] = course.junctions;

/** Runs a race at 60 frames a second under a driver, a function of the state, until `done`. */
function play(race, driver, done, each)
{
    for (let frame = 0; frame < 60 * 60 * 12; frame++)
    {
        const state = race.state();
        if (done(state)) {return state;}
        race.advance(1 / 60, { ...still, ...driver(state) });
        each?.(race.state());
    }
    throw new Error("The run never ends.");
}

const settling = ({ team }) => ({ mat: team.line < teamTable.line - 0.1 });
const calling = ({ team: { lead, heard } }) =>
{
    const next = course.junctions[heard.junction];
    return next && next.call !== "straight" && heard.call !== next.call && lead.distance > next.distance - 45 ? [next.call] : [];
};
const clean = state => ({ ...settling(state), calls: calling(state), kick: course.at(state.team.lead.distance).grade > 0.02 && state.team.breath > 0.4 });
const finished = ({ phase }) => phase === "results";
const started = () =>
{
    const race = createRace(course, ground);
    race.begin();
    return race;
};

test("the gates come in order and each counts once, forwards", () =>
{
    const gates = raceGates(course);
    assert.deepEqual(gates.map(({ kind }) => kind), ["split", "split", "crossing", "finish"]);
    assert.ok(gates.every(({ distance }, i) => i === 0 || distance > gates[i - 1].distance));

    const timing = timeGates([{ distance: 10 }, { distance: 20 }]);
    timing.move(19, 21, 5, 1);
    assert.deepEqual(timing.times, [], "a gate counts although the one before it was missed");
    timing.move(9, 11, 6, 1);
    timing.move(11, 9, 7, 1);
    timing.move(9, 11, 8, 1);
    assert.deepEqual(timing.times, [5.5], "crossing twice counts twice");
    timing.move(19, 23, 10, 2);
    timing.move(19, 23, 12, 2);
    assert.deepEqual(timing.times, [5.5, 8.5]);
});

test("a clean run counts down, runs, glides out and keeps its time", () =>
{
    const race = createRace(course, ground);
    race.advance(5, still);
    assert.equal(race.state().phase, "ready");
    assert.equal(race.state().team.steps, 0);
    assert.ok(race.begin());
    assert.ok(!race.begin(), "a second Enter starts it again");
    const phases = [];
    const end = play(race, clean, finished, ({ phase }) => { if (phases.at(-1) !== phase) {phases.push(phase);} });
    assert.deepEqual(phases, ["countdown", "running", "run-out", "results"]);
    assert.equal(end.passed.length, race.gates.length);
    assert.equal(end.seconds, end.finish);
    assert.ok(end.finish > 280 && end.finish < 310, `${end.finish} s`);
    assert.ok(end.closest > 0);
    assert.ok(end.team.sled.distance > course.length + raceTable.clear);
    // The team comes to rest on the course behind the results, whatever is held.
    for (let i = 0; i < 60 * 40; i++) {race.advance(1 / 60, { ...still, kick: true, brake: true });}
    const rest = race.state();
    assert.equal(rest.finish, end.finish);
    assert.ok(rest.team.lead.speed < 0.05 && rest.team.lead.distance < course.to);
    assert.ok(race.begin());
    assert.deepEqual([race.state().phase, race.state().attempt, race.state().passed.length, race.state().finish], ["countdown", 2, 0, undefined]);
});

test("a finish between two steps is timed between them, at any frame rate", () =>
{
    const finish = rate =>
    {
        const race = started();
        while (race.state().finish === undefined) {race.advance(1 / rate, still);}
        return race.state().finish;
    };
    const [slow, fast] = [finish(30), finish(120)];
    assert.ok(Math.abs(slow - fast) < 1e-9);
    assert.ok(Math.abs(slow * 60 - Math.round(slow * 60)) > 1e-3);
});

test("missed calls and late braking lose time that a clean run keeps", () =>
{
    const time = driver => play(started(), driver, finished).finish;
    const best = time(clean);
    assert.ok(time(state => ({ ...clean(state), calls: [] })) > best + 8);

    /** How fast the team comes out of the second turn, and when. */
    const exit = driver =>
    {
        const { seconds, team } = play(started(), driver, ({ team: { lead } }) => lead.distance > second.distance + 20);
        return { seconds, speed: team.lead.speed };
    };
    const early = exit(clean);
    let from;
    const late = exit(state =>
    {
        if (state.team.lead.distance > second.distance - 4) {from ??= state.seconds;}
        return { ...clean(state), mat: false, brake: state.seconds - from < 1 };
    });
    assert.ok(late.speed < early.speed - 0.5, `${late.speed} m/s after late braking, ${early.speed} m/s after a clean turn`);
    assert.ok(late.seconds > early.seconds + 1);
});

test("a delay at the start counts, and standing still never finishes", () =>
{
    const race = started();
    for (let i = 0; i < 60 * 600; i++) {race.advance(1 / 60, { ...still, brake: true });}
    const { phase, passed, seconds, team } = race.state();
    assert.deepEqual([phase, passed.length], ["running", 0]);
    assert.ok(Math.abs(seconds - (600 - raceTable.countdown)) < 1e-6);
    assert.ok(team.lead.distance < 1);
});

test("nothing passes while the page holds the race, and keys let go meanwhile are let go", () =>
{
    const race = started();
    race.advance(1.5, { ...still, kick: true, calls: ["left"] });
    const waiting = race.state();
    assert.equal(waiting.countdown, 1.5);
    assert.deepEqual(race.state(), waiting);
    race.advance(1.6, { ...still, kick: true });
    assert.equal(race.state().phase, "running");
    assert.ok(race.state().team.push > 0, "a key held since the countdown does nothing");
    race.advance(5, still);
    assert.equal(race.state().team.push, 0);
    assert.ok(race.state().team.sinceKick > 4);
});

test("starting over in the run-out leaves nothing of the last run", () =>
{
    const race = started();
    play(race, clean, ({ phase }) => phase === "run-out");
    assert.ok(race.restart());
    const { phase, passed, finish, seconds, team } = race.state();
    assert.deepEqual([phase, passed.length, finish, seconds, team.steps, team.lead.speed], ["countdown", 0, undefined, 0, 0, 0]);
    race.advance(raceTable.countdown + 0.5, still);
    assert.equal(race.state().phase, "running");
    assert.equal(race.state().finish, undefined);
});

test("times are cut to their digits and carry over", () =>
{
    assert.equal(raceTime(0), "0:00.00");
    assert.equal(raceTime(59.999), "0:59.99");
    assert.equal(raceTime(60), "1:00.00");
    assert.equal(raceTime(301.25, 1), "5:01.2");
});

test("captions tell what was heard, and the right call only once it is too late", () =>
{
    const said = driver =>
    {
        const race = started();
        const lines = [];
        play(race, driver, ({ team: { lead } }) => lead.distance > course.junctions[2].distance + 15, state =>
        {
            const line = raceCaption(state, course, race.gates);
            if (line && lines.at(-1) !== line) {lines.push(line);}
        });
        return lines;
    };
    const good = said(clean);
    assert.equal(good[0], "Go!");
    for (const line of ["The leaders are listening", "Gee! To the right", "Haw! To the left", "Straight on"]) {assert.ok(good.includes(line), line);}
    assert.ok(good.some(line => /^Split 1 {2}0:/.test(line)) && good.some(line => /^Split 2 {2}\d:/.test(line)));
    const silent = said(settling);
    assert.ok(silent.includes("No call. The leaders check"));
    assert.ok(!silent.some(line => /Gee|Haw/.test(line)));
    assert.ok(said(state => ({ calls: state.team.lead.distance > second.distance - 40 && state.team.heard.junction === 1 ? ["right"] : [] })).includes("Not that way. The leaders check"));
});

test("the views keep the dogs in the picture, also in the turns", () =>
{
    for (const steady of [false, true])
    {
        const race = started();
        const camera = createRaceCamera(course, terrain);
        let last;
        play(race, clean, ({ team: { lead } }) => lead.distance > second.distance + 40, ({ team }) =>
        {
            const pose = race.pose();
            const along = { sled: team.sled.distance, lead: team.lead.distance };
            const near = camera.follow("runners", pose, along, steady, 1 / 60);
            const far = camera.follow("chase", pose, along, steady, 0);
            for (const { eye, look } of [near, far])
            {
                assert.ok([...eye, look.yaw, look.pitch].every(Number.isFinite));
                assert.ok(eye[1] > terrain.height(eye[0], eye[2]) + 1.2);
                for (const dog of pose.dogs)
                {
                    const off = Math.atan2(eye[0] - dog.x, eye[2] - dog.z) - look.yaw;
                    // Half of what a 75° lens sees across a 16:9 window is 54°.
                    assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.9, `a dog is ${off} rad aside at ${team.lead.distance} m`);
                }
            }
            const { eye, look } = camera.follow("front", pose, along, steady, 0);
            assert.ok(eye[1] > terrain.height(eye[0], eye[2]) + 0.5);
            for (const [i, dog] of pose.dogs.entries())
            {
                assert.ok(Math.hypot(eye[0] - dog.x, eye[2] - dog.z) > 1.5, `dog ${i} runs into the front view at ${along.lead} m`);
                const off = Math.atan2(eye[0] - dog.x, eye[2] - dog.z) - look.yaw;
                assert.ok(Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.9, `dog ${i} is ${off} rad aside in the front view at ${along.lead} m`);
            }
            if (steady) {assert.equal(near.roll, 0);}
            if (last) {assert.ok(Math.abs(Math.atan2(Math.sin(near.look.yaw - last), Math.cos(near.look.yaw - last))) < 0.05);}
            last = near.look.yaw;
        });
    }
});

test("a washboard road shakes neither the sled nor the views that fly along", () =>
{
    const race = started();
    const camera = createRaceCamera(course, terrain);
    // The course starts on a washboard road and ends on one.
    const washboard = distance => distance > 5 && distance < 230 || distance > 1540 && distance < course.length;
    let last;
    play(race, clean, finished, ({ team }) =>
    {
        const pose = race.pose();
        const along = { sled: team.sled.distance, lead: team.lead.distance };
        const pitches = { sled: pose.sled.pitch };
        for (const view of ["chase", "front"]) {pitches[view] = camera.follow(view, pose, along, false, 0).look.pitch;}
        if (last && washboard(along.sled) && washboard(along.lead))
        {
            for (const [name, pitch] of Object.entries(pitches))
            {
                const rate = Math.abs(pitch - last[name]) * 60;
                assert.ok(rate < 0.3, `the ${name} pitches at ${rate} rad/s at ${along.sled} m`);
            }
        }
        last = pitches;
    });
});

test("the groomed snow keeps the hills, clears the road and ends beside the course", () =>
{
    for (let distance = 0; distance < course.length; distance += 0.3)
    {
        const { x, z, yaw } = course.at(distance);
        assert.ok(ground.height(x, z) + trailLift > terrain.height(x, z) + 0.01, `the road stands out of the snow at ${distance} m`);
        const [ax, az] = [x + Math.cos(yaw) * 40, z - Math.sin(yaw) * 40];
        if (course.spots.every(spot => Math.hypot(spot.x - ax, spot.z - az) > 6)) {assert.equal(ground.height(ax, az), terrain.height(ax, az));}
    }
});

test("V goes round the three views and back into them from the side", () =>
{
    assert.deepEqual(["runners", "chase", "front", "side"].map(nextView), ["chase", "front", "runners", "runners"]);
});

test("the race has an address and keys of its own, but no card and no 4×4", () =>
{
    for (const { id } of drafts)
    {
        const search = `?scene=${id}&seed=1`;
        assert.ok(!scenes.some(scene => scene.id === id));
        assert.ok(!opensCards(search));
        assert.ok(readScene(search)?.race);
        assert.equal(chooseVehicle(fullSearch(search), readSettings(fullSearch(search))), undefined);
        assert.equal(shortSearch(fullSearch(search)), search);
    }
    assert.ok(keyRows({ offroad: false, map: true, hud: true, axe: false, race: true }).anytime.some(([, key]) => key === "N"));
});
