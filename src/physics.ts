import type initJolt from "jolt-physics/wasm";

import type { GroundSamples } from "./ground-samples.ts";
import { groundSamples } from "./ground-samples.ts";
import type { Solid, TrunkSolid } from "./solids.ts";
import { eulerQuaternion, stoneHull } from "./solids.ts";
import type { Terrain } from "./terrain.ts";

// The one physics world, in Jolt Physics (https://github.com/jrouwe/JoltPhysics.js, MIT).
// The ground is a height field of the shared terrain sampler (`ground-samples.ts`); trunks and
// stones are grouped into one static compound per 16 m tile, so thousands of colliders cost a few
// hundred bodies in the broad phase, and a change to one rebuilds only its compound. The world steps at a fixed
// 60 Hz whatever the frame rate, and bodies report positions interpolated between the last two
// steps. It takes the loaded Jolt module rather than loading it, so Node tests build the same world
// as the page; `jolt.ts` loads it in the browser.

/** The loaded Jolt module. */
export type Jolt = Awaited<ReturnType<typeof initJolt>>;

/** A dynamic body the world tracks, with its position blended to the frame. */
export interface Probe
{
    /** Position in metres, interpolated between the last two steps. */
    position: () => [number, number, number];
    /** Whether Jolt has put the body to sleep, having come to rest. */
    resting: () => boolean;
}

/** What a ray met: a solid as it is now, the ground, a tree on its way down, or something else such as a vehicle. */
export interface Contact
{
    x: number;
    y: number;
    z: number;
    on: Solid | "ground" | "body" | "wood";
}

/** The physics world and its fixed-step clock. */
export interface Physics
{
    /** The Jolt module and world, for modules that add their own kind of body, such as the walker's character. */
    jolt: Jolt;
    world: InstanceType<Jolt["JoltInterface"]>;
    /** Length of one step in seconds. */
    stepSeconds: number;
    /** Ground height samples, row-major along x then z, `sampleCount` per side from `origin` every `spacing` metres. */
    samples: Float32Array;
    sampleCount: number;
    spacing: number;
    origin: { x: number; z: number };
    /** Static bodies and the colliders inside them, besides the ground. */
    bodies: number;
    solids: number;
    /** Milliseconds spent sampling the ground and building the world. */
    buildMs: number;
    /** Steps taken so far. */
    steps: () => number;
    /** How far the frame lies between the last step and the next, from zero to one. */
    blend: () => number;
    /** Takes as many whole steps as fit into the elapsed time plus what was left over last time. */
    advance: (seconds: number, beforeStep?: () => void) => void;
    /** Takes exactly one step. */
    step: () => void;
    /** Milliseconds of CPU time for each of the most recent steps, oldest first. */
    stepTimes: () => number[];
    /** Drops a 20 cm box `lift` metres above the ground at a ground position. */
    drop: (x: number, z: number, lift?: number) => Probe;
    /** Add a streamed height field and stand, returning the release for both bodies. */
    addTile: (samples: GroundSamples, trunks: readonly Solid[]) => () => void;
    /** Calls `hook` before every step. */
    onStep: (hook: () => void) => void;
    /** The young trees within `reach` metres of a place, as seeded. */
    saplings: (x: number, z: number, reach: number) => TrunkSolid[];
    /** Whether a falling tree touched the heavy vehicle's chassis in the last step. */
    onHeavy: (body: InstanceType<Jolt["BodyID"]>) => boolean;
    /** Whether young trees are solid to the heavy vehicle, as they are until something else pushes back for them. */
    blockHeavy: (solid: boolean) => void;
    /** A tree in the scene, as seeded. */
    trunk: (id: string) => TrunkSolid | undefined;
    /** The first thing the walker would bump into along a ray, `reach` metres in a unit direction. The walker itself is not in the way. */
    ray: (from: readonly [number, number, number], along: readonly [number, number, number], reach: number) => Contact | undefined;
    /** Rebuilds the compounds holding these solids after `standing` changed its answer for them. */
    refresh: (ids: ReadonlySet<string>) => void;
    /** Frees the world and everything in it. */
    dispose: () => void;
}

const stepSeconds = 1 / 60;
// A long stall must not turn into a burst of catch-up steps.
const maxStepsPerAdvance = 6;
// Frame times summed in floating point fall a hair short of a whole step.
const tolerance = 1e-9;
const tileSize = 16;
const recentSteps = 600;
// Stones are centimetres across; Jolt's default rounding of 5 cm would swallow them.
const stoneConvexRadius = 0.004;
const stumpConvexRadius = 0.02;
const layerStatic = 0;
/** The object layer of what moves and gives way to nothing slim: the walker, dropped boxes and the light vehicles. */
export const layerMoving = 1;
/** Young trees, a wall to the walker but not to a heavy vehicle, which `impacts.ts` pushes back instead. */
export const layerYoung = 2;
/** Broken wood on the ground: stepped over and rolled over, but too low to hold up a chassis. */
const layerDebris = 3;
/** The chassis of a vehicle heavy enough to break young trees. */
export const layerHeavy = 4;
/** What that vehicle's wheels stand on. */
export const layerHeavyWheels = 5;
/** A stem on its way down: it meets the ground, the solid trunks and the heavy chassis. */
export const layerFalling = 6;
/** The same stem once it may no longer lie on the vehicle. */
export const layerSettling = 7;
/** A tree the axe brought down: like a falling stem, but it also meets the walker. */
export const layerFelled = 8;
const layerCount = 9;
const meetings: readonly (readonly [number, number])[] = [
    [layerStatic, layerMoving], [layerMoving, layerMoving], [layerYoung, layerMoving], [layerDebris, layerMoving],
    [layerStatic, layerHeavy], [layerMoving, layerHeavy], [layerYoung, layerHeavy],
    [layerStatic, layerHeavyWheels], [layerMoving, layerHeavyWheels], [layerYoung, layerHeavyWheels], [layerDebris, layerHeavyWheels],
    [layerStatic, layerFalling], [layerHeavy, layerFalling], [layerStatic, layerSettling],
    [layerStatic, layerFelled], [layerMoving, layerFelled], [layerHeavy, layerFelled],
];

/** Solids around a place that share one static compound per object layer, and those bodies while any of them stands. */
interface Group
{
    x: number;
    z: number;
    solids: readonly Solid[];
    parts: Map<number, { members: readonly Solid[]; body: number }>;
}

function layerOf(solid: Solid): number
{
    if (solid.kind === "debris") {return layerDebris;}
    return solid.kind === "trunk" && solid.young ? layerYoung : layerStatic;
}

/**
 * Builds the world over the terrain with the given solids, sampling the ground unless the samples are given.
 * `standing` says what is left of a solid now.
 */
export function createPhysics(jolt: Jolt, terrain: Terrain, solids: readonly Solid[], samples?: GroundSamples, standing: (solid: Solid) => Solid[] = solid => [solid]): Physics
{
    const started = performance.now();
    const settings = new jolt.JoltSettings();
    const pairs = new jolt.ObjectLayerPairFilterTable(layerCount);
    for (const [a, b] of meetings) {pairs.EnableCollision(a, b);}
    const broadPhase = new jolt.BroadPhaseLayerInterfaceTable(layerCount, 2);
    for (let layer = 0; layer < layerCount; layer++)
    {
        const still = layer === layerStatic || layer === layerYoung || layer === layerDebris;
        broadPhase.MapObjectToBroadPhaseLayer(layer, new jolt.BroadPhaseLayer(still ? 0 : 1));
    }
    settings.mObjectLayerPairFilter = pairs;
    settings.mBroadPhaseLayerInterface = broadPhase;
    settings.mObjectVsBroadPhaseLayerFilter = new jolt.ObjectVsBroadPhaseLayerFilterTable(broadPhase, 2, pairs, layerCount);
    const world = new jolt.JoltInterface(settings);
    jolt.destroy(settings);
    const system = world.GetPhysicsSystem();
    const bodies = system.GetBodyInterface();

    const addStatic = (shape: InstanceType<Jolt["Shape"]>, x: number, y: number, z: number, layer = layerStatic) =>
    {
        const position = new jolt.RVec3(x, y, z);
        const rotation = new jolt.Quat(0, 0, 0, 1);
        const creation = new jolt.BodyCreationSettings(shape, position, rotation, jolt.EMotionType_Static, layer);
        const id = bodies.CreateAndAddBody(creation, jolt.EActivation_DontActivate).GetIndexAndSequenceNumber();
        for (const object of [creation, position, rotation]) {jolt.destroy(object);}
        shape.Release();
        return id;
    };

    const removeStatic = (index: number) =>
    {
        const id = new jolt.BodyID(index);
        bodies.RemoveBody(id);
        bodies.DestroyBody(id);
        jolt.destroy(id);
    };

    const stillLayers = [layerStatic, layerYoung, layerDebris];
    // Which compounds a changeable solid is in, also while it is gone.
    const groups = new Map<string, Group>();
    const gathered = new Set<Group>();
    const fill = (group: Group) =>
    {
        const left = group.solids.flatMap(standing);
        for (const layer of stillLayers)
        {
            const before = group.parts.get(layer);
            const members = left.filter(solid => layerOf(solid) === layer);
            // A broken sapling leaves the stones and solid trunks around it as they are.
            if (members.length === (before?.members.length ?? 0) && members.every((solid, i) => solid === before?.members[i])) {continue;}
            if (before) {removeStatic(before.body);}
            group.parts.delete(layer);
            if (members.length) {group.parts.set(layer, { members, body: addStatic(compound(jolt, members, group.x, group.z), group.x, 0, group.z, layer) });}
        }
    };
    const addGroup = (members: readonly Solid[], x: number, z: number) =>
    {
        const group: Group = { x, z, solids: members, parts: new Map() };
        gathered.add(group);
        fill(group);
        for (const { id } of members) {if (id !== undefined) {groups.set(id, group);}}
        return group;
    };

    // Jolt leaves sleeping bodies alone when what they lean on goes.
    const wake = ({ solids: members }: Group) =>
    {
        const xs = members.map(({ x }) => x);
        const zs = members.map(({ z }) => z);
        // As far as a felled tree reaches.
        const low = new jolt.Vec3(Math.min(...xs) - 25, -1000, Math.min(...zs) - 25);
        const high = new jolt.Vec3(Math.max(...xs) + 25, 1000, Math.max(...zs) + 25);
        const box = new jolt.AABox(low, high);
        const anyBroad = new jolt.BroadPhaseLayerFilter();
        const anyLayer = new jolt.ObjectLayerFilter();
        bodies.ActivateBodiesInAABox(box, anyBroad, anyLayer);
        for (const object of [low, high, box, anyBroad, anyLayer]) {jolt.destroy(object);}
    };

    const ground = samples ?? groundSamples(terrain);
    addStatic(heightField(jolt, ground), 0, 0, 0);

    const tiles = new Map<string, Solid[]>();
    for (const solid of solids)
    {
        const key = `${String(Math.floor(solid.x / tileSize))},${String(Math.floor(solid.z / tileSize))}`;
        const tile = tiles.get(key) ?? [];
        tile.push(solid);
        tiles.set(key, tile);
    }
    for (const tile of tiles.values())
    {
        const first = tile[0];
        if (!first) {continue;}
        const cx = (Math.floor(first.x / tileSize) + 0.5) * tileSize;
        const cz = (Math.floor(first.z / tileSize) + 0.5) * tileSize;
        addGroup(tile, cx, cz);
    }
    system.OptimizeBroadPhase();

    let taken = 0;
    let carry = 0;
    const times: number[] = [];
    const tracked: { id: InstanceType<Jolt["BodyID"]>; previous: [number, number, number]; current: [number, number, number] }[] = [];
    const read = (id: InstanceType<Jolt["BodyID"]>): [number, number, number] =>
    {
        const p = bodies.GetPosition(id);
        return [p.GetX(), p.GetY(), p.GetZ()];
    };

    // Falling wood yields to a heavy chassis and never the other way round.
    const onHeavy = new Set<number>();
    const listener = new jolt.ContactListenerJS();
    const ease = (first: number, second: number, _: number, settings: number) =>
    {
        const pair = [first, second].map(body => jolt.wrapPointer(body, jolt.Body));
        const layers = pair.map(body => body.GetObjectLayer());
        const wood = layers.findIndex(layer => layer === layerFalling || layer === layerFelled);
        if (wood < 0 || !layers.includes(layerHeavy)) {return;}
        const contact = jolt.wrapPointer(settings, jolt.ContactSettings);
        if (wood === 1) {contact.mInvMassScale1 = contact.mInvInertiaScale1 = 0;}
        else {contact.mInvMassScale2 = contact.mInvInertiaScale2 = 0;}
        onHeavy.add(pair[wood]?.GetID().GetIndexAndSequenceNumber() ?? -1);
    };
    listener.OnContactValidate = () => jolt.ValidateResult_AcceptAllContactsForThisBodyPair;
    listener.OnContactAdded = ease;
    listener.OnContactPersisted = ease;
    listener.OnContactRemoved = () => {};
    system.SetContactListener(listener);

    const hooks: (() => void)[] = [];
    const step = (): void =>
    {
        for (const hook of hooks) {hook();}
        onHeavy.clear();
        const before = performance.now();
        world.Step(stepSeconds, 1);
        times.push(performance.now() - before);
        if (times.length > recentSteps) {times.shift();}
        taken += 1;
        for (const body of tracked)
        {
            body.previous = body.current;
            body.current = read(body.id);
        }
    };

    const query = system.GetNarrowPhaseQuery();
    const rays = {
        settings: new jolt.RayCastSettings(),
        broad: new jolt.DefaultBroadPhaseLayerFilter(world.GetObjectVsBroadPhaseLayerFilter(), layerMoving),
        layers: new jolt.DefaultObjectLayerFilter(world.GetObjectLayerPairFilter(), layerMoving),
        bodies: new jolt.BodyFilter(),
        shapes: new jolt.ShapeFilter(),
    };
    const ray: Physics["ray"] = ([x, y, z], [dx, dy, dz], reach) =>
    {
        const origin = new jolt.RVec3(x, y, z);
        const along = new jolt.Vec3(dx * reach, dy * reach, dz * reach);
        const cast = new jolt.RRayCast(origin, along);
        const closest = new jolt.CastRayClosestHitCollisionCollector();
        query.CastRay(cast, rays.settings, closest, rays.broad, rays.layers, rays.bodies, rays.shapes);
        let contact: Contact | undefined;
        if (closest.HadHit())
        {
            const { mBodyID: body, mFraction: share, mSubShapeID2: part } = closest.mHit;
            const index = body.GetIndexAndSequenceNumber();
            const layer = bodies.GetObjectLayer(body);
            const loose = layer === layerFelled ? "wood" : "body";
            const held = [...gathered].flatMap(({ parts }) => [...parts.values()]).find(entry => entry.body === index);
            contact = {
                x: x + dx * reach * share,
                y: y + dy * reach * share,
                z: z + dz * reach * share,
                on: held?.members[bodies.GetShape(body).GetSubShapeUserData(part)] ?? (layer === layerStatic ? "ground" : loose),
            };
        }
        for (const object of [origin, along, cast, closest]) {jolt.destroy(object);}
        return contact;
    };

    return {
        jolt,
        world,
        stepSeconds,
        samples: ground.heights,
        sampleCount: ground.count,
        spacing: ground.spacing,
        origin: ground.origin,
        bodies: tiles.size,
        solids: solids.length,
        buildMs: performance.now() - started,
        steps: () => taken,
        blend: () => carry / stepSeconds,
        advance: (seconds, beforeStep) =>
        {
            carry += Math.max(0, seconds);
            let count = 0;
            while (carry >= stepSeconds - tolerance && count < maxStepsPerAdvance)
            {
                beforeStep?.();
                step();
                carry -= stepSeconds;
                count += 1;
            }
            carry = Math.min(Math.max(carry, 0), stepSeconds);
        },
        step,
        stepTimes: () => [...times],
        addTile: (samples, trunks) =>
        {
            const field = addStatic(heightField(jolt, samples), 0, 0, 0);
            const group = addGroup(trunks, samples.origin.x, samples.origin.z);
            return () =>
            {
                removeStatic(field);
                for (const { body } of group.parts.values()) {removeStatic(body);}
                gathered.delete(group);
                for (const { id } of trunks) {if (id !== undefined) {groups.delete(id);}}
            };
        },
        onStep: hook => { hooks.push(hook); },
        saplings: (x, z, reach) => [...gathered].flatMap(({ solids: members }) =>
            members.filter((solid): solid is TrunkSolid => solid.kind === "trunk" && !!solid.young && Math.hypot(solid.x - x, solid.z - z) <= reach)),
        trunk: id => groups.get(id)?.solids.find((solid): solid is TrunkSolid => solid.kind === "trunk" && solid.id === id),
        ray,
        onHeavy: body => onHeavy.has(body.GetIndexAndSequenceNumber()),
        blockHeavy: solid =>
        {
            for (const layer of [layerHeavy, layerHeavyWheels])
            {
                if (solid) {pairs.EnableCollision(layerYoung, layer);}
                else {pairs.DisableCollision(layerYoung, layer);}
            }
        },
        refresh: ids =>
        {
            const touched = new Set([...ids].map(id => groups.get(id)));
            for (const group of touched)
            {
                if (!group) {continue;}
                fill(group);
                wake(group);
            }
        },
        dispose: () =>
        {
            for (const body of tracked)
            {
                bodies.RemoveBody(body.id);
                bodies.DestroyBody(body.id);
                jolt.destroy(body.id);
            }
            tracked.length = 0;
            for (const object of Object.values(rays)) {jolt.destroy(object);}
            jolt.destroy(world);
        },
        drop: (x, z, lift = 1) =>
        {
            const half = new jolt.Vec3(0.1, 0.1, 0.1);
            const box = created(jolt, new jolt.BoxShapeSettings(half, 0.02));
            const position = new jolt.RVec3(x, terrain.height(x, z) + 0.1 + lift, z);
            const rotation = new jolt.Quat(0, 0, 0, 1);
            const creation = new jolt.BodyCreationSettings(box, position, rotation, jolt.EMotionType_Dynamic, layerMoving);
            // The binding returns one shared BodyID object from every call; keep a copy.
            const id = new jolt.BodyID(bodies.CreateAndAddBody(creation, jolt.EActivation_Activate).GetIndexAndSequenceNumber());
            for (const object of [creation, position, rotation, half]) {jolt.destroy(object);}
            box.Release();
            const body = { id, previous: read(id), current: read(id) };
            tracked.push(body);
            return {
                position: () =>
                {
                    const t = carry / stepSeconds;
                    return [0, 1, 2].map(i => (body.previous[i] ?? 0) + ((body.current[i] ?? 0) - (body.previous[i] ?? 0)) * t) as [number, number, number];
                },
                resting: () => !bodies.IsActive(id),
            };
        },
    };
}

function heightField(jolt: Jolt, { heights, count, origin, spacing }: GroundSamples)
{
    const settings = new jolt.HeightFieldShapeSettings();
    settings.mOffset.Set(origin.x, 0, origin.z);
    settings.mScale.Set(spacing, 1, spacing);
    settings.mSampleCount = count;
    settings.mHeightSamples.resize(heights.length);
    // The last row and column only pad Jolt's even block count. Its no-collision
    // sentinel prevents a half-metre strip overlapping the next body's triangles.
    const data = new Float32Array(jolt.HEAPF32.buffer, jolt.getPointer(settings.mHeightSamples.data()), heights.length);
    data.set(heights);
    for (let i = 0; i < count; i++)
    {
        data[i * count + count - 1] = data[(count - 1) * count + i] = 3.4028234663852886e38;
    }
    return created(jolt, settings);
}

function compound(jolt: Jolt, solids: readonly Solid[], cx: number, cz: number)
{
    const settings = new jolt.StaticCompoundShapeSettings();
    for (const [i, solid] of solids.entries())
    {
        let part: InstanceType<Jolt["ConvexShapeSettings"]>;
        let [x, z] = [solid.x, solid.z];
        let y = "y" in solid ? solid.y : 0;
        let turn: [number, number, number, number] = [0, 0, 0, 1];
        if (solid.kind === "trunk")
        {
            part = new jolt.TaperedCapsuleShapeSettings(solid.length / 2, solid.topRadius, solid.bottomRadius);
            y += solid.length / 2;
        }
        else if (solid.kind === "stump")
        {
            part = new jolt.CylinderShapeSettings(solid.length / 2, solid.radius, Math.min(stumpConvexRadius, solid.radius / 2));
            y += solid.length / 2;
        }
        else if (solid.kind === "log")
        {
            const { from, to, radii } = solid;
            const [ax, ay, az] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
            const length = Math.hypot(ax, ay, az);
            part = new jolt.TaperedCapsuleShapeSettings(length / 2, radii[1], radii[0]);
            [x, y, z] = [from[0] + ax / 2, from[1] + ay / 2, from[2] + az / 2];
            // The shortest turn from upright; straight down does not come up.
            const w = Math.sqrt(Math.max(1e-6, (1 + ay / length) / 2));
            turn = [az / length / (2 * w), 0, -ax / length / (2 * w), w];
        }
        else
        {
            const hull = new jolt.ConvexHullShapeSettings();
            const loose = solid.kind === "debris";
            if (!loose) {turn = eulerQuaternion(solid.rotation);}
            for (const [px, py, pz] of loose ? solid.points.map(([ax, ay, az]) => [ax - solid.x, ay, az - solid.z] as const) : stoneHull(solid))
            {
                const point = new jolt.Vec3(px, py, pz);
                hull.mPoints.push_back(point);
                jolt.destroy(point);
            }
            hull.mMaxConvexRadius = stoneConvexRadius;
            part = hull;
        }
        // Tells a ray which of the solids it met.
        part.mUserData = i;
        const position = new jolt.Vec3(x - cx, y, z - cz);
        const rotation = new jolt.Quat(...turn);
        settings.AddShape(position, rotation, part, 0);
        jolt.destroy(position);
        jolt.destroy(rotation);
    }
    return created(jolt, settings);
}

/** Builds a shape and keeps one reference to it, for the caller to release once a body holds it. */
export function created(jolt: Jolt, settings: InstanceType<Jolt["ShapeSettings"]>)
{
    const result = settings.Create();
    if (result.HasError()) {throw new Error(`Jolt could not build a shape: ${result.GetError().c_str()}`);}
    const shape = result.Get();
    shape.AddRef();
    jolt.destroy(result);
    jolt.destroy(settings);
    return shape;
}
