import { Euler, Quaternion, Vector3 } from "three/webgpu";

import { carHandling, estate, quad, tuneCar, wagon } from "./car.ts";
import type { ForestPhysics } from "./forest-physics.ts";
import { layerHeavy, layerHeavyWheels } from "./forest-physics.ts";
import type { Hull } from "./impacts.ts";
import { layerMoving } from "./physics.ts";
import { riderWeight } from "./rider-weight.ts";
import type { Terrain } from "./terrain.ts";
import { wheelSurface } from "./terrain.ts";
import type { Pose } from "./walker.ts";

// Shared Jolt Physics (MIT) rig.
// Dimensions in metres set the collision box, axle positions, camera and debug lines together.
const chassis = { height: 0.54, tyreWidth: 0.22, minLength: 0.14, maxLength: 0.44 };
export const vehicles = {
    offroad: wagon,
    car: { ...chassis, ...estate },
    quad,
    buggy: { ...chassis, width: 1.7, length: 3.2, radius: 0.38, mass: 800 },
    tracked: { ...chassis, width: 2.2, length: 4, radius: 0.36, mass: 3500 },
};

/** The single vehicle requested by the address. */
export type VehicleKind = keyof typeof vehicles;

/** The vehicles that reverse on a held brake, recover to a clear place and bring the map. */
export function roams(kind: VehicleKind | undefined): kind is "offroad" | "quad"
{
    return kind === "offroad" || kind === "quad";
}

/** Signed throttle (negative in reverse), brake in [0,1] and steering in [-1,1], positive right. */
export interface DriverInput
{
    throttle: number;
    brake: number;
    steer: number;
    handbrake: boolean;
}

/** Where a tyre meets the ground, the level direction it rolls in (`ax`, `az`) and its motion in m/s. */
export interface TreadContact
{
    x: number;
    y: number;
    z: number;
    ax: number;
    az: number;
    /** The wheel's speed over the ground, its tread's speed around the hub, and its slide to the right. */
    road: number;
    speed: number;
    drift: number;
}

export const released: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

/** Where the rev scale ends and turns red, and where the speed scale ends in km/h. The HUD and the cockpit share them. */
export const dialScale = { topRpm: 6000, redRpm: 5500, topSpeed: 120 } as const;

/** The automatic transmission display shared by the instruments and telemetry. */
export function gearLabel(gear: number)
{
    return gear < 0 ? "R" : gear === 0 ? "N" : String(gear);
}

/** Build a fresh drivetrain so replay and righting also clear the clutch and wheel impulses. */
export function createVehicle(physics: ForestPhysics, terrain: Terrain, kind: VehicleKind, at: Pose)
{
    const { jolt, world } = physics;
    const system = world.GetPhysicsSystem();
    const bodies = system.GetBodyInterface();
    const { width, length, radius, mass, height, tyreWidth, minLength, maxLength } = vehicles[kind];
    const half = new jolt.Vec3(width / 2, height / 2, length / 2);
    const origin = new jolt.RVec3(at.x, terrain.height(at.x, at.z) + radius + (roams(kind) ? maxLength : 0.36), at.z);
    const turn = new jolt.Quat(0, Math.sin(at.yaw / 2), 0, Math.cos(at.yaw / 2));
    let shape: InstanceType<typeof jolt.Shape> = new jolt.BoxShape(half);
    if (roams(kind))
    {
        const offset = new jolt.Vec3(0, vehicles[kind].massOffset, vehicles[kind].axleMidpoint);
        shape = new jolt.OffsetCenterOfMassShape(shape, offset);
        jolt.destroy(offset);
    }
    const creation = new jolt.BodyCreationSettings(shape, origin, turn, jolt.EMotionType_Dynamic, kind === "offroad" ? layerHeavy : layerMoving);
    creation.mOverrideMassProperties = jolt.EOverrideMassProperties_CalculateInertia;
    creation.mMassPropertiesOverride.mMass = mass;
    const body = bodies.CreateBody(creation);
    const id = body.GetID();
    bodies.AddBody(id, jolt.EActivation_Activate);
    for (const object of [half, origin, turn, creation]) {jolt.destroy(object);}

    const settings = new jolt.VehicleConstraintSettings();
    settings.mForward.Set(0, 0, -1);
    settings.mMaxPitchRollAngle = Math.PI;
    const tuning = kind === "car" || roams(kind) ? vehicles[kind] : undefined;
    const tracked = kind === "tracked";
    const mount = (side: number, axle: number) =>
    {
        const wheel = tracked ? new jolt.WheelSettingsTV() : new jolt.WheelSettingsWV();
        const halfTrack = tuning ? tuning.track / 2 : width / 2 - 0.12;
        const z = tuning ? tuning.axleMidpoint + axle * tuning.wheelbase / 2 : axle * (length / 2 - radius - 0.1);
        wheel.mPosition.Set(side * halfTrack, 0, z);
        wheel.mWheelForward.Set(0, 0, -1);
        wheel.mRadius = radius;
        wheel.mWidth = tyreWidth;
        wheel.mSuspensionMinLength = minLength;
        wheel.mSuspensionMaxLength = maxLength;
        if (wheel instanceof jolt.WheelSettingsWV)
        {
            wheel.mMaxSteerAngle = axle < 0 ? 0.55 : 0;
            if (axle < 0) {wheel.mMaxHandBrakeTorque = 0;}
        }
        // A rigid track needs to scrub sideways to turn around the bend.
        else {wheel.mLateralFriction = 0.6;}
        settings.mWheels.push_back(wheel);
    };
    for (const axle of [-1, 1])
    {
        mount(-1, axle);
        mount(1, axle);
    }
    if (tracked)
    {
        const tracks = new jolt.TrackedVehicleControllerSettings();
        for (const side of [0, 1])
        {
            const track = tracks.get_mTracks(side);
            track.mDrivenWheel = side;
            track.mWheels.push_back(side);
            track.mWheels.push_back(side + 2);
        }
        settings.mController = tracks;
    }
    else
    {
        const wheeled = new jolt.WheeledVehicleControllerSettings();
        const axles = tuning?.drivenAxles ?? 1;
        const first = tuning && "rearDrive" in tuning ? 2 : 0;
        wheeled.mDifferentials.resize(axles);
        for (let axle = 0; axle < axles; axle++)
        {
            const drive = wheeled.mDifferentials.at(axle);
            drive.mLeftWheel = first + axle * 2;
            drive.mRightWheel = first + axle * 2 + 1;
            drive.mEngineTorqueRatio = 1 / axles;
        }
        if (tuning) {tuneCar(tuning, jolt, settings, wheeled);}
        settings.mController = wheeled;
    }
    const constraint = new jolt.VehicleConstraint(body, settings);
    constraint.AddRef();
    jolt.destroy(settings);
    const up = new jolt.Vec3(0, 1, 0);
    // A light quad's tyre that meets the steep side of a pebble would stop as if at a wall. Its tyres roll over those.
    const steepest = (kind === "quad" ? 60 : 80) * Math.PI / 180;
    constraint.SetVehicleCollisionTester(new jolt.VehicleCollisionTesterRay(kind === "offroad" ? layerHeavyWheels : layerMoving, up, steepest));
    jolt.destroy(up);
    const listener = new jolt.VehicleConstraintStepListener(constraint);
    const controller = tracked ? jolt.castObject(constraint.GetController(), jolt.TrackedVehicleController) : jolt.castObject(constraint.GetController(), jolt.WheeledVehicleController);
    const wheels = ["FL", "FR", "RL", "RR"].map((label, index) => ({ label, wheel: constraint.GetWheel(index) }));
    const car = tuning ? carHandling(tuning, jolt, constraint, terrain, physics.stepSeconds) : undefined;
    const rider = kind === "quad" ? riderWeight(jolt, body, physics.stepSeconds) : undefined;
    let parked = false;
    system.AddConstraint(constraint);
    system.AddStepListener(listener);

    // Keep an unoccupied body collidable even if the ground tile under it streams out.
    const park = (value: boolean) =>
    {
        if (parked === value) {return;}
        parked = value;
        if (parked)
        {
            system.RemoveStepListener(listener);
            system.RemoveConstraint(constraint);
            car?.centre();
            rider?.sitUp();
            for (const { wheel } of wheels) {wheel.SetAngularVelocity(0);}
            bodies.DeactivateBody(id);
            bodies.SetMotionType(id, jolt.EMotionType_Kinematic, jolt.EActivation_DontActivate);
        }
        else
        {
            bodies.SetMotionType(id, jolt.EMotionType_Dynamic, jolt.EActivation_Activate);
            system.AddConstraint(constraint);
            system.AddStepListener(listener);
        }
    };
    const pose = () =>
    {
        const p = body.GetPosition();
        const q = body.GetRotation();
        const rotation = new Quaternion(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
        const { x: pitch, y: yaw, z: roll } = new Euler().setFromQuaternion(rotation, "YXZ");
        return { x: p.GetX(), y: p.GetY(), z: p.GetZ(), yaw, pitch, roll };
    };
    const wheelPose = ({ wheel }: typeof wheels[number]) =>
    {
        const travel = wheel.HasContact() ? maxLength - wheel.GetSuspensionLength() : 0;
        const mountPoint = wheel.GetSettings().mPosition;
        const centre = new Vector3(mountPoint.GetX(), travel - maxLength, mountPoint.GetZ());
        return { centre, travel, steer: wheel.GetSteerAngle(), spin: wheel.GetRotationAngle() };
    };
    const motion = () => ({ ...pose(), lean: rider?.lean(), wheels: wheels.map(wheelPose) });
    const state = () =>
    {
        const here = pose();
        return {
            kind, ...here, lean: rider?.lean(),
            speed: body.GetLinearVelocity().Length(),
            gear: controller.GetTransmission().GetCurrentGear(),
            shifting: controller.GetTransmission().IsSwitchingGear(),
            rpm: controller.GetEngine().GetCurrentRPM(),
            wheels: wheels.map(entry =>
            {
                const { wheel, label } = entry;
                const contact = wheel.HasContact();
                const point = contact ? wheel.GetContactPosition() : undefined;
                let slip = 0;
                let scrub = 0;
                let tread: TreadContact | undefined;
                if (point)
                {
                    const longitudinal = wheel.GetContactLongitudinal();
                    const lateral = wheel.GetContactLateral();
                    const velocity = bodies.GetPointVelocity(id, point);
                    const ground = wheel.GetContactPointVelocity();
                    const roadSpeed = velocity.Dot(longitudinal) - ground.Dot(longitudinal);
                    const sliding = wheel.GetAngularVelocity() * radius - roadSpeed;
                    slip = sliding / Math.max(1, Math.abs(roadSpeed));
                    scrub = Math.hypot(sliding, velocity.Dot(lateral) - ground.Dot(lateral));
                    const level = Math.max(1e-3, Math.hypot(longitudinal.GetX(), longitudinal.GetZ()));
                    const [ax, az] = [longitudinal.GetX() / level, longitudinal.GetZ() / level];
                    tread = {
                        x: point.GetX(), y: point.GetY(), z: point.GetZ(), ax, az, road: roadSpeed, speed: roadSpeed + sliding,
                        drift: velocity.GetZ() * ax - velocity.GetX() * az,
                    };
                }
                const impulse = contact ? wheel.GetLongitudinalLambda() : 0;
                return { label, ...wheelPose(entry), slip, scrub, tread, impulse, surface: point ? wheelSurface(terrain, point.GetX(), point.GetZ()).name : "air" };
            }),
        };
    };
    // The chassis as young trees meet it (`impacts.ts`).
    const place = new jolt.RVec3(0, 0, 0);
    const impulse = new jolt.Vec3(0, 0, 0);
    const hull: Hull = {
        width, length, mass, pose,
        velocityAt: (x, y, z) =>
        {
            place.Set(x, y, z);
            const velocity = bodies.GetPointVelocity(id, place);
            return [velocity.GetX(), velocity.GetZ()];
        },
        push: (ix, iz, x, y, z) =>
        {
            if (parked) {return;}
            place.Set(x, y, z);
            impulse.Set(ix, 0, iz);
            bodies.AddImpulse(id, impulse, place);
        },
    };
    return {
        hull, park, pose, motion, state, speed: () => body.GetLinearVelocity().Length(),
        reversing: () => controller.GetTransmission().GetCurrentGear() < 0,
        angularSpeed: () => body.GetAngularVelocity().Length(),
        forwardSpeed: ({ yaw, pitch }: Pose) =>
        {
            const v = body.GetLinearVelocity();
            return v.GetY() * Math.sin(pitch) - (v.GetX() * Math.sin(yaw) + v.GetZ() * Math.cos(yaw)) * Math.cos(pitch);
        },
        input: ({ throttle, brake, steer, handbrake }: DriverInput) =>
        {
            if (throttle || steer || brake || handbrake) {bodies.ActivateBody(id);}
            if (!parked && body.IsActive()) {rider?.step(wheels.some(({ wheel }) => wheel.HasContact()));}
            if (tracked)
            {
                controller.SetDriverInput(throttle, 1 + Math.min(0, steer) * 0.8, 1 - Math.max(0, steer) * 0.8, handbrake ? 1 : brake);
            }
            else
            {
                const turn = car?.steer(steer, body.GetLinearVelocity().Length()) ?? steer;
                const eased = kind === "quad" ? 1 - quad.turnEase * Math.sqrt(Math.abs(turn)) : 1;
                controller.SetDriverInput(throttle * eased, turn, brake, Number(handbrake));
            }
        },
        dispose: () =>
        {
            park(true);
            jolt.destroy(listener);
            jolt.destroy(place);
            jolt.destroy(impulse);
            constraint.Release();
            car?.dispose();
            rider?.dispose();
            bodies.RemoveBody(id);
            bodies.DestroyBody(id);
        },
    };
}

/** One fixed-step sample, with speed in m/s, travel in metres and signed longitudinal slip and impulse (N·s). */
export type VehicleState = ReturnType<ReturnType<typeof createVehicle>["state"]>;
