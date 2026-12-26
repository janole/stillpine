import type { ForestSolid, TreeSolid } from "./forest-solids.ts";
import { groundSamples } from "./ground-samples.ts";
import type { GroundSamples, Jolt, Physics, Probe } from "./physics.ts";
import { createPhysics, firstFreeLayer, layerMoving, layerStatic } from "./physics.ts";
import type { Terrain } from "./terrain.ts";

// The forest's physics world: the general one (`physics.ts`) over the terrain, with what felling
// trees and heavy vehicles need. Young trees, broken wood and falling trees have object layers of
// their own, and falling wood yields to a heavy chassis.

/** Young trees, a wall to the walker but not to a heavy vehicle, which `impacts.ts` pushes back instead. */
const layerYoung = firstFreeLayer;
/** Broken wood on the ground: stepped over and rolled over, but too low to hold up a chassis. */
const layerDebris = firstFreeLayer + 1;
/** The chassis of a vehicle heavy enough to break young trees. */
export const layerHeavy = firstFreeLayer + 2;
/** What that vehicle's wheels stand on. */
export const layerHeavyWheels = firstFreeLayer + 3;
/** A stem on its way down: it meets the ground, the solid trunks and the heavy chassis. */
export const layerFalling = firstFreeLayer + 4;
/** The same stem once it may no longer lie on the vehicle. */
export const layerSettling = firstFreeLayer + 5;
/** A tree the axe brought down: like a falling stem, but it also meets the walker. */
export const layerFelled = firstFreeLayer + 6;
const layers = {
    count: 7,
    still: [layerYoung, layerDebris],
    meetings: [
        [layerYoung, layerMoving], [layerDebris, layerMoving],
        [layerStatic, layerHeavy], [layerMoving, layerHeavy], [layerYoung, layerHeavy],
        [layerStatic, layerHeavyWheels], [layerMoving, layerHeavyWheels], [layerYoung, layerHeavyWheels], [layerDebris, layerHeavyWheels],
        [layerStatic, layerFalling], [layerHeavy, layerFalling], [layerStatic, layerSettling],
        [layerStatic, layerFelled], [layerMoving, layerFelled], [layerHeavy, layerFelled],
    ],
    of: (solid: ForestSolid) =>
    {
        if (solid.kind === "debris") {return layerDebris;}
        return solid.kind === "trunk" && solid.young ? layerYoung : layerStatic;
    },
} as const;

/** The forest's physics world. */
export interface ForestPhysics extends Physics<ForestSolid>
{
    /** The ground that is always there, as sampled. */
    ground: GroundSamples;
    /** Milliseconds spent sampling the ground and building the world. */
    buildMs: number;
    /** Drops a 20 cm box `lift` metres above the ground at a ground position. */
    drop: (x: number, z: number, lift?: number) => Probe;
    /** The young trees within `reach` metres of a place, as seeded. */
    saplings: (x: number, z: number, reach: number) => TreeSolid[];
    /** Whether a falling tree touched the heavy vehicle's chassis in the last step. */
    onHeavy: (body: InstanceType<Jolt["BodyID"]>) => boolean;
    /** Whether young trees are solid to the heavy vehicle, as they are until something else pushes back for them. */
    blockHeavy: (solid: boolean) => void;
    /** A tree in the scene, as seeded. */
    trunk: (id: string) => TreeSolid | undefined;
}

/**
 * Builds the world over the terrain with the given solids, sampling the ground unless the samples are given.
 * `standing` says what is left of a solid now.
 */
export function createForestPhysics(jolt: Jolt, terrain: Terrain, solids: readonly ForestSolid[], samples?: GroundSamples, standing?: (solid: ForestSolid) => ForestSolid[]): ForestPhysics
{
    const started = performance.now();
    const ground = samples ?? groundSamples(terrain);
    const physics = createPhysics(jolt, { ground, solids, standing, layers });

    // Falling wood yields to a heavy chassis and never the other way round.
    // Holds the step in which each falling tree last touched one.
    const touched = new Map<number, number>();
    const listener = new jolt.ContactListenerJS();
    const ease = (first: number, second: number, _: number, settings: number) =>
    {
        const pair = [first, second].map(body => jolt.wrapPointer(body, jolt.Body));
        const met = pair.map(body => body.GetObjectLayer());
        const wood = met.findIndex(layer => layer === layerFalling || layer === layerFelled);
        if (wood < 0 || !met.includes(layerHeavy)) {return;}
        const contact = jolt.wrapPointer(settings, jolt.ContactSettings);
        if (wood === 1) {contact.mInvMassScale1 = contact.mInvInertiaScale1 = 0;}
        else {contact.mInvMassScale2 = contact.mInvInertiaScale2 = 0;}
        touched.set(pair[wood]?.GetID().GetIndexAndSequenceNumber() ?? -1, physics.steps());
    };
    listener.OnContactValidate = () => jolt.ValidateResult_AcceptAllContactsForThisBodyPair;
    listener.OnContactAdded = ease;
    listener.OnContactPersisted = ease;
    listener.OnContactRemoved = () => {};
    physics.world.GetPhysicsSystem().SetContactListener(listener);

    return {
        ...physics,
        ground,
        buildMs: performance.now() - started,
        drop: (x, z, lift = 1) => physics.dropBox(x, terrain.height(x, z) + 0.1 + lift, z),
        saplings: (x, z, reach) => physics.find((solid): solid is TreeSolid =>
            solid.kind === "trunk" && !!solid.young && Math.hypot(solid.x - x, solid.z - z) <= reach),
        // The count goes up once a step is done.
        onHeavy: body => touched.get(body.GetIndexAndSequenceNumber()) === physics.steps() - 1,
        blockHeavy: solid => { for (const layer of [layerHeavy, layerHeavyWheels]) {physics.collide(layerYoung, layer, solid);} },
        trunk: id =>
        {
            const solid = physics.solid(id);
            return solid?.kind === "trunk" ? solid : undefined;
        },
        dispose: () =>
        {
            physics.dispose();
            // The binding keeps every listener, and all it refers to, until told.
            jolt.destroy(listener);
        },
    };
}
