import assert from "node:assert/strict";
import { test } from "node:test";

import { footfall } from "../src/gait.ts";
import { filled } from "../src/snow-tracks.ts";
import { createTraces, traceShapes, traceSize, wheelTraces } from "../src/traces.ts";

// What passes over soft ground leaves a bounded list of marks that join up and follow what made them.

const all = traces => Array.from({ length: traces.count() }, (_, i) => Array.from(traces.marks.subarray(i * traceSize, (i + 1) * traceSize)));
const rolled = traces => all(traces).filter(mark => mark[11] === traceShapes.tyre.kind);
const near = (a, b) => Math.abs(a - b) < 1e-3;
/** Rolls around a circle, a point for each of `angles`. */
const circle = (traces, angles, radius = 6) =>
{
    for (const a of angles) {traces.roll("FL", "tyre", { x: radius * Math.cos(a), z: radius * Math.sin(a), dx: -Math.sin(a), dz: Math.cos(a), half: 0.16 });}
};

test("the stretches of a bend share their edges, and a straight takes few", () =>
{
    const bend = createTraces();
    circle(bend, Array.from({ length: 100 }, (_, i) => i * 0.02));
    const pieces = rolled(bend);
    assert.ok(pieces.length > 20);
    for (const [i, piece] of pieces.entries())
    {
        const next = pieces[i + 1];
        if (!next) {continue;}
        assert.ok([0, 1].every(k => near(piece[2 + k], next[k])), "end to start");
        assert.ok([0, 1].every(k => near(piece[6 + k], next[4 + k])), "the same edge");
        assert.ok(near(piece[10] + piece[9], next[10]), "the tread runs on");
    }
    const straight = createTraces();
    for (let i = 0; i <= 300; i++) {straight.roll("FL", "tyre", { x: i * 0.1, z: 0, dx: 1, dz: 0, half: 0.16 });}
    assert.ok(rolled(straight).length < 25);
    assert.ok(near(rolled(straight).at(-1)[2], 30), "up to where the tyre is");
});

test("turning back, a hop and a jump elsewhere start new stretches", () =>
{
    const traces = createTraces();
    const roll = (x, dx) => { traces.roll("FL", "tyre", { x, z: 0, dx, dz: 0, half: 0.16 }); };
    for (const x of [0, 0.2, 0.4]) {roll(x, 1);}
    for (const x of [0.3, 0.1]) {roll(x, -1);}
    assert.equal(rolled(traces).length, 2);
    traces.lift("FL");
    roll(1.5, 1);
    roll(1.8, 1);
    roll(50, 1);
    roll(50.2, 1);
    const pieces = rolled(traces);
    assert.equal(pieces.length, 4);
    assert.ok(pieces.every(piece => piece[9] < 1), "nothing spans the gaps");
});

test("the list stays bounded, in order, and keeps the newest", () =>
{
    const traces = createTraces(50);
    for (let i = 0; i < 1000; i++)
    {
        traces.step({ x: i, z: 0, yaw: 0, side: 1 });
        traces.roll("FL", "tyre", { x: i, z: 1, dx: 1, dz: 0, half: 0.16 });
        assert.ok(traces.count() <= 100);
    }
    const steps = all(traces).filter(mark => mark[11] === traceShapes.boot.kind).map(([x]) => x);
    assert.equal(steps.at(-1), 999);
    assert.deepEqual(steps, steps.toSorted((a, b) => a - b));
    assert.ok(rolled(traces).every(piece => piece[9] < 1.6));
});

test("only what changed is passed on, and a cleared list starts afresh", () =>
{
    const traces = createTraces();
    traces.step({ x: 0, z: 0, yaw: 0, side: 1 });
    assert.equal(traces.takeDirty(), 0);
    assert.equal(traces.takeDirty(), 1);
    traces.roll("FL", "tyre", { x: 0, z: 0, dx: 1, dz: 0, half: 0.16 });
    traces.takeDirty();
    traces.roll("FL", "tyre", { x: 0.3, z: 0, dx: 1, dz: 0, half: 0.16 });
    assert.equal(traces.takeDirty(), 2, "the stretch that grew");
    traces.heal(0.5);
    const before = traces.version();
    traces.clear();
    assert.deepEqual([traces.count(), traces.healed()], [0, 0]);
    assert.ok(traces.version() > before);
    traces.step({ x: 0, z: 0, yaw: 0, side: 1 });
    assert.equal(traces.takeDirty(), 0);
});

test("wheels mark the ground only where they touch and move", () =>
{
    const traces = createTraces();
    const feed = wheelTraces(traces);
    const wheel = (tread, run = 1) => { feed({ run, read: () => ({ kind: "offroad", wheels: [{ label: "FL", tread: tread && { y: 0, ax: 0, az: -1, road: 0, speed: 0, drift: 0, x: 0, z: 0, ...tread } }] }) }); };
    wheel({});
    wheel(undefined);
    assert.equal(traces.count(), 0, "parked or in the air");
    for (let i = 0; i < 5; i++) {wheel({ z: -i * 0.2, road: 12, speed: 12 });}
    wheel(undefined);
    wheel({ z: -1.6, road: 12, speed: 12 });
    wheel({ z: -1.8, road: 12, speed: 12 });
    assert.equal(rolled(traces).length, 2, "nothing below the hop");
    wheel(undefined);
    wheel({ z: -2.2, road: 12, speed: 12 });
    assert.equal(rolled(traces).length, 2, "a skip over a bump leaves no gap");
    wheel({ z: -2.3, road: 12, speed: 12 }, 2);
    assert.equal(rolled(traces).length, 3, "a new run");

    traces.clear();
    for (let i = 0; i < 30; i++) {wheel({ speed: 9 }, 2);}
    assert.ok(rolled(traces)[0][13] > 0.9, "it digs on the spot");
    traces.clear();
    for (let i = 0; i < 4; i++) {wheel({ x: 0.2 * i, road: 0, speed: 0, drift: 12 }, 2);}
    const slide = rolled(traces).at(-1);
    assert.ok(slide[2] > slide[0] && near(slide[7], 1), "sideways along its slide");
});

test("feet land to their side with the toes along the gaze, whatever the way", () =>
{
    for (const yaw of [0, 1, -2.5])
    {
        const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
        for (const step of [4, 5])
        {
            const foot = footfall({ x: 3, z: 7, yaw }, { x: fx * 0.02, z: fz * 0.02 }, step);
            const right = (foot.x - 3) * Math.cos(yaw) - (foot.z - 7) * Math.sin(yaw);
            assert.ok(near(right, step === 4 ? 0.1 : -0.1));
            assert.equal(foot.side, step === 4 ? 1 : -1);
            const ahead = (foot.x - 3) * fx + (foot.z - 7) * fz;
            assert.ok(near(ahead, 0.05), "heel just ahead of the body");
        }
    }
});

test("fresh snow fills a mark in minutes, and still air never does", () =>
{
    assert.equal(filled(1000, 0), 0);
    assert.ok(near(filled(150, 1), 1));
    assert.ok(filled(300, 0.05) > 0.2 && filled(300, 0.05) < 0.6);
});
