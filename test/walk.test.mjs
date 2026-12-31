import assert from "node:assert/strict";
import { test } from "node:test";

import { isViewName, namedViews, routeDuration, routePose, startPose, viewNames } from "../src/route.ts";
import { readSettings, viewSearch } from "../src/settings.ts";
import { createTerrain } from "../src/terrain.ts";
import { lakeSightlines, placeTrees } from "../src/tree-placement.ts";
import { walkGround } from "../src/walk-ground.ts";
import { clearTrunks, eyeHeight, eyePosition, stepPose, turnPose } from "../src/walker.ts";
import { readWater } from "../src/water.ts";

// Walking follows the ground at eye height, can leave the road, stops at the water; the views and
// the scripted walk are the same poses every time.

const terrain = createTerrain(1);
const forward = { forward: 1, strafe: 0, turn: 0, run: false };

test("walking forward for a second covers walking pace along the road", () =>
{
    const start = startPose(terrain);
    let pose = start;
    for (let i = 0; i < 60; i++) {pose = stepPose(walkGround(terrain), pose, forward, 1 / 60);}
    assert.ok(Math.abs(Math.hypot(pose.x - start.x, pose.z - start.z) - 1.4) < 1e-9);
    assert.ok(pose.z < start.z, "forward at the start is down -z");
    const [, y] = eyePosition(terrain, pose);
    assert.ok(Math.abs(y - terrain.height(pose.x, pose.z) - eyeHeight) < 1e-9);
});

test("the walker can step several metres off the road and back", () =>
{
    let pose = turnPose(startPose(terrain), Math.PI / 2, 0);
    for (let i = 0; i < 6 * 60; i++) {pose = stepPose(walkGround(terrain), pose, forward, 1 / 60);}
    const off = terrain.roadAt(pose.x, pose.z);
    assert.ok(off.distance > 7, `only ${off.distance} m off the road`);
    assert.ok(off.side < 0, "turning left should leave on the left");
});

test("the walker stops at the waterline", () =>
{
    const { home: lake } = terrain;
    let pose = { x: lake.x - lake.radius - 25, z: lake.z, yaw: -Math.PI / 2, pitch: 0 };
    assert.ok(walkGround(terrain).canStand(pose.x, pose.z));
    for (let i = 0; i < 60 * 60; i++) {pose = stepPose(walkGround(terrain), pose, { ...forward, run: true }, 1 / 60);}
    assert.ok(terrain.shore(pose.x, pose.z) >= 0.3, "walked into the lake");
    assert.ok(terrain.shore(pose.x, pose.z) < 1, "stopped short of the water");
});

test("looking up and down stops short of vertical", () =>
{
    const down = turnPose(startPose(terrain), 0, -10);
    assert.ok(down.pitch > -Math.PI / 2);
    assert.ok(turnPose(down, 0, 20).pitch < Math.PI / 2);
});

test("the named views stand on dry ground and are reproducible", () =>
{
    assert.deepEqual([...viewNames], ["bend", "verge", "grove", "lake", "shore", "spruces"]);
    const views = namedViews(terrain);
    assert.deepEqual(namedViews(createTerrain(1)), views);
    for (const name of viewNames)
    {
        const view = views[name];
        assert.ok(walkGround(terrain).canStand(view.x, view.z), `${name} is not walkable`);
    }
    assert.ok(terrain.roadAt(views.grove.x, views.grove.z).distance > 6, "the grove is not among the trees");
    assert.ok(views.verge.pitch < -0.5, "the verge view does not look down");
    const { shore } = views;
    assert.ok(Math.abs(terrain.shore(shore.x, shore.z) - 1) < 0.01, "the shore view is not at the water's edge");
    const ahead = 3;
    assert.ok(terrain.shore(shore.x - Math.sin(shore.yaw) * ahead, shore.z - Math.cos(shore.yaw) * ahead) < 0, "the shore view does not face the water");
    assert.ok(shore.pitch < -0.35 && shore.pitch > -0.5, "the shore view does not look down about 25°");
    assert.ok(isViewName("lake"));
    assert.ok(!isViewName("start"));
});

test("the scripted walk goes from the start to the end of the walk and turns back", () =>
{
    const first = routePose(terrain, 0);
    const start = startPose(terrain);
    assert.ok(Math.hypot(first.x - start.x, first.z - start.z) < 1, "the route starts away from the start pose");
    const walked = routePose(terrain, 40);
    const end = terrain.roadPoint(terrain.walk.end);
    assert.ok(Math.hypot(walked.x - end.x, walked.z - end.z) < 1, "the walk ends away from the lake view");
    // Never faster than a brisk walk.
    for (let t = 0; t < routeDuration; t += 0.1)
    {
        const a = routePose(terrain, t);
        const b = routePose(terrain, t + 0.1);
        assert.ok(Math.hypot(b.x - a.x, b.z - a.z) / 0.1 < 1.5, `too fast at ${t.toFixed(1)} s`);
    }
    const last = routePose(terrain, routeDuration);
    const back = terrain.roadPoint(terrain.walk.end - 15);
    const lookBack = Math.atan2(-(back.x - last.x), -(back.z - last.z));
    assert.ok(Math.abs(Math.atan2(Math.sin(last.yaw - lookBack), Math.cos(last.yaw - lookBack))) < 0.05, "the pan does not end looking back up the road");
    assert.deepEqual(routePose(terrain, 23.5), routePose(createTerrain(1), 23.5));
    assert.deepEqual(routePose(terrain, routeDuration + 10), last);
});

test("walked back, the scripted walk returns from the lake view to the start facing up the road", () =>
{
    const first = routePose(terrain, 0, "back");
    const down = routePose(terrain, 40);
    assert.ok(Math.hypot(first.x - down.x, first.z - down.z) < 1e-9, "the way back does not start where the way down ends");
    const last = routePose(terrain, routeDuration, "back");
    const start = routePose(terrain, 0);
    assert.ok(Math.hypot(last.x - start.x, last.z - start.z) < 1e-9, "the way back does not end at the start");
    for (let t = 0; t < routeDuration; t += 0.1)
    {
        const a = routePose(terrain, t, "back");
        const b = routePose(terrain, t + 0.1, "back");
        assert.ok(Math.hypot(b.x - a.x, b.z - a.z) / 0.1 < 1.5, `too fast at ${t.toFixed(1)} s`);
    }
    // Facing the start, half-way back.
    const mid = routePose(terrain, 20, "back");
    const ahead = { x: mid.x - Math.sin(mid.yaw), z: mid.z - Math.cos(mid.yaw) };
    const s = terrain.roadPoint(terrain.walk.start);
    assert.ok(Math.hypot(ahead.x - s.x, ahead.z - s.z) < Math.hypot(mid.x - s.x, mid.z - s.z), "the way back faces away from the start");
});

test("walking into a trunk slides around it and never passes through", () =>
{
    const views = namedViews(terrain);
    const keepClear = Object.values(views).map(pose => ({ x: pose.x, z: pose.z, radius: 2.5 }));
    const trunks = placeTrees(terrain, keepClear, lakeSightlines(terrain)).filter(tree => !tree.young && terrain.roadAt(tree.x, tree.z).distance > 4)
        .map(tree => ({ x: tree.x, z: tree.z, radius: tree.radius }));
    const tree = trunks[Math.floor(trunks.length / 2)];
    // Two metres from the trunk, aimed a hand's width beside its centre.
    let pose = { x: tree.x + 2, z: tree.z + 0.05, yaw: Math.PI / 2, pitch: 0 };
    assert.ok(walkGround(terrain).canStand(pose.x, pose.z));
    let closest = Infinity;
    for (let i = 0; i < 4 * 60; i++)
    {
        pose = stepPose(walkGround(terrain), pose, forward, 1 / 60, trunks);
        closest = Math.min(closest, Math.hypot(pose.x - tree.x, pose.z - tree.z));
    }
    assert.ok(closest >= tree.radius + 0.3 - 1e-9, "the walker entered the trunk");
    assert.ok(pose.x < tree.x - 1, "the walker stuck at the trunk instead of sliding past");
    assert.deepEqual(clearTrunks(trunks, tree.x, tree.z), [tree.x + tree.radius + 0.3, tree.z]);
});

test("the address selects seed, view, route, time and layers", () =>
{
    assert.deepEqual(readSettings(""), { world: "forest", start: undefined, seed: 1, view: undefined, route: undefined, time: 0, paused: false, off: [], on: [], shadowMapSize: 2048, light: "overcast", precipitation: { kind: "off", intensity: 0.6 }, puddles: true, wetness: undefined, snowCover: undefined, shafts: true, look: "blend", hud: "full", hudMap: true, hudSize: 100, gpuTiming: false, pixelRatio: undefined, walker: "physics", forest: { warmth: 0, greens: 0 }, water: readWater(null), walk: { footsteps: true, ambience: true, momentum: true, bob: 1, ease: true, anchor: 1, nod: 0.7, roll: 0.5, spring: 0.5, surge: 1 }, fov: 75, chaseFov: 75, cockpitFov: 55, eye: 1.75, idle: true, fps: undefined, rest: false, pixels: "auto" });
    assert.deepEqual(readSettings("?seed=7&view=grove&route&t=12.5&pause&off=trees,lake&on=probes&shadows=single&shadowmap=1024&gputime&dpr=1.5&renderer=webgl"),
        { world: "forest", start: undefined, seed: 7, view: "grove", route: "down", time: 12.5, paused: true, off: ["trees", "lake"], on: ["probes"], shadowMapSize: 1024, light: "overcast", precipitation: { kind: "off", intensity: 0.6 }, puddles: true, wetness: undefined, snowCover: undefined, shafts: true, look: "blend", hud: "full", hudMap: true, hudSize: 100, gpuTiming: true, pixelRatio: 1.5, walker: "physics", forest: { warmth: 0, greens: 0 }, water: readWater(null), walk: { footsteps: true, ambience: true, momentum: true, bob: 1, ease: true, anchor: 1, nod: 0.7, roll: 0.5, spring: 0.5, surge: 1 }, fov: 75, chaseFov: 75, cockpitFov: 55, eye: 1.75, idle: true, fps: undefined, rest: false, pixels: "auto" });
    assert.deepEqual(readSettings("?walk=momentum:off,bob:0.5,ease:off").walk, { footsteps: true, ambience: true, momentum: false, bob: 0.5, ease: false, anchor: 1, nod: 0.7, roll: 0.5, spring: 0.5, surge: 1 });
    assert.deepEqual(readSettings("?walk=anchor:0.5,nod:off,roll:2,spring:0,surge:x").walk, { footsteps: true, ambience: true, momentum: true, bob: 1, ease: true, anchor: 0.5, nod: 0, roll: 2, spring: 0, surge: 1 });
    assert.equal(readSettings("?walk=bob:off").walk.bob, 0);
    assert.equal(readSettings("?walk=nod:on").walk.nod, 0.7, "a bare switch on is not its default");
    assert.equal(readSettings("?bob=2").walk.bob, 2);
    assert.equal(readSettings("?walk=momentum:off&bob=off").walk.bob, 0);
    assert.equal(readSettings("?walker=simple").walker, "simple");
    assert.equal(readSettings("?light=morning").light, "morning");
    assert.equal(readSettings("?light=morning&shafts=off").shafts, false);
    assert.equal(readSettings("?idle=off").idle, false);
    assert.equal(readSettings("?fps=60").fps, 60);
    assert.equal(readSettings("?rest").rest, true);
    assert.equal(readSettings("?pixels=1.5").pixels, 1.5);
    assert.equal(readSettings("?pixels=3").pixels, "auto");
    assert.equal(readSettings("?pixels=full").pixels, "full");
    assert.equal(readSettings("?fps=1000").fps, undefined);
    assert.equal(readSettings("?route=back").route, "back");
    assert.equal(readSettings("?dpr=3").pixelRatio, undefined);
    assert.equal(readSettings("?hudmap=off").hudMap, false);
    assert.equal(readSettings("?hudsize=80").hudSize, 80);
    assert.equal(readSettings("?hudsize=140").hudSize, 100, "too large for the parts to stay apart");
    assert.deepEqual(readSettings("?seed=x&view=nowhere&t=soon&shadows=soft&shadowmap=3000&dpr=0"), { world: "forest", start: undefined, seed: 1, view: undefined, route: undefined, time: 0, paused: false, off: [], on: [], shadowMapSize: 2048, light: "overcast", precipitation: { kind: "off", intensity: 0.6 }, puddles: true, wetness: undefined, snowCover: undefined, shafts: true, look: "blend", hud: "full", hudMap: true, hudSize: 100, gpuTiming: false, pixelRatio: undefined, walker: "physics", forest: { warmth: 0, greens: 0 }, water: readWater(null), walk: { footsteps: true, ambience: true, momentum: true, bob: 1, ease: true, anchor: 1, nod: 0.7, roll: 0.5, spring: 0.5, surge: 1 }, fov: 75, chaseFov: 75, cockpitFov: 55, eye: 1.75, idle: true, fps: undefined, rest: false, pixels: "auto" });
});

test("the bank hides the lake centre at the start and reveals it through the bend", () =>
{
    const seesWater = (pose, offset) =>
    {
        const [x, y, z] = eyePosition(terrain, pose);
        const dx = terrain.home.x - x;
        const dz = terrain.home.z - z;
        const range = Math.hypot(dx, dz);
        for (let d = 0.5; d < range + offset; d += 0.5)
        {
            const ray = y + (terrain.home.level - y) * d / (range + offset);
            if (terrain.height(x + dx * d / range, z + dz * d / range) >= ray) {return false;}
        }
        return true;
    };
    assert.ok(!seesWater(startPose(terrain), 30));
    assert.ok(seesWater(routePose(terrain, 28), 0));
    assert.ok(seesWater(namedViews(terrain).lake, -20));
});

test("the field of view and eye height read from the address within their ranges", () =>
{
    assert.equal(readSettings("?fov=45").fov, 45);
    assert.equal(readSettings("?eye=1.72").eye, 1.72);
    assert.equal(readSettings("?fov=10").fov, 75);
    assert.equal(readSettings("?eye=3").eye, 1.75);
});

test("the menu's settings write back to the address, defaults left out and the rest kept", () =>
{
    const defaults = readSettings("");
    assert.equal(viewSearch("?view=bend&fov=50&bob=2", defaults), "?view=bend");
    assert.equal(viewSearch("?pause", { ...readSettings("?fov=45"), eye: 1.7, walk: { ...defaults.walk, momentum: false, bob: 0 } }), "?pause&fov=45&eye=1.7&walk=momentum:off&bob=off");
    assert.equal(viewSearch("", defaults), "");
    assert.equal(viewSearch("?fps=30", { ...defaults, fps: 60 }), "?fps=60");
    assert.equal(viewSearch("?view=bend&pause", { ...defaults, rest: true, pixels: 1.5 }), "?view=bend&pause&rest&pixels=1.5");
    assert.deepEqual([readSettings("?view=bend&pause&rest&pixels=1.5").rest, readSettings("?rest&pixels=1.5").pixels], [true, 1.5]);
    const written = viewSearch("?seed=3", { ...readSettings("?fov=48"), eye: 1.6, walk: { footsteps: true, ambience: true, momentum: true, bob: 1.5, ease: false, anchor: 0.4, nod: 0, roll: 1, spring: 0.5, surge: 1 } });
    assert.equal(written, "?seed=3&fov=48&eye=1.6&walk=ease:off,anchor:0.4,nod:off,roll:1&bob=1.5");
    const read = readSettings(written);
    assert.deepEqual({ seed: read.seed, fov: read.fov, eye: read.eye, walk: read.walk }, { seed: 3, fov: 48, eye: 1.6, walk: { footsteps: true, ambience: true, momentum: true, bob: 1.5, ease: false, anchor: 0.4, nod: 0, roll: 1, spring: 0.5, surge: 1 } });
});
