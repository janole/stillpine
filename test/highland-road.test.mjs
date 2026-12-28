import assert from "node:assert/strict";
import { test } from "node:test";

import { highlandHalf, highlandPlaces, highlandRoad, landmarkBearing } from "../src/highland-road.ts";

const road = highlandRoad();
const step = 2;
const samples = Array.from({ length: Math.floor(road.length / step) + 1 }, (_, i) => ({ along: i * step, ...road.at(i * step) }));
const apart = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const { lake, ford, basin, camp } = highlandPlaces;
/** The turn in radians from one direction to another, positive to the right. */
const turned = (a, b) => Math.atan2(a.dx * b.dz - a.dz * b.dx, a.dx * b.dx + a.dz * b.dz);
const towards = (from, to) => ({ dx: (to.x - from.x) / apart(from, to), dz: (to.z - from.z) / apart(from, to) });

test("the highland links make one road of 6 to 10 km inside the square", () =>
{
    assert.ok(road.length >= 6000 && road.length <= 10_000, `${road.length} m`);
    let along = 0;
    for (const [i, { name, width, path }] of road.links.entries())
    {
        assert.ok(width >= 4.5, `${name} is ${width} m wide`);
        if (i > 0) {assert.deepEqual(path[0], road.links[i - 1].path.at(-1), `${name} starts elsewhere`);}
        for (const [j, [x, z]] of path.entries())
        {
            if (j > 0)
            {
                const piece = Math.hypot(x - path[j - 1][0], z - path[j - 1][1]);
                assert.ok(piece > 1, `${name} has a piece of ${piece} m`);
                along += piece;
            }
            assert.ok(apart(road.at(along), { x, z }) < 1e-6, `${name} is elsewhere at ${along} m`);
        }
    }
    assert.ok(Math.abs(along - road.length) < 1e-6);
    for (const { x, z, along: at } of samples) {assert.ok(Math.max(Math.abs(x), Math.abs(z)) <= highlandHalf - 150, `nears the edge at ${at} m`);}
});

test("the highland road goes on steadily, without a kink or a turn tighter than 18 m", () =>
{
    for (let i = 1; i < samples.length; i++)
    {
        const [a, b] = [samples[i - 1], samples[i]];
        // A chord is a little shorter than the road it cuts.
        assert.ok(apart(a, b) > step * 0.99 && apart(a, b) < step + 1e-6, `${apart(a, b)} m at ${b.along} m`);
        assert.ok(Math.abs(turned(a, b)) < 0.17, `a kink at ${b.along} m`);
    }
    // Over 12 m, since the arcs are made of short straight pieces.
    for (let i = 6; i + 6 < samples.length; i++)
    {
        const [a, b, c] = [samples[i - 6], samples[i], samples[i + 6]];
        const area = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / 2;
        assert.ok(apart(a, b) * apart(b, c) * apart(c, a) >= 18 * 4 * area, `too tight at ${b.along} m`);
    }
});

test("the highland road never comes near itself", () =>
{
    for (const [i, a] of samples.entries())
    {
        // Within 150 m along the road, the two ends of a hairpin may lie close.
        const close = samples.slice(i + 75).find(b => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < 40 ** 2);
        assert.ok(!close, `${a.along} m and ${close?.along} m are close`);
    }
});

test("the highland road follows its itinerary", () =>
{
    const nearest = place => samples.reduce((best, spot) => apart(spot, place) < apart(best, place) ? spot : best);
    const [start, end] = [samples[0], samples.at(-1)];
    assert.ok(start.z > lake.z + lake.radius);
    assert.ok(Math.abs(turned(start, towards(start, lake))) < 0.1, "starts facing the lake");
    assert.ok(nearest(lake).x < lake.x - lake.radius, "passes the lake's west shore");
    assert.ok(apart(nearest(lake), lake) > lake.radius + 40);
    // Both crossings are straight, from dry ground to dry ground.
    for (const [place, least] of [[ford, 40], [basin, 100]])
    {
        const wet = samples.filter(spot => apart(spot, place) < place.radius);
        assert.ok(wet.length * step > least);
        assert.equal(wet.at(-1).along - wet[0].along, (wet.length - 1) * step, "crosses once");
        const [before, after] = [road.at(wet[0].along - 40), road.at(wet.at(-1).along + 40)];
        assert.ok(Math.abs(turned(before, after)) < 1e-6);
    }
    assert.ok(nearest(lake).along < nearest(ford).along && nearest(ford).along < nearest(basin).along);
    assert.ok(nearest(ford).x < -1000 && nearest(basin).x > 0);
    assert.ok(end.dz > 0.9, "ends southwards");
    assert.ok(apart(end, camp) < 40 && apart(nearest(camp), camp) > camp.radius + 3);

    // Two hairpins on the way north, one to each side.
    const pass = samples.slice(samples.indexOf(nearest(ford)), samples.indexOf(nearest(basin)));
    const hairpins = [];
    for (let i = 0; i + 40 < pass.length; i++)
    {
        const turn = pass.slice(i, i + 40).reduce((sum, spot, j) => sum + turned(spot, pass[i + j + 1]), 0);
        if (Math.abs(turn) > 2 && hairpins.at(-1) !== Math.sign(turn)) {hairpins.push(Math.sign(turn));}
    }
    assert.deepEqual(hairpins, [-1, 1]);
});

test("each highland drive starts dry, with room behind and ahead", () =>
{
    assert.deepEqual(road.stations.map(({ key }) => key), ["highland-road", "golden-peaks", "river-gorge", "mountain-pass", "mirror-lake", "midnight-camp"]);
    const waters = [lake, ford, basin];
    for (const [i, station] of road.stations.entries())
    {
        const { key, label, along, pullOff } = station;
        assert.ok(label);
        assert.deepEqual({ x: station.x, z: station.z, dx: station.dx, dz: station.dz }, road.at(along));
        assert.ok(Math.abs(Math.hypot(station.dx, station.dz) - 1) < 1e-9);
        assert.ok(along - 20 >= (road.stations[i - 1]?.along ?? 0), `${key} has no approach`);
        assert.ok(along + 40 <= road.length, `${key} has no road ahead`);
        for (let at = along - 20; at <= along + 40; at += step)
        {
            const spot = road.at(at);
            assert.ok(waters.every(water => apart(spot, water) > water.radius + 5), `${key} is wet at ${at} m`);
            assert.ok(Math.abs(turned(station, spot)) < 0.35, `${key} starts in a bend`);
        }
        // A car's half width and more is left between the pull-off and the road.
        assert.ok(waters.every(water => apart(pullOff, water) > water.radius + 5), `${key} pulls off into water`);
        const clear = Math.min(...samples.map(spot => apart(pullOff, spot)));
        assert.ok(clear > 5.5 && clear < 8, `${key} pulls off ${clear} m from the centreline`);
    }
});

test("the drives by the water look over it at the landmark, and the camp comes into view on the last leg", () =>
{
    const landmark = { dx: Math.sin(landmarkBearing), dz: -Math.cos(landmarkBearing) };
    const find = key => road.stations.find(station => station.key === key);
    for (const [key, water] of [["highland-road", lake], ["golden-peaks", lake], ["mirror-lake", basin]])
    {
        const station = find(key);
        const off = Math.abs(turned(landmark, towards(station, water))) * apart(station, water);
        assert.ok(off < 0.6 * water.radius, `${key} sees the landmark ${off} m beside the middle of the water`);
        assert.ok(Math.abs(turned(station, landmark)) < 0.6, `${key} faces away from the landmark`);
    }
    const night = find("midnight-camp");
    assert.ok(apart(night, camp) > 400);
    const facing = samples.filter(spot => spot.along > night.along + 40 && Math.abs(turned(spot, towards(spot, camp))) < 0.2 && apart(spot, camp) > 100);
    assert.ok(facing.length * step > 100, "the camp lies ahead for a while");
});
