import type { WalkInput } from "./walker.ts";

// How a walker's body moves, apart from what it collides with: speeds that differ forwards,
// sideways and backwards, a body that takes time to get going, stop and turn, and the eye's small
// rise and fall with each step. Both walkers use it, so it can be compared on either. Every number
// lives in `gaitTable` with its reason. Pure, for the Node tests.

/** The gait's numbers. Speeds in metres per second, times in seconds, angles in radians. */
export const gaitTable = {
    /** An unhurried walk on a forest road. */
    walkSpeed: 1.4,
    /** A jog; only forwards: nobody runs sideways or backwards on rough ground. */
    runSpeed: 3.5,
    /** Sidesteps are shorter and slower than forward steps: about three quarters. */
    sideSpeed: 1.05,
    /** Stepping backwards, unable to see where the foot lands: about two thirds. */
    backSpeed: 0.9,
    /** From standing to a walk: a body leans in for a step or two before it has its pace. */
    startTime: 0.28,
    /** From a walk to standing: quicker than starting, one braking step. */
    stopTime: 0.18,
    /** From a walk up to a run: the longer ramp of lengthening strides. */
    runUpTime: 0.65,
    /** From a run to a walk: a run takes a few strides to bleed off. */
    runDownTime: 0.35,
    /** Turning on the arrow keys: a quarter turn per second, a comfortable look round. */
    turnRate: Math.PI / 2,
    /** Getting a turn going: the shoulders and feet follow the head. */
    turnUpTime: 0.18,
    /** Ending a turn: the eye settles faster than it started. */
    turnDownTime: 0.08,
    /** Steps per second at a walk and a run; slower walking takes slower steps. */
    walkCadence: 1.8,
    runCadence: 2.7,
    /**
     * The eye's rise and fall per step at a walk and a run, in metres. A walker's eyes steady the
     * view against the head's few centimetres of travel, so at a walk a gentle part is left (12 mm
     * read as hectic, 3.5 mm as gliding); a run jars through. Between the two it grows smoothly with speed.
     */
    walkBob: 0.007,
    runBob: 0.016,
    /** Side-to-side sway, once per pair of steps, at a walk and a run, in metres. */
    walkSway: 0.004,
    runSway: 0.006,
    /** How fast the bob fades in and out as walking starts, stops or is blocked. */
    bobFade: 0.15,
} as const;

/** Which parts of the gait are on: momentum ramps speeds and turns, `bob` scales the eye's step motion (zero is off). */
export interface GaitFeel
{
    momentum: boolean;
    bob: number;
    /** Whether the eye glides over a sudden step up or down instead of jumping with the feet. */
    ease: boolean;
}

/** A walker's moving state: its ground velocity in world x and z and how fast it turns. */
export interface Gait
{
    vx: number;
    vz: number;
    /** Yaw rate in radians per second, positive turning left. */
    turning: number;
}

/** A body at rest. */
export const standing: Gait = { vx: 0, vz: 0, turning: 0 };

/** The ground velocity the input asks for when facing along `yaw`, before any ramp. */
export function targetVelocity(yaw: number, input: WalkInput): [number, number]
{
    const { walkSpeed, runSpeed, sideSpeed, backSpeed } = gaitTable;
    const length = Math.hypot(input.forward, input.strafe);
    if (length === 0) {return [0, 0];}
    // The direction of the keys, scaled per axis, so a diagonal blends the two speeds.
    const ahead = input.forward >= 0 ? (input.run ? runSpeed : walkSpeed) : backSpeed;
    const forward = input.forward / length * ahead;
    const strafe = input.strafe / length * sideSpeed;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    // Forward is (-sin, -cos) and right is (cos, -sin) in x and z.
    return [-sin * forward + cos * strafe, -cos * forward - sin * strafe];
}

/** Moves the gait towards what the input asks for over `seconds`; returns the new gait and the yaw turned. */
export function stepGait(gait: Gait, yaw: number, input: WalkInput, seconds: number, feel: GaitFeel): { gait: Gait; yaw: number }
{
    const { walkSpeed, runSpeed, startTime, stopTime, runUpTime, runDownTime, turnRate, turnUpTime, turnDownTime } = gaitTable;
    const wanted = input.turn * turnRate;
    let turning = wanted;
    if (feel.momentum)
    {
        const speeding = Math.abs(wanted) > Math.abs(gait.turning) && wanted * gait.turning >= 0;
        turning = approach(gait.turning, wanted, (speeding ? turnRate / turnUpTime : turnRate / turnDownTime) * seconds);
    }
    // Average the old and new turn rates, so a ramp turns the same however it is sliced.
    const turned = (feel.momentum ? (gait.turning + turning) / 2 : turning) * seconds;
    const [tx, tz] = targetVelocity(yaw + turned, input);
    if (!feel.momentum) {return { gait: { vx: tx, vz: tz, turning }, yaw: turned };}

    const speed = Math.hypot(gait.vx, gait.vz);
    const target = Math.hypot(tx, tz);
    const along = gait.vx * tx + gait.vz * tz;
    // Speeding up in roughly the same direction uses the start or run-up ramp; anything else, such as
    // stopping, slowing or reversing, brakes, so a reversal passes through standing.
    const rate = target > speed && along >= 0
        ? (speed < walkSpeed ? walkSpeed / startTime : (runSpeed - walkSpeed) / runUpTime)
        : (speed > walkSpeed ? runSpeed / runDownTime : walkSpeed / stopTime);
    const dx = tx - gait.vx;
    const dz = tz - gait.vz;
    const gap = Math.hypot(dx, dz);
    const reach = Math.min(1, rate * seconds / Math.max(gap, 1e-12));
    return { gait: { vx: gait.vx + dx * reach, vz: gait.vz + dz * reach, turning }, yaw: turned };
}

/** The eye's step motion: where it is in the stride and how strongly it moves. */
export interface Bob
{
    /** Steps taken, as a running count; the fraction is where in the step the eye is. */
    phase: number;
    /** From zero (still) to one (in full stride), faded so starts and stops ease. */
    strength: number;
    /** The speed the current bob is sized for, smoothed with the strength. */
    speed: number;
}

const stillStrength = 1e-3;

/** A still eye. */
export const stillBob: Bob = { phase: 0, strength: 0, speed: 0 };

/** Advances the bob by the ground distance the body actually moved, which is nothing against a wall or in the air. */
export function stepBob(bob: Bob, moved: number, grounded: boolean, seconds: number): Bob
{
    if (seconds <= 0) {return bob;}
    const { walkSpeed, runSpeed, walkCadence, runCadence, bobFade } = gaitTable;
    const speed = grounded ? moved / seconds : 0;
    const fade = Math.min(1, seconds / bobFade);
    // Below a walk a step is shorter rather than slower, until a shuffle.
    const pace = Math.min(speed / walkSpeed, 1);
    const faded = bob.strength + (pace - bob.strength) * fade;
    // A fade never quite ends; below a hundredth of a millimetre, call it still.
    const strength = faded < stillStrength ? 0 : faded;
    const smoothed = bob.speed + (speed - bob.speed) * fade;
    const cadence = walkCadence + (runCadence - walkCadence) * clamp01((smoothed - walkSpeed) / (runSpeed - walkSpeed));
    const steps = speed > 0 ? cadence * seconds * Math.sqrt(pace) : 0;
    return { phase: bob.phase + steps, strength, speed: smoothed };
}

/** The eye's offset for a bob: metres up, and metres to the walker's right. */
export function bobOffset(bob: Bob, scale: number): { up: number; right: number }
{
    const { walkSpeed, runSpeed, walkBob, runBob, walkSway, runSway } = gaitTable;
    if (scale === 0 || bob.strength === 0) {return { up: 0, right: 0 };}
    const u = clamp01((bob.speed - walkSpeed) / (runSpeed - walkSpeed));
    const running = u * u * (3 - 2 * u);
    const height = walkBob + (runBob - walkBob) * running;
    const sway = walkSway + (runSway - walkSway) * running;
    // Lowest as each foot lands, highest over the standing leg; the sway follows the standing foot.
    const up = -Math.cos(2 * Math.PI * bob.phase) * height * bob.strength * scale;
    const right = Math.sin(Math.PI * bob.phase) * sway * bob.strength * scale;
    return { up, right };
}

function approach(from: number, to: number, by: number): number
{
    return from < to ? Math.min(from + by, to) : Math.max(from - by, to);
}

function clamp01(value: number): number
{
    return Math.min(Math.max(value, 0), 1);
}
