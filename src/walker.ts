import type { Terrain } from "./terrain.ts";

// First-person walking over the shared terrain: a pose on the ground plane plus where it looks,
// stepped from the keys held. This is the `simple` walker: it glides over the sampled ground, and
// trunks are circles it slides around rather than stops at. `character.ts` is the `physics` one;
// both are a `Walker`, so the page swaps them with `?walker=`. Pure, so a Node test can walk off
// the road, into a tree and back.

/** Standing eye height above the ground. */
export const eyeHeight = 1.65;
const walkSpeed = 1.4;
const runSpeed = 3.5;
const maxPitch = 1.45;
// Keep clear of the world's edge and stop at the waterline.
const edgeMargin = 12;
const shoreMargin = 0.3;
// Half a walker's shoulder width, kept clear of a trunk's surface.
const bodyRadius = 0.3;

/** A trunk the walker cannot pass through, as a circle on the ground plane. */
export interface Trunk
{
    x: number;
    z: number;
    radius: number;
}

/** Where the walker stands and looks. Yaw follows three.js: 0 looks down -z, positive turns left. */
export interface Pose
{
    x: number;
    z: number;
    yaw: number;
    pitch: number;
}

/** The movement asked for this frame: axes in [-1, 1]. */
export interface WalkInput
{
    forward: number;
    strafe: number;
    run: boolean;
}

/** A way of walking: where it stands and looks, moved by the input each frame. */
export interface Walker
{
    /** The pose at the eye's ground position. */
    pose: () => Pose;
    /** The eye position in metres. */
    eye: () => [number, number, number];
    /** Stands at a pose, at rest. */
    place: (pose: Pose) => void;
    /** Turns by a look delta in radians, then walks by the input for `seconds`. */
    move: (look: { yaw: number; pitch: number }, input: WalkInput, seconds: number) => void;
}

/** The `simple` walker: `stepPose` over the sampler, sliding around the given trunks. */
export function simpleWalker(terrain: Terrain, start: Pose, trunks: readonly Trunk[]): Walker
{
    let pose = start;
    return {
        pose: () => pose,
        eye: () => eyePosition(terrain, pose),
        place: next => { pose = next; },
        move: (look, input, seconds) => { pose = stepPose(terrain, turnPose(pose, look.yaw, look.pitch), input, seconds, trunks); },
    };
}

/** The ground velocity in metres per second that the input asks for, facing along `yaw`. */
export function walkVelocity(yaw: number, input: WalkInput): [number, number]
{
    const length = Math.hypot(input.forward, input.strafe);
    if (length === 0) {return [0, 0];}
    const speed = (input.run ? runSpeed : walkSpeed) / Math.max(length, 1);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    // Forward is (-sin, -cos) and right is (cos, -sin) in x and z.
    return [(-sin * input.forward + cos * input.strafe) * speed, (-cos * input.forward - sin * input.strafe) * speed];
}

/** Whether a ground position is inside the walkable world. */
export function canStand(terrain: Terrain, x: number, z: number): boolean
{
    const { bounds } = terrain;
    const limit = bounds.radius - edgeMargin;
    return Math.abs(x - bounds.x) <= limit && Math.abs(z - bounds.z) <= limit && terrain.shore(x, z) >= shoreMargin;
}

/** Moves a pose by the input over `seconds`, sliding along the world's edge, the waterline and trunks. */
export function stepPose(terrain: Terrain, pose: Pose, input: WalkInput, seconds: number, trunks: readonly Trunk[] = []): Pose
{
    const [vx, vz] = walkVelocity(pose.yaw, input);
    if ((vx === 0 && vz === 0) || seconds <= 0) {return pose;}
    const dx = vx * seconds;
    const dz = vz * seconds;
    for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz]] as const)
    {
        const [x, z] = clearTrunks(trunks, pose.x + mx, pose.z + mz);
        if (canStand(terrain, x, z)) {return { ...pose, x, z };}
    }
    return pose;
}

/** Pushes a ground position out of any trunk it overlaps, so walking into one slides around it. */
export function clearTrunks(trunks: readonly Trunk[], x: number, z: number): [number, number]
{
    for (const trunk of trunks)
    {
        const reach = trunk.radius + bodyRadius;
        const dx = x - trunk.x;
        const dz = z - trunk.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= reach * reach) {continue;}
        const d = Math.sqrt(d2);
        // Dead centre has no direction to push in; step out along +x.
        const [ux, uz] = d > 1e-6 ? [dx / d, dz / d] : [1, 0];
        x = trunk.x + ux * reach;
        z = trunk.z + uz * reach;
    }
    return [x, z];
}

/** Turns a pose by a look delta in radians, keeping the pitch short of straight up or down. */
export function turnPose(pose: Pose, yaw: number, pitch: number): Pose
{
    return { ...pose, yaw: wrapAngle(pose.yaw + yaw), pitch: Math.min(Math.max(pose.pitch + pitch, -maxPitch), maxPitch) };
}

/** The eye position for a pose, following the ground. */
export function eyePosition(terrain: Terrain, pose: Pose): [number, number, number]
{
    return [pose.x, terrain.height(pose.x, pose.z) + eyeHeight, pose.z];
}

/** Wraps an angle into (-π, π]. */
export function wrapAngle(angle: number): number
{
    const turns = Math.round(angle / (2 * Math.PI));
    return angle - turns * 2 * Math.PI;
}
