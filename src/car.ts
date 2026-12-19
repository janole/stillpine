import type { Jolt } from "./physics.ts";
import type { Terrain } from "./terrain.ts";
import { wheelSurface } from "./terrain.ts";

// Estate tuning for Jolt Physics (MIT). The box includes the overhangs, so its
// wheels sit further in than the ones on the short off-road chassis.
export const estate = {
    width: 1.8, length: 4.6, radius: 0.34, mass: 1500, wheelbase: 2.75,
    // A soft ride with enough damping to settle between ruts.
    frequency: 1.3, damping: 0.65,
    // Short first gear for loose starts, then shift below the 6000 rpm limit.
    torque: 260, finalDrive: 3.9, upRPM: 4800, downRPM: 1800, shiftSeconds: 0.28,
    // More braking up front as load moves forward. Space locks only the rear.
    frontBrake: 1800, rearBrake: 1100, handbrake: 2200,
    // Reduce keyboard lock at speed and ease in over several fixed steps.
    lock: 0.55, halfLockSpeed: 10, steerSeconds: 0.12,
    // The front runs wide first. A locked rear tyre loses some cornering force.
    frontCornering: 0.86, slidingCornering: 0.55,
    // Peak grip falls slightly in damp wheel tracks and sharply on the wet link.
    dry: 0.88, dampLoss: 0.10, wet: 0.55, moss: 0.35, mud: 0.23,
};

/** Set up the estate's automatic and its four springs in front-to-back order. */
export function tuneCar(jolt: Jolt, settings: InstanceType<Jolt["VehicleConstraintSettings"]>, controller: InstanceType<Jolt["WheeledVehicleControllerSettings"]>)
{
    controller.mEngine.mMaxTorque = estate.torque;
    controller.mDifferentials.at(0).mDifferentialRatio = estate.finalDrive;
    const gearbox = controller.mTransmission;
    gearbox.mMode = jolt.ETransmissionMode_Auto;
    gearbox.mShiftUpRPM = estate.upRPM;
    gearbox.mShiftDownRPM = estate.downRPM;
    gearbox.mSwitchTime = estate.shiftSeconds;
    for (let i = 0; i < settings.mWheels.size(); i++)
    {
        const front = i < 2;
        const wheel = jolt.castObject(settings.mWheels.at(i), jolt.WheelSettingsWV);
        wheel.mPosition.SetZ((front ? -1 : 1) * estate.wheelbase / 2);
        wheel.mSuspensionSpring.mFrequency = estate.frequency;
        wheel.mSuspensionSpring.mDamping = estate.damping;
        wheel.mMaxSteerAngle = front ? estate.lock : 0;
        wheel.mMaxBrakeTorque = front ? estate.frontBrake : estate.rearBrake;
        wheel.mMaxHandBrakeTorque = front ? 0 : estate.handbrake;
    }
}

function grip(terrain: Terrain, x: number, z: number)
{
    const { material, damp } = wheelSurface(terrain, x, z);
    switch (material)
    {
        case "water":
        case "mud": return estate.mud;
        case "moss": return estate.moss;
        case "wet": return estate.wet;
        default: return estate.dry - estate.dampLoss * damp;
    }
}

/** Sample grip at the current ray hit, including wheels straddling a verge. */
export function carHandling(jolt: Jolt, constraint: InstanceType<Jolt["VehicleConstraint"]>, terrain: Terrain, dt: number)
{
    let steering = 0;
    const response = 1 - Math.exp(-dt / estate.steerSeconds);
    const controller = jolt.castObject(constraint.GetController(), jolt.WheeledVehicleController);
    // The JS binding installs all four hooks together.
    const callbacks = new jolt.VehicleConstraintCallbacksJS();
    callbacks.OnPreStepCallback = () => {};
    callbacks.OnPostCollideCallback = () => {};
    callbacks.OnPostStepCallback = () => {};
    callbacks.GetCombinedFriction = (index, direction, tyre) =>
    {
        const point = constraint.GetWheel(index).GetContactPosition();
        // Preserve Jolt's square-root response to tyre slip, replacing uniform ground friction.
        const friction = grip(terrain, point.GetX(), point.GetZ()) * Math.sqrt(tyre);
        if (direction === jolt.ETireFrictionDirection_Longitudinal) {return friction;}
        if (index < 2) {return friction * estate.frontCornering;}
        return controller.GetHandBrakeInput() ? friction * estate.slidingCornering : friction;
    };
    callbacks.SetVehicleConstraint(constraint);
    return {
        centre: () => { steering = 0; },
        steer: (input: number, speed: number) =>
        {
            const target = input / (1 + (speed / estate.halfLockSpeed) ** 2);
            steering += (target - steering) * response;
            return steering;
        },
        dispose: () => { jolt.destroy(callbacks); },
    };
}
