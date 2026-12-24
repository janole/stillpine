import { Matrix4, Quaternion, Vector3 } from "three/webgpu";

// Two arms reaching for something held in front of the camera. All places are seen from the
// camera: x to the right, y up, -z ahead. The bones never stretch. The shoulders rest beside and
// below the view, come forward as far as the reach needs and stay out of sight while they can.
// Beyond them the jacket runs on to the chest, which is never in view, so no sleeve ends in sight.

/** Metres from the shoulder to the elbow, on to the wrist, and from there to the middle of what the hand holds. */
export const armLengths = { upper: 0.34, fore: 0.3, hand: 0.093 } as const;

/** The left or the right arm. */
export type Side = -1 | 1;

/** One arm, bent. */
export interface Arm
{
    side: Side;
    /** The middle of the fist. */
    grip: Vector3;
    /** Turns a fist that holds a bar along +y, thumb up, its wrist along +z and its back to the outside. */
    hand: Quaternion;
    wrist: Vector3;
    elbow: Vector3;
    shoulder: Vector3;
    chest: Vector3;
}

/** The wrist in a fist's own space; x is mirrored for a left hand. */
export const wristAt = { x: 0.016, z: Math.sqrt(armLengths.hand ** 2 - 0.016 ** 2) } as const;

// Neither locked straight nor folded onto itself.
const longest = 0.97 * (armLengths.upper + armLengths.fore);
const shortest = 0.3;
// Out of sight below the tallest view there is, 90 degrees, by the width of a shoulder.
const width = 0.09;
const below = new Vector3(0, Math.SQRT1_2, -Math.SQRT1_2);

/** How far a place is from being out of sight below any view, with `room` around it. Negative once it is. */
export function inSight(place: Vector3, room = width): number
{
    return place.dot(below) + room;
}

const askew = 0.5;
const across = (v: Vector3, axis: Vector3): Vector3 => v.addScaledVector(axis, -v.dot(axis));

function shoulderFor(wrist: Vector3, side: Side): Vector3
{
    const shoulder = new Vector3(0.2 * side, -0.33, 0.05);
    const away = new Vector3(0.35 * side, -0.45, 0.8).normalize();
    // It draws back from a hand close to it, always the same way, so it can't flip round the hand.
    shoulder.addScaledVector(away, Math.max(0, shortest + 0.04 + wrist.clone().sub(shoulder).dot(away)));
    const arm = new Vector3();
    // Between out of sight and within reach, by turns; the reach has the last word.
    for (let i = 0; i < 16; i++)
    {
        shoulder.addScaledVector(below, -Math.max(0, inSight(shoulder)));
        arm.subVectors(shoulder, wrist);
        const far = arm.length();
        shoulder.copy(wrist).addScaledVector(arm, Math.min(longest, Math.max(shortest, far)) / far);
    }
    return shoulder;
}

/** Bends an arm to a fist at `grip` round a bar that runs `along`, thumb first. `behind` is where the wrist would rather be. */
export function reachArm(side: Side, grip: Vector3, along: Vector3, behind: Vector3): Arm
{
    const bar = along.clone().normalize();
    // The forearm comes from the body, so the fist turns about the bar to meet it, by less than a
    // quarter turn either way.
    const rear = across(behind.clone(), bar).normalize();
    const flank = bar.clone().cross(rear);
    const home = new Vector3(0.4 * side, -0.75, 0.6).sub(grip).normalize();
    const back = rear.multiplyScalar(0.4 + Math.max(0, home.dot(rear))).addScaledVector(flank, home.dot(flank)).normalize();
    // A fist can hold a bar a little askew.
    back.addScaledVector(bar, askew * home.dot(bar)).normalize();
    const thumb = across(bar.clone(), back).normalize();
    const hand = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(thumb.clone().cross(back), thumb, back));
    const wrist = new Vector3(wristAt.x * side, 0, wristAt.z).applyQuaternion(hand).add(grip);
    const shoulder = shoulderFor(wrist, side);

    const line = wrist.clone().sub(shoulder);
    const far = line.length();
    line.divideScalar(far);
    const { upper, fore } = armLengths;
    const foot = (upper ** 2 - fore ** 2 + far ** 2) / (2 * far);
    // Elbows hang out and down, and behind the fist.
    const out = across(new Vector3(0.95 * side, -0.1, -0.2).addScaledVector(back, 0.4), line).normalize();
    const elbow = shoulder.clone().addScaledVector(line, foot).addScaledVector(out, Math.sqrt(Math.max(0, upper ** 2 - foot ** 2)));
    const chest = new Vector3(0.1 * side, Math.min(-0.7, shoulder.y - 0.15), 0.12);
    return { side, grip: grip.clone(), hand, wrist, elbow, shoulder, chest };
}
