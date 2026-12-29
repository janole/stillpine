import assert from "node:assert/strict";
import { test } from "node:test";

import { surveyCourse } from "../src/race-course.ts";
import { linePull, restingTeam, softness, stepTeam, teamStep, teamTable } from "../src/sled-team.ts";
import { startTeam } from "../src/team-clock.ts";
import { createTerrain } from "../src/terrain.ts";

const forests = [1, 2].map(seed =>
{
    const terrain = createTerrain(seed, "shelf");
    return { seed, terrain, course: surveyCourse(terrain) };
});
const [first] = forests;
const still = { kick: false, mat: false, brake: false };
const speedOf = ({ vx, vz }) => Math.hypot(vx, vz);
const turned = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** What must hold after every step, whatever the driver does. */
function sound(state, label)
{
    const { lead, wheel, sled } = state;
    for (const value of [lead.distance, lead.speed, wheel.distance, wheel.speed, ...lead.travelled, ...wheel.travelled, ...Object.values(sled), state.tension, state.leadTension, state.line])
    {
        assert.ok(Number.isFinite(value), `${label}: not a number`);
    }
    const at = `${label} at ${lead.distance.toFixed(1)} m`;
    assert.ok(state.tension >= 0 && state.leadTension >= 0, `${at}: a line pushes`);
    assert.ok(state.line >= teamTable.line || state.tension === 0, `${at}: a slack line pulls`);
    assert.ok(state.line < teamTable.line + 0.3, `${at}: the line gives ${state.line} m`);
    assert.ok(state.clearance > 0, `${at}: the sled touches a dog`);
    assert.ok(lead.distance - wheel.distance > 2 * teamTable.dogReach, `${at}: the pairs run into each other`);
    assert.ok(lead.speed >= 0 && wheel.speed >= 0, `${at}: dogs run backwards`);
}

/** Runs a team under a driver, a function of the state, until `done`. */
function race({ course, terrain, seed }, driver, { from, done = state => state.lead.distance >= course.length, each } = {})
{
    let state = restingTeam(course, terrain, from);
    while (!done(state))
    {
        assert.ok(state.steps < 60 * 900, "the team never gets there");
        state = stepTeam(course, terrain, state, { ...still, ...driver(state) });
        sound(state, `seed ${seed}`);
        each?.(state);
    }
    return state;
}

/** Gives the right call `before` metres ahead of each turn. */
const calling = (course, before) => ({ lead, heard }) =>
{
    const next = course.junctions[heard.junction];
    return { call: next && next.call !== "straight" && heard.call !== next.call && lead.distance >= next.distance - before ? next.call : undefined };
};
const settling = state => ({ mat: state.line < teamTable.line - 0.1 });

test("the lines only pull, harder the further they stretch", () =>
{
    assert.equal(linePull(-0.4, 5), 0);
    assert.equal(linePull(0, 5), 0);
    assert.equal(linePull(0.01, -5), 0);
    let last = 0;
    for (let stretch = 0.01; stretch < 0.3; stretch += 0.01)
    {
        const pull = linePull(stretch, 0);
        assert.ok(pull > last);
        last = pull;
    }
    assert.equal(softness(0), 0);
    assert.equal(softness(-teamTable.soft), 1);
});

test("a team at rest leans in and gets going", () =>
{
    const { course, terrain } = first;
    let state = restingTeam(course, terrain);
    assert.equal(speedOf(state.sled), 0);
    let taut = 0;
    for (let i = 0; i < 60 * 10; i++)
    {
        state = stepTeam(course, terrain, state, still);
        sound(state, "from rest");
        if (state.tension > 0) {taut++;}
    }
    assert.ok(taut > 60 * 9, "the line hangs slack from the start");
    assert.ok(state.lead.speed > 6 && Math.abs(speedOf(state.sled) - state.wheel.speed) < 0.3);
    // Both pairs carry the load.
    assert.ok(Math.abs(state.lead.load - state.wheel.load) < 1e-6 && state.lead.load > 20);
});

test("the sled gains on the team downhill, and the mat holds it back", () =>
{
    for (const forest of forests)
    {
        const { course } = forest;
        const steep = course.spots.filter(({ distance }) => distance > 100 && distance < 215 || distance > 400 && distance < 1400).reduce((a, b) => b.grade < a.grade ? b : a).distance;
        const ride = driver =>
        {
            let [slack, closest] = [0, Infinity];
            race(forest, driver, { from: Math.max(0, steep - 150), done: state => state.lead.distance > steep + 40, each: state =>
            {
                if (state.lead.distance < steep - 40) {return;}
                if (state.line < teamTable.line) {slack++;}
                closest = Math.min(closest, state.clearance);
            } });
            return { slack, closest };
        };
        const [free, held] = [ride(() => ({})), ride(({ lead }) => ({ mat: lead.distance > steep - 45 }))];
        assert.ok(free.slack > 30, `seed ${forest.seed}: the line stays taut on ${course.at(steep).grade}`);
        assert.ok(held.slack < free.slack / 2, `seed ${forest.seed}: the mat does not hold the sled`);
        assert.ok(held.closest > free.closest);
    }
});

test("the brake stops the team wherever it is, holds it there and lets it go again", () =>
{
    for (const { seed, course, terrain } of forests)
    {
        let state = restingTeam(course, terrain);
        const step = input =>
        {
            state = stepTeam(course, terrain, state, { ...still, ...input });
            sound(state, `seed ${seed}, braking`);
        };
        while (state.lead.distance < 2200)
        {
            for (let i = 0; i < 60 * 12; i++) {step({});}
            const { distance } = state.lead;
            assert.ok(state.lead.speed > 1.5, `seed ${seed}: no restart before ${distance} m`);
            for (let i = 0; i < 60 * 4; i++) {step({ brake: true });}
            const { x, z } = state.sled;
            assert.ok(speedOf(state.sled) < 0.02 && state.lead.speed < 0.02, `seed ${seed}: still moving at ${distance} m`);
            for (let i = 0; i < 60 * 5; i++) {step({ brake: true });}
            assert.ok(Math.hypot(state.sled.x - x, state.sled.z - z) < 0.02, `seed ${seed}: the sled creeps at ${distance} m`);
        }
    }
});

test("both turns swing the leaders round first and the sled after them", () =>
{
    for (const forest of forests)
    {
        const { course, seed } = forest;
        for (const { distance, call } of course.junctions.slice(0, 2))
        {
            const [before, after] = [course.at(distance - 12).yaw, course.at(distance + 12).yaw];
            const turn = turned(before, after);
            assert.equal(turn > 0, call === "left");
            let there;
            const start = {};
            const end = race(forest, calling(course, 45), { from: distance - 80, done: state => state.lead.distance > distance + 25, each: state =>
            {
                if (state.lead.distance < distance - 10) {Object.assign(start, state);}
                // The leaders are round once the course no longer bends under them.
                const left = turned(course.at(state.lead.distance).yaw, after);
                if (!there && state.lead.distance > distance && Math.abs(left) < 0.1) {there = state;}
            } });
            const label = `seed ${seed}, ${call}`;
            // The first turn is so tight that the sled still points down the approach. The second is wider than the team is long.
            assert.ok(Math.abs(turned(before, there.sled.yaw)) < Math.abs(turn) * (call === "right" ? 0.33 : 0.65), `${label}: the sled has turned by ${turned(before, there.sled.yaw)} already`);
            assert.ok(Math.abs(turned(after, end.sled.yaw)) < 0.35, `${label}: the sled does not follow`);
            // Each dog runs its own line, the inner one a shorter one.
            for (const pair of ["lead", "wheel"])
            {
                const [left, right] = end[pair].travelled.map((run, i) => run - start[pair].travelled[i]);
                const wide = 2 * teamTable.abreast * Math.abs(turn);
                assert.ok(Math.abs((call === "left" ? right - left : left - right) - wide) < 0.1, `${label}: ${left} m and ${right} m`);
            }
        }
    }
});

test("late, wrong and missing calls cost time, and the team takes the marked turn", () =>
{
    for (const forest of forests)
    {
        const { course, seed } = forest;
        for (const { distance, call } of course.junctions.slice(0, 2))
        {
            const time = driver => race(forest, state => ({ ...settling(state), ...driver(state) }), { from: distance - 100, done: ({ lead }) => lead.distance > distance + 100 }).steps * teamStep;
            const wrong = call === "left" ? "right" : "left";
            const [early, late, missed, misled, corrected] = [
                time(calling(course, 45)), time(calling(course, 12)), time(() => ({})),
                time(({ lead }) => ({ call: lead.distance > distance - 45 ? wrong : undefined })),
                time(({ lead }) => ({ call: lead.distance > distance - 40 ? call : lead.distance > distance - 48 ? wrong : undefined })),
            ];
            const label = `seed ${seed}, ${call}: ${[early, late, missed, misled, corrected].map(seconds => seconds.toFixed(2)).join(", ")} s`;
            assert.ok(late > early + 0.3, label);
            assert.ok(missed > late + 1, label);
            assert.ok(misled > late + 1, label);
            assert.ok(Math.abs(corrected - early) < 0.3, label);
        }
        // Straight over the last crossing, silence is right and a call can be taken back.
        const { distance } = course.junctions[2];
        const time = driver => race(forest, driver, { from: distance - 100, done: ({ lead }) => lead.distance > distance + 50 }).steps * teamStep;
        const silent = time(() => ({}));
        let calls = 0;
        const taken = time(({ lead }) => ({ call: calls === 0 && lead.distance > distance - 48 && ++calls ? "left" : calls === 1 && lead.distance > distance - 42 && ++calls ? "right" : undefined }));
        assert.ok(time(({ lead }) => ({ call: lead.distance > distance - 45 ? "left" : undefined })) > silent + 1);
        assert.ok(Math.abs(taken - silent) < 0.3);
    }
});

test("a call counts once, only while the leaders listen and until they commit", () =>
{
    const { course, terrain } = first;
    const [{ distance }] = course.junctions;
    let state = restingTeam(course, terrain, distance - 80);
    const until = (metres, input) =>
    {
        while (state.lead.distance < metres) {state = stepTeam(course, terrain, state, { ...still, ...input });}
        return state.heard;
    };
    assert.equal(until(distance - 60, { call: "right" }).accepted, 0);
    until(distance - 45, {});
    assert.deepEqual(until(distance - 30, { call: "right" }), { junction: 0, call: "right", listening: true, committed: false, accepted: 1 });
    until(distance - 7, {});
    assert.deepEqual(until(distance - 2, { call: "left" }), { junction: 0, call: "right", listening: false, committed: true, accepted: 1 });
    assert.equal(until(distance + 20, {}).junction, 1);
});

test("a run takes about five minutes, and no key held down wins it, and kicking on the rises does", () =>
{
    for (const forest of forests)
    {
        const { course, seed } = forest;
        const call = calling(course, 45);
        const time = driver => race(forest, state => ({ ...call(state), ...driver(state) })).steps * teamStep;
        const rises = ({ lead, breath }) => course.at(lead.distance).grade > 0.02 && lead.speed < 8.2 && breath > 0.4;
        const clean = time(state => ({ ...settling(state), kick: rises(state) }));
        const [kicking, resting, dragging, careless] = [time(state => ({ ...settling(state), kick: true })), time(settling), time(() => ({ mat: true })), time(state => ({ kick: rises(state) }))];
        const label = `seed ${seed}: ${clean.toFixed(1)} s, kicking ${kicking.toFixed(1)} s, never kicking ${resting.toFixed(1)} s, on the mat ${dragging.toFixed(1)} s, never on it ${careless.toFixed(1)} s`;
        assert.ok(clean > 280 && clean < 315, label);
        assert.ok(kicking > clean + 5, label);
        assert.ok(resting > clean + 2, label);
        assert.ok(dragging > clean + 60, label);
        assert.ok(careless > clean + 1, label);
    }
});

test("a careless driver never gets the sled among the dogs, and all stop on the course", () =>
{
    for (const forest of forests)
    {
        let seed = 7;
        const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
        for (let i = 0; i < 6; i++)
        {
            let [until, input] = [0, {}];
            const end = race(forest, ({ steps }) =>
            {
                if (steps >= until)
                {
                    input = { kick: random() < 0.5, mat: random() < 0.3, brake: random() < 0.12 * (i % 3) };
                    until = steps + random() * 240;
                }
                return { ...input, call: random() < 0.02 ? random() < 0.5 ? "left" : "right" : undefined };
            }, { done: ({ lead }) => lead.distance > forest.course.length + 30 });
            const { course, terrain } = forest;
            let state = end;
            for (let step = 0; step < 60 * 60; step++)
            {
                state = stepTeam(course, terrain, state, still);
                sound(state, `seed ${forest.seed}, stopping`);
            }
            assert.ok(state.lead.speed < 0.05 && speedOf(state.sled) < 0.05 && state.lead.distance < course.to, `the team ends at ${state.lead.distance} m`);
        }
    }
});

test("timed inputs give the same steps at any frame rate", () =>
{
    const { course, terrain } = first;
    const from = course.junctions[0].distance - 90;
    // Between frames, on one, and a tap too short for a frame.
    const events = [
        { at: 0, control: "brake", down: true }, { at: 0.5, control: "brake", down: false },
        { at: 1.234, control: "kick", down: true }, { at: 1.2345, control: "kick", down: false },
        { at: 11.0121, call: "left" }, { at: 12.4, call: "right" },
        { at: 14.301, control: "mat", down: true }, { at: 16.777, control: "mat", down: false },
        { at: 25, control: "brake", down: true }, { at: 28.55, control: "brake", down: false },
    ];
    const film = rate =>
    {
        const clock = startTeam(course, terrain, from);
        const states = [];
        let next = 0;
        for (let frame = 1; frame <= 40 * rate; frame++)
        {
            const now = frame / rate;
            while (events[next]?.at <= now) {clock.give(events[next++]);}
            clock.run(now, state => states.push(state));
        }
        return states;
    };
    const [slow, middle, fast] = [30, 60, 120].map(film);
    assert.equal(slow.length, 2400);
    assert.deepEqual(slow, middle);
    assert.deepEqual(fast, middle);
    assert.ok(middle.some(({ push }) => push > 0), "the tap is lost");
    assert.equal(middle.at(-1).heard.accepted, 2);
});

test("poses run smoothly between the steps", () =>
{
    const { course, terrain } = first;
    const clock = startTeam(course, terrain, course.junctions[0].distance - 40);
    clock.give({ at: 0, call: "right" });
    let last;
    for (let frame = 1; frame <= 144 * 15; frame++)
    {
        const now = frame / 144;
        clock.run(now);
        const { dogs, sled } = clock.pose(now);
        assert.equal(dogs.length, 4);
        const bodies = [...dogs, sled];
        for (const [i, body] of bodies.entries())
        {
            if (!last) {break;}
            const moved = Math.hypot(body.x - last[i].x, body.z - last[i].z);
            // At most 9 m/s, and never a jump back to an earlier step.
            assert.ok(moved < 9 / 144, `body ${i} jumps ${moved} m`);
            assert.ok(Math.abs(turned(last[i].yaw, body.yaw)) < 0.03);
            assert.ok(i === 4 || body.travelled >= last[i].travelled - 1e-9);
        }
        last = bodies;
    }
});
