import type { Object3D } from "three/webgpu";
import { Vector3 } from "three/webgpu";

import type { HuskyModel } from "./husky-dog.ts";
import { createHuskies } from "./husky-dog.ts";
import { tugPoint } from "./husky-harness.ts";
import type { Bearing, Contact } from "./husky-motion.ts";
import { createMotion } from "./husky-motion.ts";
import { boneNumber, joints } from "./husky-rig.ts";
import { teamLooks } from "./husky-team.ts";
import type { TeamPose } from "./team-clock.ts";

// The four huskies of the race. They share one body, one harness and one crop of fur, and differ in
// coat, eyes and how they pass the time before the start. The simulation says where each one is;
// its own motion makes strides of that and holds the paws to the trail. Loaded only with the race.

type Place = TeamPose["dogs"][number];

/** One dog of the team. */
export interface TeamDog
{
    group: Object3D;
    /** Where its tug line is tied, in the world. */
    tug: Vector3;
    /** Puts it at its place, `seconds` after the last time. Before the countdown it need not stand ready. */
    move: (place: Place, bearing: Bearing, seconds: number, ready: boolean) => void;
    /** The paws that came down or pushed off on the way to its place. */
    contacts: () => readonly Contact[];
    /** Draws as much fur as is seen from `far` metres, times `quality`, and returns how many strands. */
    detail: (far: number, quality: number) => number;
}

/** Seconds each pastime lasts, about. */
const pastime = 5;
/** Metres from which all the fur grown shows. */
const near = 2.4;

/** Makes the team. `ground` is the height of the trail at a place. */
export function createTeamDogs(ground: (x: number, z: number) => number): TeamDog[]
{
    const models = createHuskies(teamLooks, { density: 0.3, seed: 5, sowings: 10, coarse: 1.4, racing: true });
    return models.map((model, i) => drive(model, i, ground));
}

function drive({ group, thin, pose }: HuskyModel, i: number, ground: (x: number, z: number) => number): TeamDog
{
    const motion = createMotion(11 + i, ground);
    const waits = teamLooks[i]?.waits ?? ["stand"];
    const tug = new Vector3();
    const knot = new Vector3(...tugPoint).sub(new Vector3(...joints.pelvis));
    let waited = 1.3 * i;
    return {
        group, tug,
        move: (place, bearing, seconds, ready) =>
        {
            waited += seconds;
            const idle = ready ? "stand" : waits[Math.floor(waited / pastime) % waits.length] ?? "stand";
            motion.lead({ ...place, ...bearing, idle }, place.y, seconds);
            const { places, lids, sway, tongue } = motion.state();
            pose(places, lids, sway, tongue);
            group.position.set(place.x, place.y, place.z);
            group.rotation.y = place.yaw;
            const pelvis = places[boneNumber("pelvis", 0)];
            if (pelvis) {tug.copy(knot).applyQuaternion(pelvis.q).add(pelvis.p).applyQuaternion(group.quaternion).add(group.position);}
        },
        contacts: motion.contacts,
        detail: (far, quality) => thin(quality * Math.min(1, near / Math.max(far, 0.1))),
    };
}
