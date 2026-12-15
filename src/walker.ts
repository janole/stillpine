import type { Terrain } from "./terrain.ts";

// First-person walking over the shared terrain: a pose on the ground plane plus where it looks,
// stepped from the keys held. Pure, so a Node test can walk off the road and back.

/** Standing eye height above the ground. */
export const eyeHeight = 1.65;
const walkSpeed = 1.4;
const runSpeed = 3.5;
const maxPitch = 1.45;
// Keep clear of the world's edge and stop at the waterline.
const edgeMargin = 12;
const shoreMargin = 0.3;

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

/** Whether a ground position is inside the walkable world. */
export function canStand(terrain: Terrain, x: number, z: number): boolean
{
    const { bounds } = terrain;
    const limit = bounds.radius - edgeMargin;
    return Math.abs(x - bounds.x) <= limit && Math.abs(z - bounds.z) <= limit && terrain.shore(x, z) >= shoreMargin;
}

/** Moves a pose by the input over `seconds`, sliding along the world's edge and the waterline. */
export function stepPose(terrain: Terrain, pose: Pose, input: WalkInput, seconds: number): Pose
{
    const length = Math.hypot(input.forward, input.strafe);
    if (length === 0 || seconds <= 0) {return pose;}
    const distance = (input.run ? runSpeed : walkSpeed) * seconds / Math.max(length, 1);
    const sin = Math.sin(pose.yaw);
    const cos = Math.cos(pose.yaw);
    // Forward is (-sin, -cos) and right is (cos, -sin) in x and z.
    const dx = (-sin * input.forward + cos * input.strafe) * distance;
    const dz = (-cos * input.forward - sin * input.strafe) * distance;
    for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz]] as const)
    {
        if (canStand(terrain, pose.x + mx, pose.z + mz)) {return { ...pose, x: pose.x + mx, z: pose.z + mz };}
    }
    return pose;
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
