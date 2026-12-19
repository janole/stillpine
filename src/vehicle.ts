import { Euler, Quaternion, Vector3 } from "three/webgpu";

import { carHandling, estate, tuneCar } from "./car.ts";
import type { Physics } from "./physics.ts";
import { layerMoving } from "./physics.ts";
import type { Terrain } from "./terrain.ts";
import { wheelSurface } from "./terrain.ts";
import type { Pose } from "./walker.ts";

// Shared Jolt Physics (MIT) rig.
// Dimensions in metres set the collision box, axle positions, camera and debug lines together.
export const vehicles = {
    car: estate,
    quad: { width: 1.1, length: 2, radius: 0.3, mass: 250 },
    buggy: { width: 1.7, length: 3.2, radius: 0.38, mass: 800 },
    tracked: { width: 2.2, length: 4, radius: 0.36, mass: 3500 },
};

/** The single vehicle requested by the address. */
export type VehicleKind = keyof typeof vehicles;

/** Pedals in [0,1] and steering in [-1,1], positive right. */
export interface DriverInput
{
    throttle: number;
    brake: number;
    steer: number;
    handbrake: boolean;
}

export const released: DriverInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

const compressionLimit = 0.14;
const extensionLimit = 0.44;
export const bodyHeight = 0.54;

/** Build a fresh drivetrain so replay and righting also clear the clutch and wheel impulses. */
export function createVehicle(physics: Physics, terrain: Terrain, kind: VehicleKind, at: Pose)
{
    const { jolt, world } = physics;
    const system = world.GetPhysicsSystem();
    const bodies = system.GetBodyInterface();
    const { width, length, radius, mass } = vehicles[kind];
    const half = new jolt.Vec3(width / 2, bodyHeight / 2, length / 2);
    const origin = new jolt.RVec3(at.x, terrain.height(at.x, at.z) + radius + 0.36, at.z);
    const turn = new jolt.Quat(0, Math.sin(at.yaw / 2), 0, Math.cos(at.yaw / 2));
    const creation = new jolt.BodyCreationSettings(new jolt.BoxShape(half), origin, turn, jolt.EMotionType_Dynamic, layerMoving);
    creation.mOverrideMassProperties = jolt.EOverrideMassProperties_CalculateInertia;
    creation.mMassPropertiesOverride.mMass = mass;
    const body = bodies.CreateBody(creation);
    const id = body.GetID();
    bodies.AddBody(id, jolt.EActivation_Activate);
    for (const object of [half, origin, turn, creation]) {jolt.destroy(object);}

    const settings = new jolt.VehicleConstraintSettings();
    settings.mForward.Set(0, 0, -1);
    settings.mMaxPitchRollAngle = Math.PI;
    const tracked = kind === "tracked";
    const mount = (side: number, axle: number) =>
    {
        const wheel = tracked ? new jolt.WheelSettingsTV() : new jolt.WheelSettingsWV();
        wheel.mPosition.Set(side * (width / 2 - 0.12), 0, axle * (length / 2 - radius - 0.1));
        wheel.mWheelForward.Set(0, 0, -1);
        wheel.mRadius = radius;
        wheel.mWidth = 0.22;
        wheel.mSuspensionMinLength = compressionLimit;
        wheel.mSuspensionMaxLength = extensionLimit;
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
        wheeled.mDifferentials.resize(1);
        const drive = wheeled.mDifferentials.at(0);
        drive.mLeftWheel = 0;
        drive.mRightWheel = 1;
        if (kind === "car") {tuneCar(jolt, settings, wheeled);}
        settings.mController = wheeled;
    }
    const constraint = new jolt.VehicleConstraint(body, settings);
    constraint.AddRef();
    jolt.destroy(settings);
    constraint.SetVehicleCollisionTester(new jolt.VehicleCollisionTesterRay(layerMoving));
    const listener = new jolt.VehicleConstraintStepListener(constraint);
    const controller = tracked ? jolt.castObject(constraint.GetController(), jolt.TrackedVehicleController) : jolt.castObject(constraint.GetController(), jolt.WheeledVehicleController);
    const wheels = ["FL", "FR", "RL", "RR"].map((label, index) => ({ label, wheel: constraint.GetWheel(index) }));
    const car = kind === "car" ? carHandling(jolt, constraint, terrain, physics.stepSeconds) : undefined;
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
    const state = () =>
    {
        const here = pose();
        return {
            kind, ...here,
            speed: body.GetLinearVelocity().Length(),
            gear: controller.GetTransmission().GetCurrentGear(),
            rpm: controller.GetEngine().GetCurrentRPM(),
            wheels: wheels.map(({ wheel, label }) =>
            {
                const contact = wheel.HasContact();
                const point = contact ? wheel.GetContactPosition() : undefined;
                const travel = contact ? extensionLimit - wheel.GetSuspensionLength() : 0;
                const mountPoint = wheel.GetSettings().mPosition;
                const centre = new Vector3(mountPoint.GetX(), travel - extensionLimit, mountPoint.GetZ());
                let slip = 0;
                if (point)
                {
                    const longitudinal = wheel.GetContactLongitudinal();
                    const roadSpeed = bodies.GetPointVelocity(id, point).Dot(longitudinal) - wheel.GetContactPointVelocity().Dot(longitudinal);
                    slip = (wheel.GetAngularVelocity() * radius - roadSpeed) / Math.max(1, Math.abs(roadSpeed));
                }
                return { label, centre, travel, slip, steer: wheel.GetSteerAngle(), surface: point ? wheelSurface(terrain, point.GetX(), point.GetZ()).name : "air" };
            }),
        };
    };
    return {
        park, pose, state, speed: () => body.GetLinearVelocity().Length(),
        input: ({ throttle, brake, steer, handbrake }: DriverInput) =>
        {
            if (throttle || steer || brake || handbrake) {bodies.ActivateBody(id);}
            if (tracked)
            {
                controller.SetDriverInput(throttle, 1 + Math.min(0, steer) * 0.8, 1 - Math.max(0, steer) * 0.8, handbrake ? 1 : brake);
            }
            else
            {
                const turn = car?.steer(steer, body.GetLinearVelocity().Length()) ?? steer;
                controller.SetDriverInput(throttle, turn, brake, Number(handbrake));
            }
        },
        dispose: () =>
        {
            park(true);
            jolt.destroy(listener);
            constraint.Release();
            car?.dispose();
            bodies.RemoveBody(id);
            bodies.DestroyBody(id);
        },
    };
}

/** One fixed-step sample, with speed in m/s, travel in metres and signed longitudinal slip. */
export type VehicleState = ReturnType<ReturnType<typeof createVehicle>["state"]>;
