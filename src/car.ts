import type { Jolt } from "./physics.ts";
import type { Terrain } from "./terrain.ts";
import { wheelSurface } from "./terrain.ts";

// The cars and the quad share Jolt Physics (MIT) suspension, automatic and tyre callbacks.
// The estate keeps its soft ride and front drive.
export const estate = {
    width: 1.8, length: 4.6, radius: 0.34, mass: 1500, wheelbase: 2.75, track: 1.56, axleMidpoint: 0, drivenAxles: 1,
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

// A heavy utility wagon. The body origin is the box centre, 5 cm aft of
// the axle midpoint. Carry the running gear low and between the axles.
export const wagon = {
    width: 2.18, length: 4.70, height: 1.54, radius: 0.46, tyreWidth: 0.32, mass: 3400,
    wheelbase: 3.30, track: 1.82, axleMidpoint: -0.05, massOffset: -0.34, drivenAxles: 2,
    // At rest aim for 0.71 m from mount to hub, leaving room for washboard crests.
    minLength: 0.50, maxLength: 0.827, frequency: 1.35, damping: 0.70, antiRoll: [100, 100] as const,
    // Low gearing for the climb. Bias torque to the slower axle as the front unloads.
    torque: 700, finalDrive: 5.4, upRPM: 5300, downRPM: 2100, shiftSeconds: 0.24,
    centreSlip: 1.35, axleSlip: 1.6, wheelInertia: 5,
    // Larger discs for the extra mass and rolling radius, with a rear parking brake.
    frontBrake: 5200, rearBrake: 3300, handbrake: 6000,
    // Wide turning circle and slower steering to settle the tall body between corrections.
    lock: 0.52, halfLockSpeed: 9, steerSeconds: 0.16,
    frontCornering: 0.94, slidingCornering: 0.65,
    // Coarse tread bites into the loose climb and keeps some purchase on the banks.
    dry: 0.96, dampLoss: 0.08, wet: 0.62, moss: 0.52, mud: 0.36,
    // Loose gravel shears before a sideways tyre bites. Without this limit it holds almost
    // to the tipping point and washboard trips the wagon where it should slide.
    sideways: 0.76,
    // Driver sits outboard of the tunnel, just ahead of the axle midpoint.
    eye: [-0.65, 0.43, -0.25] as const,
};

// A utility quad with its rider. The body origin is the box centre, the box ends 0.24 m above the ground.
export const quad = {
    width: 1.14, length: 2, height: 0.54, radius: 0.32, tyreWidth: 0.22, mass: 250,
    wheelbase: 1.27, track: 0.92, axleMidpoint: 0,
    // The seated rider lifts the centre of mass to about two thirds of the track.
    massOffset: 0.055,
    drivenAxles: 1, rearDrive: true, solidRearAxle: true,
    minLength: 0.06, maxLength: 0.25, frequency: 1.9, damping: 0.6,
    // The rear axle turns in one swingarm, so it hardly lets one wheel rise alone. The front does.
    antiRoll: [0, 4000] as const,
    // A small engine spins up at once. The default flywheel would weigh tonnes at the wheels of this.
    torque: 24, finalDrive: 13, upRPM: 5200, downRPM: 2400, shiftSeconds: 0.16, engineInertia: 0.02, wheelInertia: 0.6,
    frontBrake: 230, rearBrake: 130, handbrake: 420,
    // Handlebars: nearly the whole lock up to a fast run, then narrowing quickly, as a held key would flip it.
    lock: 0.62, fullLockSlow: true, halfLockSpeed: 3.8, steerSeconds: 0.1,
    // The rider eases the throttle as the bars go over. A key held down would otherwise outrun every tight turn.
    turnEase: 0.85,
    // The front must let go before the rear, even with the rear wheels spinning: otherwise a
    // small turn under power swings the tail right round. The handbrake still lets it out.
    frontCornering: 0.82, slidingCornering: 0.3, spinCornering: 0.97,
    // Tall lugs at low pressure.
    dry: 0.9, dampLoss: 0.06, wet: 0.62, moss: 0.54, mud: 0.38,
    sideways: 0.82,
    // The rider's eye, a little behind the middle.
    eye: [0, 1.06, 0.22] as const,
    // Closer than behind a car, in metres behind the middle and above it.
    chase: [3.9, 1.95] as const,
};

type Car = typeof estate | typeof wagon | typeof quad;

/** Set up the automatic and four springs in front-to-back order. */
export function tuneCar(car: Car, jolt: Jolt, settings: InstanceType<Jolt["VehicleConstraintSettings"]>, controller: InstanceType<Jolt["WheeledVehicleControllerSettings"]>)
{
    controller.mEngine.mMaxTorque = car.torque;
    if ("engineInertia" in car) {controller.mEngine.mInertia = car.engineInertia;}
    const axles = car.drivenAxles;
    for (let axle = 0; axle < axles; axle++)
    {
        const drive = controller.mDifferentials.at(axle);
        drive.mDifferentialRatio = car.finalDrive;
        if ("axleSlip" in car) {drive.mLimitedSlipRatio = car.axleSlip;}
    }
    if ("centreSlip" in car) {controller.mDifferentialLimitedSlipRatio = car.centreSlip;}
    // Couple left to right on each axle without stiffening a two-wheel bump.
    if ("antiRoll" in car)
    {
        settings.mAntiRollBars.resize(2);
        for (let axle = 0; axle < 2; axle++)
        {
            const bar = settings.mAntiRollBars.at(axle);
            bar.mLeftWheel = axle * 2;
            bar.mRightWheel = axle * 2 + 1;
            bar.mStiffness = car.antiRoll[axle] ?? 0;
        }
    }
    const gearbox = controller.mTransmission;
    gearbox.mMode = jolt.ETransmissionMode_Auto;
    gearbox.mShiftUpRPM = car.upRPM;
    gearbox.mShiftDownRPM = car.downRPM;
    gearbox.mSwitchTime = car.shiftSeconds;
    for (let i = 0; i < settings.mWheels.size(); i++)
    {
        const front = i < 2;
        const wheel = jolt.castObject(settings.mWheels.at(i), jolt.WheelSettingsWV);
        if ("wheelInertia" in car) {wheel.mInertia = car.wheelInertia;}
        wheel.mSuspensionSpring.mFrequency = car.frequency;
        wheel.mSuspensionSpring.mDamping = car.damping;
        wheel.mMaxSteerAngle = front ? car.lock : 0;
        wheel.mMaxBrakeTorque = front ? car.frontBrake : car.rearBrake;
        wheel.mMaxHandBrakeTorque = front ? 0 : car.handbrake;
    }
}

function grip(car: Car, terrain: Terrain, x: number, z: number)
{
    const { material, damp } = wheelSurface(terrain, x, z);
    switch (material)
    {
        case "water":
        case "mud": return car.mud;
        case "moss": return car.moss;
        case "wet": return car.wet;
        default: return car.dry - car.dampLoss * damp;
    }
}

/** Sample grip at the current ray hit, including wheels straddling a verge. */
export function carHandling(car: Car, jolt: Jolt, constraint: InstanceType<Jolt["VehicleConstraint"]>, terrain: Terrain, dt: number)
{
    let steering = 0;
    const response = 1 - Math.exp(-dt / car.steerSeconds);
    const controller = jolt.castObject(constraint.GetController(), jolt.WheeledVehicleController);
    // The JS binding installs all four hooks together.
    const callbacks = new jolt.VehicleConstraintCallbacksJS();
    callbacks.OnPreStepCallback = () => {};
    callbacks.OnPostCollideCallback = () => {};
    callbacks.OnPostStepCallback = () =>
    {
        if (!("solidRearAxle" in car)) {return;}
        // One shaft: both wheels share the angle, and the speed the ground and the engine leave them.
        const [left, right] = [constraint.GetWheel(2), constraint.GetWheel(3)];
        const shared = (left.GetAngularVelocity() + right.GetAngularVelocity()) / 2;
        left.SetAngularVelocity(shared);
        right.SetAngularVelocity(shared);
        right.SetRotationAngle(left.GetRotationAngle());
    };
    callbacks.GetCombinedFriction = (index, direction, tyre) =>
    {
        const point = constraint.GetWheel(index).GetContactPosition();
        const ground = grip(car, terrain, point.GetX(), point.GetZ());
        // Preserve Jolt's square-root response to tyre slip, replacing uniform ground friction.
        const response = Math.sqrt(tyre);
        if (direction === jolt.ETireFrictionDirection_Longitudinal) {return ground * response;}
        const friction = ("sideways" in car ? Math.min(ground, car.sideways) : ground) * response;
        if (index < 2) {return friction * car.frontCornering;}
        if ("spinCornering" in car && !controller.GetHandBrakeInput())
        {
            // A wheel that spins digs through the gravel and lets the tail out.
            const spin = Math.min(1, jolt.castObject(constraint.GetWheel(index), jolt.WheelWV).mLongitudinalSlip / 0.3);
            return friction * (1 + (car.spinCornering - 1) * spin);
        }
        return controller.GetHandBrakeInput() ? friction * car.slidingCornering : friction;
    };
    callbacks.SetVehicleConstraint(constraint);
    return {
        centre: () => { steering = 0; },
        steer: (input: number, speed: number) =>
        {
            const narrowing = (speed / car.halfLockSpeed) ** 2;
            const target = input / ("fullLockSlow" in car ? Math.hypot(1, narrowing) : 1 + narrowing);
            steering += (target - steering) * response;
            return steering;
        },
        dispose: () => { jolt.destroy(callbacks); },
    };
}
