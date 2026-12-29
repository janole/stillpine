import assert from "node:assert/strict";
import { test } from "node:test";

import { deadwoodSolids, placeDeadwood } from "../src/deadwood.ts";
import { trunkSolids } from "../src/forest-solids.ts";
import { surveyCourse } from "../src/race-course.ts";
import { dogPlace, restingTeam, stepTeam } from "../src/sled-team.ts";
import { createTerrain } from "../src/terrain.ts";
import { span, tileAt, treesNear } from "../src/world-tile.ts";

const forests = [1, 2].map(seed =>
{
    const terrain = createTerrain(seed, "shelf");
    return { seed, terrain, course: surveyCourse(terrain) };
});
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The colliders around a point as [x, z, radius], logs as a row of circles. */
function solidsOf(terrain)
{
    const tiles = new Map();
    return (x, z) =>
    {
        const tile = tileAt(terrain, x, z);
        const key = `${tile.x},${tile.z}`;
        if (!tiles.has(key))
        {
            const trees = treesNear(terrain, tile);
            const wood = [-1, 0, 1].flatMap(i => [-1, 0, 1].flatMap(j =>
            {
                const beside = tileAt(terrain, tile.x + (i + 0.5) * span, tile.z + (j + 0.5) * span);
                return deadwoodSolids(placeDeadwood(terrain, beside, span, treesNear(terrain, beside), terrain.height));
            }));
            tiles.set(key, [
                ...trunkSolids(trees, terrain.height).map(trunk => [trunk.x, trunk.z, trunk.bottomRadius]),
                ...wood.flatMap(piece => piece.kind === "stump" ? [[piece.x, piece.z, piece.radius]] :
                    Array.from({ length: 9 }, (_, i) => [piece.from[0] + (piece.to[0] - piece.from[0]) * i / 8, piece.from[2] + (piece.to[2] - piece.from[2]) * i / 8, piece.radii[0]])),
            ]);
        }
        return tiles.get(key);
    };
}

test("the course follows its ways right, left and straight on", () =>
{
    for (const { course } of forests)
    {
        const { ways, junctions, spots, length } = course;
        assert.deepEqual(ways.map(({ link }) => link), ["Länsiraja", "Haukitie", "west", "west"]);
        for (const [i, way] of ways.slice(1).entries()) {assert.equal(way.from, ways[i].to, `${way.link} does not go on from ${ways[i].link}`);}
        assert.deepEqual(junctions.map(({ call }) => call), ["right", "left", "straight"]);
        assert.deepEqual(junctions.map(({ at }) => at), [[-1810, 640], [-810, 360], [-810, -300]]);
        // North up to the first turn, east along Haukitie, north again to the finish.
        const [first, second, crossing] = junctions;
        assert.ok(Math.cos(course.at(first.distance - 30).yaw) > 0.9);
        assert.ok(-Math.sin(course.at(first.distance + 30).yaw) > 0.9);
        assert.ok(-Math.sin(course.at(second.distance - 30).yaw) > 0.9);
        for (const distance of [second.distance + 30, crossing.distance, length]) {assert.ok(Math.cos(course.at(distance).yaw) > 0.999);}
        // One unbroken line without kinks.
        for (let i = 1; i < spots.length; i++)
        {
            const [a, b] = [spots[i - 1], spots[i]];
            const step = b.distance - a.distance;
            assert.ok(apart(a, b) <= step + 1e-9 && apart(a, b) > step * 0.98, `a gap at ${b.distance} m`);
            assert.ok(Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))) < 0.25, `a kink at ${b.distance} m`);
        }
    }
});

test("the measured course places every junction, sign and split", () =>
{
    for (const { course } of forests)
    {
        const { junctions, signs, splits, length, from, to } = course;
        // The survey along the unrounded roads was 2397 m. Rounding the corners takes 5 m off.
        assert.equal(length.toFixed(1), "2392.1");
        assert.deepEqual([from, to - length], [-20, 80]);
        const [first, second, crossing] = junctions.map(({ distance }) => distance);
        assert.deepEqual([first, second, crossing].map(distance => distance.toFixed(1)), ["248.8", "1493.1", "2152.1"]);
        assert.ok(length - second > 890, "the finish needs a long straight");
        assert.deepEqual(splits, [first + 20, second + 20]);
        const placed = kind => signs.filter(sign => sign.kind === kind);
        assert.deepEqual(placed("turn").map(({ distance, side }) => [distance, side]), [[first - 20, "right"], [second - 20, "left"]]);
        assert.deepEqual(placed("straight").map(({ distance }) => distance), [first + 20, second + 20, crossing - 20]);
        assert.deepEqual(placed("distance").map(({ distance, left }) => distance + left), [length]);
        assert.equal(placed("lesson").length, 1);
        const [caution, ...more] = placed("caution");
        assert.ok(caution.distance > first && caution.distance < second && more.length === 0);
        for (let i = 1; i < signs.length; i++) {assert.ok(signs[i].distance > signs[i - 1].distance);}
        for (const sign of signs)
        {
            const line = course.at(sign.distance);
            const across = (sign.x - line.x) * Math.cos(line.yaw) - (sign.z - line.z) * Math.sin(line.yaw);
            assert.equal(across > 0, sign.side === "right", `${sign.kind} at ${sign.distance} m is on the wrong side`);
        }
    }
});

test("the ground is dry and gentle from the waiting sled to the end of the run-out", () =>
{
    for (const { seed, terrain, course } of forests)
    {
        for (const { distance, x, z, grade, left, right } of course.spots)
        {
            assert.ok(terrain.shore(x, z) > 20, `seed ${seed}: water at ${distance} m`);
            assert.ok(Math.abs(grade) < 0.1, `seed ${seed}: a grade of ${grade} at ${distance} m`);
            assert.ok(Math.min(left, right) > 1.5, `seed ${seed}: no room at ${distance} m`);
        }
    }
});

test("a team and both runners stay on the road at walking and race pace", () =>
{
    for (const { seed, terrain, course } of forests)
    {
        const solids = solidsOf(terrain);
        const clear = (x, z, radius, who, at) =>
        {
            const label = `seed ${seed}: ${who} at ${at.toFixed(0)} m`;
            const road = terrain.roadAt(x, z);
            assert.ok(road.distance + radius < road.halfWidth + 0.8, `${label} is off the road`);
            assert.ok(terrain.shore(x, z) > 15, `${label} is near the water`);
            for (const [sx, sz, wide] of solids(x, z)) {assert.ok(Math.hypot(sx - x, sz - z) > wide + radius, `${label} meets a solid`);}
        };
        for (const pace of [1.4, Infinity])
        {
            const slowed = { ...course, at: distance => { const spot = course.at(distance); return { ...spot, pace: Math.min(pace, spot.pace) }; } };
            let team = restingTeam(slowed, terrain);
            let checked = -Infinity;
            while (team.lead.distance < course.length)
            {
                const next = course.junctions[team.heard.junction];
                const call = next && next.call !== "straight" && team.heard.call !== next.call ? next.call : undefined;
                team = stepTeam(slowed, terrain, team, { call, kick: false, mat: false, brake: false });
                const { lead, wheel, sled } = team;
                if (lead.distance < checked + 0.4) {continue;}
                checked = lead.distance;
                const [fx, fz] = [-Math.sin(sled.yaw), -Math.cos(sled.yaw)];
                for (const along of [-0.9, 0.9])
                {
                    const runners = [-0.3, 0.3].map(side => [sled.x + fx * along - fz * side, sled.z + fz * along + fx * side]);
                    for (const [x, z] of runners) {clear(x, z, 0.05, "a runner", checked);}
                    const [a, b] = runners.map(([x, z]) => terrain.height(x, z));
                    assert.ok(Math.abs(a - b) < 0.2, `seed ${seed}: the sled leans by ${Math.abs(a - b)} m at ${checked} m`);
                }
                for (const pair of [lead, wheel])
                {
                    for (const side of [-1, 1])
                    {
                        const dog = dogPlace(course, terrain, pair, side);
                        clear(dog.x, dog.z, 0.25, "a dog", checked);
                    }
                }
            }
        }
    }
});

test("every sign stands clear, and those before a decision show from 50 m", () =>
{
    for (const { seed, terrain, course } of forests)
    {
        const solids = solidsOf(terrain);
        const seen = (sign, from) =>
        {
            const eye = course.at(sign.distance - from);
            const [low, high] = [terrain.height(eye.x, eye.z) + 1.6, terrain.height(sign.x, sign.z) + 1.5];
            const steps = Math.ceil(apart(eye, sign) * 3);
            for (let i = 1; i < steps; i++)
            {
                const t = i / steps;
                const [x, z] = [eye.x + (sign.x - eye.x) * t, eye.z + (sign.z - eye.z) * t];
                if (terrain.height(x, z) > low + (high - low) * t - 0.1) {return false;}
                if (solids(x, z).some(([sx, sz, radius]) => Math.hypot(sx - x, sz - z) < radius + 0.1)) {return false;}
            }
            return true;
        };
        const turns = course.junctions.filter(({ call }) => call !== "straight").map(({ distance }) => distance);
        for (const sign of course.signs)
        {
            const label = `seed ${seed}: the ${sign.kind} sign at ${sign.distance.toFixed(0)} m`;
            const { distance, halfWidth } = terrain.roadAt(sign.x, sign.z);
            assert.ok(distance > halfWidth + 0.8, `${label} stands on the road`);
            assert.ok(solids(sign.x, sign.z).every(([x, z, radius]) => Math.hypot(x - sign.x, z - sign.z) > radius + (sign.kind === "lesson" ? 0.8 : 0.65)), `${label} touches a tree`);
            // The forest hides what confirms a turn until the team is through it.
            const confirms = sign.kind === "straight" && turns.some(turn => sign.distance > turn && sign.distance - turn < 25);
            const from = sign.kind === "lesson" ? 25 : confirms ? 18 : 50;
            for (let back = 5; back <= from; back++) {assert.ok(seen(sign, back), `${label} is hidden from ${back} m`);}
        }
    }
});
