import assert from "node:assert/strict";
import { test } from "node:test";

import { createLine, findBends, gradeOf } from "../src/bends.ts";
import { roadAheadPart, steadyMetres } from "../src/hud-road-ahead.ts";
import { looks } from "../src/looks.ts";
import { createRoadFollower } from "../src/road-ahead.ts";
import { roadGraph } from "../src/road-graph.ts";
import { createTerrain } from "../src/terrain.ts";

const { links } = createTerrain(1);
const link = (name, ...path) => ({ name, width: 5, condition: "smooth", path });
const lineOf = corners =>
{
    const line = createLine();
    for (const corner of corners) {line.add(corner);}
    line.finish();
    return line.points;
};
const bendsOf = corners => findBends(lineOf(corners)).map(({ right, grade }) => `${right ? "R" : "L"}${grade}`);
/** The bends ahead in short, like "R2". */
const calls = ahead => ahead.bends.map(({ right, grade }) => `${right ? "R" : "L"}${grade}`);
const north = 0;
const south = Math.PI;
const east = -Math.PI / 2;
const west = Math.PI / 2;

test("corner numbers rise from tight to nearly straight", () =>
{
    assert.deepEqual([10, 25, 40, 60, 100, 160].map(gradeOf), [1, 2, 3, 4, 5, 6]);
    /** A corner that turns right by this many degrees between two long straights. */
    const corner = degrees => [[0, 0], [0, -200], [200 * Math.sin(degrees * Math.PI / 180), -200 - 200 * Math.cos(degrees * Math.PI / 180)]];
    const grades = [150, 90, 60, 45, 30].map(degrees => bendsOf(corner(degrees)));
    assert.ok(grades.every(bends => bends.length === 1 && bends[0].startsWith("R")), grades.join(" "));
    const numbers = grades.map(([bend]) => Number(bend[1]));
    assert.deepEqual(numbers, numbers.toSorted());
    assert.equal(numbers[0], 1);
    assert.ok(numbers.at(-1) >= 5);
    assert.deepEqual(bendsOf(corner(5)), [], "a kink nobody steers for is no bend");
});

test("a bend mirrors, and reads the same from both ends", () =>
{
    const corners = [[0, 0], [0, -150], [100, -250], [100, -400]];
    const there = bendsOf(corners);
    assert.equal(there.length, 2);
    const swap = bend => (bend.startsWith("R") ? "L" : "R") + bend[1];
    assert.deepEqual(bendsOf(corners.map(([x, z]) => [-x, z])), there.map(swap));
    assert.deepEqual(bendsOf(corners.toReversed()), there.toReversed().map(swap));
});

test("points already on a line stay put as it grows", () =>
{
    const line = createLine();
    for (const corner of [[0, 0], [0, -100], [80, -160]]) {line.add(corner);}
    const before = line.points.map(point => [...point]);
    line.add([200, -160]);
    assert.ok(line.points.length > before.length);
    assert.deepEqual(line.points.slice(0, before.length), before);
});

test("the links meet where they share a corner or one starts beside another's", () =>
{
    const ways = roadGraph(links);
    const at = (x, z) => ways.find(({ from }) => Math.hypot(from.at[0] - x, from.at[1] - z) < 0.1)?.from.ways.map(way => way.link).sort();
    assert.deepEqual(at(0, 68), ["ford", "straight", "straight"]);
    assert.deepEqual(at(0, 360), ["marsh", "marsh", "straight", "straight"]);
    assert.deepEqual(at(65, -298), ["cut", "cut", "north", "north"]);
    assert.deepEqual(at(830, 520), ["Selkätie", "east", "east", "marsh"]);
    assert.deepEqual(at(0, 25), ["bend", "straight"]);
    assert.ok(ways.every(way => way.back.back === way && way.back.from === way.to));
    // Pieces that cross without sharing a corner would be a junction the graph misses.
    const pieces = ways.filter((_, i) => i % 2 === 0).flatMap(({ path }) => path.slice(1).map((b, i) => [path[i], b]));
    const side = ([ax, az], [bx, bz], [cx, cz]) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    const crossing = ([a, b], [c, d]) => side(a, b, c) * side(a, b, d) < -1e-6 && side(c, d, a) * side(c, d, b) < -1e-6;
    assert.equal(pieces.filter((one, i) => pieces.slice(i + 1).some(other => crossing(one, other))).length, 0);
});

test("the road goes on through links that join end to end, both ways", () =>
{
    const there = createRoadFollower(links).follow(0, 40, north);
    assert.deepEqual(calls(there), ["R2", "L2"]);
    assert.ok(there.bends[0].start > 40 && there.bends[0].start < 65, `${there.bends[0].start}`);
    const back = createRoadFollower(links).follow(42, -95, south);
    assert.deepEqual(calls(back), ["R2", "L2"]);
    assert.ok(back.line.at(-1)[1] > 60, "past the bend's end onto the straight");
});

test("turning round turns the road round, once", () =>
{
    const { follow } = createRoadFollower(links);
    let turns = 0;
    let last;
    for (let i = 0; i <= 200; i++)
    {
        // Wavering on the way.
        const { line } = follow(0, 200, north + Math.PI * i / 200 + 0.15 * Math.sin(i));
        const heading = Math.sign(line[1][1] - line[0][1]);
        if (last && heading !== last) {turns++;}
        last = heading;
    }
    assert.equal(turns, 1);
    assert.equal(last, 1);
});

test("at a junction the straight road is planned until the vehicle turns towards another", () =>
{
    const { follow } = createRoadFollower([link("main", [0, 100], [0, 0], [0, -300]), link("side", [0, 0], [300, 0])]);
    const far = follow(0, 60, north - 0.5);
    assert.deepEqual(calls(far), [], "too far away to pick a side road");
    assert.equal(far.stubs.length, 1);
    const near = follow(0, 12, north);
    assert.deepEqual(calls(near), []);
    assert.deepEqual(calls(follow(0, 12, north - 0.9)), ["R2"]);
    // Between the two the choice holds.
    assert.deepEqual(calls(follow(0, 12, north - 0.55)), ["R2"]);
    assert.deepEqual(calls(follow(0, 12, north)), []);
    assert.deepEqual(calls(follow(0, 12, north - 0.55)), []);
    // Down the side road, the other two are behind.
    const side = follow(40, 0, east);
    assert.ok(side.line.at(-1)[0] > 240);
    assert.equal(side.stubs.length, 0);
});

test("a junction with no way straight on takes one of the two, and the other when steered for", () =>
{
    const { follow } = createRoadFollower([link("main", [0, 100], [0, 0]), link("cross", [-300, 0], [0, 0], [300, 0])]);
    const [first] = calls(follow(0, 60, north));
    assert.match(first, /^[LR]2$/);
    for (let i = 0; i < 40; i++) {assert.deepEqual(calls(follow(0, 40 - i / 2, north + 0.1 * Math.sin(i))), [first]);}
    assert.deepEqual(calls(follow(0, 15, east)), ["R2"]);
    assert.deepEqual(calls(follow(0, 15, west)), ["L2"]);
});

test("a road that ends stops the line", () =>
{
    const { follow } = createRoadFollower([link("track", [0, 100], [0, 0])]);
    const { line, bends } = follow(0, 50, north);
    assert.ok(line.at(-1)[1] >= 0 && line.at(-1)[1] < 6, `${line.at(-1)}`);
    assert.deepEqual(bends, []);
    assert.ok(follow(0, 0, north).line.length >= 1);
    assert.ok(follow(0, -3, north).line.length >= 1);
});

test("off the road nothing is ahead, with a gap between losing it and finding it", () =>
{
    const { follow } = createRoadFollower(links);
    // The straight is 6 m wide.
    assert.ok(follow(0, 200, north));
    assert.ok(follow(9, 200, north));
    assert.equal(follow(12, 200, north), undefined);
    assert.equal(follow(9, 200, north), undefined);
    assert.ok(follow(6, 200, north));
    assert.equal(follow(950, 950, north), undefined, "beyond the outermost road");
    // Put back somewhere else.
    assert.ok(follow(-810, 0, north).line.at(-1)[1] < -190);
});

/** Drives along a route's own line for a distance, weaving a little, and returns the bends called in turn. */
function drive(x, z, yaw, metres)
{
    const { follow } = createRoadFollower(links);
    const called = [];
    let last = Infinity;
    for (let i = 0; i < metres; i++)
    {
        const ahead = follow(x, z, yaw + 0.12 * Math.sin(i / 5));
        assert.ok(ahead, `lost the road at ${x}, ${z}`);
        const [bend] = ahead.bends;
        const name = bend ? calls(ahead)[0] : "straight";
        if (name !== called.at(-1) || (bend && bend.apex > last + 20)) {called.push(name);}
        last = bend?.apex ?? Infinity;
        const [tx, tz] = ahead.line[1];
        yaw = Math.atan2(x - tx, z - tz);
        x -= Math.sin(yaw);
        z -= Math.cos(yaw);
    }
    return called;
}

test("each bend is called once while driving, without going back to one behind", () =>
{
    assert.deepEqual(drive(0, 200, north, 380).slice(0, 3), ["R2", "L2", "straight"]);
    // All the way round the outer roads and past every side road.
    const lap = drive(0, 790, west, 5000);
    assert.ok(lap.length > 8 && lap.length < 24, lap.join(" "));
});

test("the printed distance holds until it is clearly another", () =>
{
    assert.equal(steadyMetres(undefined, 84), 80);
    assert.equal(steadyMetres(80, 75), 80);
    assert.equal(steadyMetres(80, 73), 70);
    assert.equal(steadyMetres(undefined, 2), 10);
});

test("the part shows in the chase view on a road and keeps its last call off it", () =>
{
    const drawing = roadAheadPart.create({ terrain: { links } });
    const read = (changes, minimal = false) => drawing.read({ vehicle: { occupied: true, camera: "chase", x: 0, z: 40, yaw: north, ...changes }, look: looks.blend, minimal, sweep: 1, step: 0 });
    const { call, line, near, grades } = JSON.parse(read({}));
    assert.deepEqual([call.grade, call.right], [2, true]);
    assert.ok(near < line.length && line[1][1] < line[0][1], "up is forwards");
    assert.equal(grades.length, 1);
    assert.equal(read({}), read({ x: 0.001 }), "a change nobody can see redraws nothing");
    assert.deepEqual(JSON.parse(read({}, true)), call);
    for (const changes of [{ occupied: false }, { camera: "cockpit" }, { x: 40 }]) {assert.equal(read(changes), undefined);}
    const [left, top, right, bottom] = drawing.box;
    for (let i = 0; i < 40; i++)
    {
        const { line: points, stubs } = JSON.parse(read({ yaw: i * Math.PI / 20 }));
        assert.ok([points, ...stubs].flat().every(([x, y]) => x > left && x < right && y > top && y < bottom));
    }
});
