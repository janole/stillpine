import { Euler, Vector3 } from "three/webgpu";

import type { ForestPhysics } from "./forest-physics.ts";
import { vehicleRecovery } from "./recovery.ts";
import { eyeLean } from "./rider-weight.ts";
import { readScene } from "./scenes.ts";
import type { Lens, Settings } from "./settings.ts";
import type { Terrain } from "./terrain.ts";
import type { DriverInput, VehicleKind, VehicleState } from "./vehicle.ts";
import { createVehicle, released, roams, vehicles } from "./vehicle.ts";
import { walkGround } from "./walk-ground.ts";
import type { Pose, Trunk } from "./walker.ts";
import { wrapAngle } from "./walker.ts";

// The walker and the driver never consume the same frame of input. The scripted driver
// uses the very same pedals and steering as the keys, sampled once per physics step.
export const driveDuration = 14;

type Camera = "chase" | "cockpit";
type Tilt = Pick<VehicleState, "pitch" | "roll">;

/** Validate a vehicle's name and leave the walk alone on an unknown one. */
export function vehicleKind(name: string | null): VehicleKind | undefined
{
    return name && Object.hasOwn(vehicles, name) ? name as VehicleKind : undefined;
}

/**
 * The vehicle in the scene. An address that names none gets the 4×4 on the opening walk (`opening`),
 * and so does every scene but the sled dog race, but not a named view or the scripted walk, whose pictures and timings compare across builds.
 */
export function chooseVehicle(search: string, { view, route, off }: Pick<Settings, "view" | "route" | "off">): { kind: VehicleKind; opening: boolean } | undefined
{
    if (off.includes("vehicle") || readScene(search)?.race) {return undefined;}
    const name = new URLSearchParams(search).get("vehicle");
    if (name === null) {return (view || route) && !readScene(search) ? undefined : { kind: "offroad", opening: true };}
    const kind = vehicleKind(name);
    return kind && { kind, opening: false };
}

function scripted(terrain: Terrain, pose: Pose, speed: number, time: number): DriverInput
{
    if (time >= driveDuration - 3) {return { ...released, brake: 1 };}
    const road = terrain.roadAt(pose.x, pose.z);
    const target = terrain.roadPoint(road.along + 6);
    const heading = Math.atan2(pose.x - target.x, pose.z - target.z);
    const steer = Math.max(-1, Math.min(1, wrapAngle(pose.yaw - heading) * 1.7));
    return { throttle: Math.max(0, Math.min(0.45, (7 - speed) * 0.3)), brake: speed > 8 ? 0.2 : 0, steer, handbrake: false };
}

/** Try both doors and then the ends, keeping clear of water, trunks and the parked box. */
export function exitPose(terrain: Terrain, trunks: readonly Trunk[], at: Pose, kind: VehicleKind): Pose | undefined
{
    const { width, length } = vehicles[kind];
    const c = Math.cos(at.yaw);
    const s = Math.sin(at.yaw);
    const ground = walkGround(terrain);
    for (const angle of [0, Math.PI, Math.PI / 2, -Math.PI / 2])
    {
        const reach = (Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * length) / 2 + 0.85;
        const right = reach * Math.cos(angle);
        const back = reach * Math.sin(angle);
        const x = at.x + right * c + back * s;
        const z = at.z - right * s + back * c;
        if (ground.canStand(x, z) && trunks.every(t => Math.hypot(t.x - x, t.z - z) > t.radius + 0.35))
        {
            return { x, z, yaw: Math.atan2(x - at.x, z - at.z), pitch: -0.3 };
        }
    }
    return undefined;
}

/** One physics step while driving: the state it starts from, the physics clock, and the `run` that a reset or a seek begins. */
export interface VehicleStep
{
    read: () => VehicleState;
    seconds: number;
    stepSeconds: number;
    run: number;
}

/** Where a vehicle starts over, and what puts the ground there first. */
export interface DrivingGround
{
    /** Where replays start and a vehicle that left the world returns to: a few steps down the walk unless given. */
    start?: Pose;
    /** Makes the ground at a place solid at once, on the road beyond the resident walk. */
    ensure?: (x: number, z: number) => void;
}

/** From a vehicle's middle past its corners, in metres. */
const footing = 3.5;

/** A single vehicle and the transitions between parked, manual and replay. Replays use the start wherever it is `parked`. `listeners` hear of every step while driving. */
export function createDriving(physics: ForestPhysics, terrain: Terrain, trunks: readonly Trunk[], kind: VehicleKind, parked?: Pose, listeners: readonly ((step: VehicleStep) => void)[] = [], ground: DrivingGround = {})
{
    const start = ground.start ?? { ...terrain.roadPoint(terrain.walk.start + 3.5), pitch: 0 };
    // It may stand across the edges of up to four tiles.
    const ensure = ({ x, z }: Pick<Pose, "x" | "z">) =>
    {
        for (const dx of [-footing, footing])
        {
            for (const dz of [-footing, footing]) {ground.ensure?.(x + dx, z + dz);}
        }
    };
    ensure(parked ?? start);
    const recovery = roams(kind) ? vehicleRecovery(terrain, trunks, start, vehicles[kind]) : undefined;
    let vehicle = createVehicle(physics, terrain, kind, parked ?? start);
    // Settle on the actual colliders before the first parked frame.
    for (let i = 0; i < 30; i++) {physics.step();}
    vehicle.park(true);
    let previous = vehicle.motion();
    // Let the driver follow sustained slopes while absorbing short jolts. Advance
    // the reference at physics rate even in chase view and during replay seeks.
    const follow = 1 - Math.exp(-physics.stepSeconds / 0.15);
    let tilt: Tilt = previous;
    let fromTilt = tilt;
    const resetMotion = () =>
    {
        previous = vehicle.motion();
        tilt = previous;
        fromTilt = tilt;
    };
    // A seek or recovery replaces the rig even when the driver stays seated.
    let run = 0;
    let occupied = false;
    /** Whether it stands still until the first pedal. */
    let resting = false;
    let camera: Camera = "chase";
    let ticks: number | undefined;
    let input = released;
    let pedals = released;
    let reverseHold = 0;
    const clearInput = () =>
    {
        input = released;
        pedals = released;
        reverseHold = 0;
    };
    // Only manual input to a vehicle that roams uses S as a direction request. Keep the script's
    // three-second brake application and every other drivetrain literal.
    const manual = () =>
    {
        if (!recovery) {return pedals;}
        const speed = vehicle.forwardSpeed(previous);
        const { throttle, brake, handbrake } = pedals;
        const stopped = 0.15;
        if (brake && !throttle && speed <= stopped)
        {
            // A rebound or downhill rollback alone must never engage reverse.
            if ((speed < -stopped && vehicle.reversing()) || reverseHold >= 0.6)
            {
                return { ...pedals, throttle: -brake, brake: 0 };
            }
            reverseHold = handbrake || speed < -stopped ? 0 : reverseHold + physics.stepSeconds;
        }
        else {reverseHold = 0;}
        if (throttle && (brake || speed < -stopped)) {return { ...pedals, throttle: 0, brake: 1 };}
        return pedals;
    };
    const restart = (at: Pose) =>
    {
        run++;
        ensure(at);
        vehicle.dispose();
        vehicle = createVehicle(physics, terrain, kind, at);
        resetMotion();
        clearInput();
        recovery?.clear();
        ticks = undefined;
    };
    const nearby = (at: Pose) =>
    {
        const here = vehicle.pose();
        return Math.hypot(at.x - here.x, at.z - here.z) <= 4;
    };
    const park = () =>
    {
        occupied = false;
        ticks = undefined;
        clearInput();
        vehicle.input(input);
        vehicle.park(true);
        resetMotion();
    };
    const beforeStep = () =>
    {
        previous = vehicle.motion();
        for (const listener of listeners) {listener({ read: vehicle.state, seconds: physics.steps() * physics.stepSeconds, stepSeconds: physics.stepSeconds, run });}
        if (recovery && physics.steps() % 6 === 0) {recovery.remember(previous, vehicle.angularSpeed());}
        const { bounds } = terrain;
        if (Math.max(Math.abs(previous.x - bounds.x), Math.abs(previous.z - bounds.z)) >= bounds.radius - 12)
        {
            restart(start);
        }
        if (roams(kind))
        {
            fromTilt = tilt;
            tilt = {
                pitch: tilt.pitch + (previous.pitch - tilt.pitch) * follow,
                roll: tilt.roll + wrapAngle(previous.roll - tilt.roll) * follow,
            };
        }
        if (ticks !== undefined)
        {
            // A seek runs ahead of the tiles that arrive with the frames.
            ensure(previous);
            const time = ticks * physics.stepSeconds;
            if (time >= driveDuration)
            {
                vehicle.park(true);
                return;
            }
            input = scripted(terrain, previous, vehicle.speed(), time);
            ticks++;
        }
        else {input = manual();}
        vehicle.input(input);
    };
    const drive = (seconds = 0) =>
    {
        restart(start);
        resting = false;
        camera = "chase";
        occupied = true;
        ticks = 0;
        const steps = Math.round(Math.min(driveDuration, Math.max(0, seconds)) / physics.stepSeconds);
        for (let i = 0; i < steps; i++)
        {
            beforeStep();
            physics.step();
        }
        previous = vehicle.motion();
        fromTilt = tilt;
    };
    const frame = () =>
    {
        const state = vehicle.state();
        const blend = physics.blend();
        for (const axis of ["x", "y", "z"] as const) {state[axis] = previous[axis] + (state[axis] - previous[axis]) * blend;}
        for (const angle of ["pitch", "yaw", "roll"] as const) {state[angle] = previous[angle] + wrapAngle(state[angle] - previous[angle]) * blend;}
        const [from, to] = [previous.lean, state.lean];
        if (from && to) {state.lean = { side: from.side + (to.side - from.side) * blend, fore: from.fore + (to.fore - from.fore) * blend };}
        state.wheels.forEach((wheel, index) =>
        {
            const from = previous.wheels[index];
            if (!from) {return;}
            wheel.centre.lerpVectors(from.centre, wheel.centre, blend);
            wheel.travel = from.travel + (wheel.travel - from.travel) * blend;
            wheel.steer = from.steer + (wheel.steer - from.steer) * blend;
            wheel.spin = from.spin + wrapAngle(wheel.spin - from.spin) * blend;
        });
        const reference = roams(kind) && camera === "cockpit" ? {
            pitch: fromTilt.pitch + (tilt.pitch - fromTilt.pitch) * blend,
            roll: fromTilt.roll + (tilt.roll - fromTilt.roll) * blend,
        } : undefined;
        const running = occupied && (ticks === undefined || ticks * physics.stepSeconds < driveDuration);
        const seconds = (physics.steps() + blend) * physics.stepSeconds;
        return {
            ...state, camera, occupied, scripted: ticks !== undefined, reference,
            dimensions: vehicles[kind], run, running, seconds, stepSeconds: physics.stepSeconds, throttle: input.throttle, handbrake: input.handbrake,
        };
    };
    return {
        frame, nearby, park, drive,
        state: () => ({ ...vehicle.state(), occupied, camera, input: { ...input }, driveTime: ticks === undefined ? undefined : ticks * physics.stepSeconds }),
        hull: () => vehicle.hull,
        occupied: () => occupied,
        /** Gets in from close by; `rest` keeps it standing on a slope until the first pedal. */
        enter: (at: Pose, rest = false) =>
        {
            if (!nearby(at)) {return false;}
            resting = rest;
            vehicle.park(rest);
            occupied = true;
            return true;
        },
        leave: () =>
        {
            const exit = exitPose(terrain, trunks, vehicle.pose(), kind);
            if (exit) {park();}
            return exit;
        },
        switchCamera: () => { camera = camera === "chase" ? "cockpit" : "chase"; },
        right: (road = false) =>
        {
            // It has not moved yet, and a new one would roll.
            if (resting) {return;}
            const here = vehicle.motion();
            if (!recovery) {restart(here); return;}
            recovery.remember(here, vehicle.angularSpeed());
            const at = recovery.destination(here, road);
            if (at) {restart(at);}
        },
        advance: (seconds: number, controls: DriverInput) =>
        {
            const pedal = controls.throttle || controls.brake;
            if (resting ? pedal : ticks !== undefined && (pedal || controls.steer || controls.handbrake))
            {
                resting = false;
                ticks = undefined;
                vehicle.park(false);
            }
            if (ticks === undefined) {pedals = controls;}
            physics.advance(seconds, beforeStep);
        },
        dispose: () => { vehicle.dispose(); },
    };
}

/** Interpolated pose shared by the outline, overlay and driver cameras. */
export type DrivingFrame = ReturnType<ReturnType<typeof createDriving>["frame"]>;

/** Use the walking lens for parked vehicles and for vehicles without their own lenses. */
export function cameraLens(state?: Pick<DrivingFrame, "occupied" | "kind" | "camera">): Lens
{
    if (!state?.occupied || !roams(state.kind)) {return "fov";}
    return state.camera === "cockpit" ? "cockpitFov" : "chaseFov";
}

// Keep at least half the immediate tilt and limit how far the dashboard can move.
function steady(angle: number, reference: number)
{
    return angle + Math.max(-0.035, Math.min(0.035, wrapAngle(reference - angle) * 0.5));
}

/** Keep the eye fixed in the cabin and the chase horizon level over bumps. */
export function driverCamera(terrain: Terrain, state: DrivingFrame, stabilize = true)
{
    const { x, y, z, pitch, yaw, roll, kind, lean = { side: 0, fore: 0 } } = state;
    const chase = state.camera === "chase";
    const [behind, above] = kind === "quad" ? vehicles.quad.chase : [vehicles[kind].length / 2 + 4, 2.45] as const;
    const seat = roams(kind) ? vehicles[kind].eye : [0, 0.74, 0.15] as const;
    const position = chase ? new Vector3(Math.sin(yaw) * behind, above, Math.cos(yaw) * behind)
        : new Vector3(...seat).add(new Vector3(lean.side * eyeLean.side, 0, -lean.fore * eyeLean.fore)).applyEuler(new Euler(pitch, yaw, roll, "YXZ"));
    position.add(new Vector3(x, y, z));
    position.y = Math.max(position.y, terrain.height(position.x, position.z) + 0.35);
    const eye: [number, number, number] = [position.x, position.y, position.z];
    const reference = stabilize && !chase ? state.reference : undefined;
    const elevation = reference ? steady(pitch, reference.pitch) : pitch;
    const bank = reference ? steady(roll, reference.roll) : roll;
    const look = { pitch: chase ? -0.24 : elevation - 0.06, yaw };
    return { pose: { x, z, ...look }, eye, roll: chase ? 0 : bank, look };
}
