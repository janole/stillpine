import { Quaternion, Vector3 } from "three/webgpu";

import { smoothstep } from "./noise.ts";

// The joints of the study husky (`husky.html`) and how a frame of numbers bends them. Metres, y up,
// nose towards -z, so its left is -x. Trunk, neck, head and tail turn from the pelvis outwards; the
// legs are solved afterwards from where the paws are. Every bone ends up in the dog's own space.

type Vec = readonly [number, number, number];

/** Where each joint sits in the standing dog the coat is grown on. Paired joints are the right one's. */
export const joints = {
    pelvis: [0, 0.482, 0.262], loin: [0, 0.486, 0.125], chest: [0, 0.465, -0.04],
    neck: [0, 0.49, -0.175], nape: [0, 0.57, -0.245], head: [0, 0.655, -0.29],
    jaw: [0, 0.667, -0.37], tongue: [0, 0.655, -0.415], lick: [0, 0.652, -0.455],
    ear: [0.052, 0.765, -0.325], eye: [0.038, 0.7155, -0.402],
    tail0: [0, 0.51, 0.337], tail1: [0, 0.516, 0.387], tail2: [0, 0.518, 0.437], tail3: [0, 0.518, 0.487], tail4: [0, 0.516, 0.537], tail5: [0, 0.512, 0.587],
    blade: [0.052, 0.5, -0.135], upper: [0.078, 0.375, -0.215], fore: [0.08, 0.275, -0.15], wrist: [0.074, 0.098, -0.17], paw: [0.074, 0.028, -0.188],
    thigh: [0.06, 0.448, 0.27], shin: [0.076, 0.3, 0.224], hock: [0.072, 0.144, 0.352], foot: [0.072, 0.028, 0.33],
} as const satisfies Record<string, Vec>;

export type JointName = keyof typeof joints;
const paired = new Set<JointName>(["ear", "eye", "blade", "upper", "fore", "wrist", "paw", "thigh", "shin", "hock", "foot"]);

/** One bone: a joint on the middle line, or one of a pair. */
export interface Bone
{
    name: string;
    joint: JointName;
    side: -1 | 0 | 1;
    at: Vector3;
}

/** Every bone, left before right. */
export const bones: readonly Bone[] = (Object.keys(joints) as JointName[]).flatMap(joint =>
    (paired.has(joint) ? [-1, 1] as const : [0] as const).map(side =>
    {
        const [x, y, z] = joints[joint];
        return { name: joint + (side < 0 ? "L" : side > 0 ? "R" : ""), joint, side, at: new Vector3(side ? x * side : x, y, z) };
    }));

const numbers = new Map(bones.map(({ name }, i) => [name, i]));

/** A bone's place in the skeleton. */
export function boneNumber(joint: JointName, side: number): number
{
    return numbers.get(joint + (paired.has(joint) ? side < 0 ? "L" : "R" : "")) ?? 0;
}

const turns = ["pelvis", "loin", "chest", "neck", "nape", "head"] as const;
const channelNames = [
    // Metres the pelvis moves, and radians each part turns: nose up, to the left, leaning left.
    "x", "y", "z",
    ...turns.flatMap(part => [`${part}Pitch`, `${part}Yaw`, `${part}Roll`] as const),
    // From 0 to 1: mouth open, tongue out, ears laid back, lids shut, rump on its hocks.
    "jaw", "tongue", "earsBack", "lids", "hocks",
    // Radians each ear turns outwards and the eyes look left and up.
    "earL", "earR", "gazeYaw", "gazePitch",
    // Radians the tail's root lifts from straight back, each joint curls on, and it swings left.
    "tailLift", "tailCurl", "tailYaw",
    // Metres each paw stands from its place: left and right fore, left and right hind.
    ...["LF", "RF", "LH", "RH"].flatMap(leg => [`${leg}x`, `${leg}y`, `${leg}z`, `${leg}curl`] as const),
] as const;

export type Channel = (typeof channelNames)[number];
export const channels: readonly Channel[] = channelNames;

/** One posture. Missing channels are 0, the bind pose. */
export type Frame = Record<string, number>;

/** One paw in the dog's space, and how far it is folded back. */
export interface PawPlace { x: number; y: number; z: number; curl: number }

/** Where a bone goes, in the dog's space, and how much larger than built it is. */
export interface BonePlace { p: Vector3; q: Quaternion; size: number }

/** A head a little too big for the body is what makes a dog look young. */
const headSize = 1.17;

const rightward = new Vector3(1, 0, 0);
const upward = new Vector3(0, 1, 0);
const backward = new Vector3(0, 0, 1);

function turned(pitch: number, yaw: number, roll: number): Quaternion
{
    return new Quaternion().setFromAxisAngle(upward, yaw)
        .multiply(new Quaternion().setFromAxisAngle(rightward, pitch))
        .multiply(new Quaternion().setFromAxisAngle(backward, roll));
}

const bind = (joint: JointName, side = 0): Vector3 =>
{
    const [x, y, z] = joints[joint];
    return new Vector3(side ? x * side : x, y, z);
};

/** Where a paw rests under a standing dog. */
export function pawHome(leg: number): Vector3
{
    return bind(leg < 2 ? "paw" : "foot", leg % 2 ? 1 : -1);
}

/** How far a leg of bones `long` in all stretches towards something `far` away: ever less as it straightens, so that it never snaps straight. */
function stretch(far: number, long: number): number
{
    const [from, room] = [0.89 * long, 0.095 * long];
    return far < from ? far : from + room * (1 - Math.exp((from - far) / room));
}

/** The middle joint of two bones reaching from `a` to `b`, bent towards `pole`; `b` comes nearer if out of reach. */
function middle(a: Vector3, b: Vector3, first: number, second: number, pole: Vector3): { knee: Vector3; end: Vector3; reach: number }
{
    const along = b.clone().sub(a);
    const wanted = along.length();
    const span = Math.min(Math.max(wanted, Math.abs(first - second) + 0.004), (first + second) * 0.998);
    along.divideScalar(Math.max(wanted, 1e-6));
    const out = pole.clone().addScaledVector(along, -pole.dot(along)).normalize();
    const share = (first * first - second * second + span * span) / (2 * span);
    const knee = a.clone().addScaledVector(along, share).addScaledVector(out, Math.sqrt(Math.max(0, first * first - share * share)));
    return { knee, end: a.clone().addScaledVector(along, span), reach: wanted / (first + second) };
}

/** Which way a leg bends, square to it and `out` to the side: 1 for a knee, forwards under the body, -1 for an elbow. It follows the leg round, so that it never flips. */
function bend(from: Vector3, to: Vector3, facing: Quaternion, out: number, way: 1 | -1): Vector3
{
    const right = rightward.clone().applyQuaternion(facing);
    return right.clone().cross(to.clone().sub(from).normalize()).normalize().multiplyScalar(way).addScaledVector(right, out);
}

/** Works out all bones of a frame with its paws placed. `reach` is how far each leg is stretched, 1 being straight. */
export function solve(frame: Frame, paws: readonly PawPlace[]): { places: BonePlace[]; reach: number[] }
{
    const get = (key: Channel): number => frame[key] ?? 0;
    const places = bones.map(({ at }) => ({ p: at.clone(), q: new Quaternion(), size: 1 }));
    const set = (joint: JointName, side: number, p: Vector3, q: Quaternion): BonePlace =>
    {
        const place = places[boneNumber(joint, side)] ?? { p, q, size: 1 };
        place.p.copy(p);
        place.q.copy(q);
        return place;
    };
    // A child rides on its parent and adds its own turn.
    const hang = (joint: JointName, side: number, parent: BonePlace, from: JointName, turn: Quaternion, fromSide = 0): BonePlace =>
    {
        const place = set(joint, side, bind(joint, side).sub(bind(from, fromSide)).multiplyScalar(parent.size).applyQuaternion(parent.q).add(parent.p), parent.q.clone().multiply(turn));
        place.size = joint === "head" ? headSize : parent.size;
        return place;
    };

    const pelvis = set("pelvis", 0, bind("pelvis").add(new Vector3(get("x"), get("y"), get("z"))), turned(get("pelvisPitch"), get("pelvisYaw"), get("pelvisRoll")));
    let last: BonePlace = pelvis;
    const trunk = { pelvis } as Record<(typeof turns)[number], BonePlace>;
    for (const [i, part] of turns.entries())
    {
        if (i === 0) {continue;}
        last = trunk[part] = hang(part, 0, last, turns[i - 1] ?? "pelvis", turned(get(`${part}Pitch`), get(`${part}Yaw`), get(`${part}Roll`)));
    }
    const jaw = hang("jaw", 0, trunk.head, "head", turned(0.03 - 0.65 * get("jaw"), 0, 0));
    const out = get("tongue");
    const tongue = hang("tongue", 0, jaw, "jaw", turned(-0.12 * out, 0, 0));
    tongue.p.add(new Vector3(0, 0.007 * out - 0.004, -0.03 * out + 0.03).applyQuaternion(jaw.q));
    hang("lick", 0, tongue, "tongue", turned(-1.05 * out, 0, 0));
    for (const side of [-1, 1])
    {
        const back = get("earsBack");
        hang("ear", side, trunk.head, "head", turned(-0.75 * back, -side * (get(side < 0 ? "earL" : "earR") + 0.5 * back), -side * 0.32 * back));
        hang("eye", side, trunk.head, "head", turned(get("gazePitch"), get("gazeYaw"), 0));
    }
    let tail: BonePlace = pelvis;
    for (let i = 0; i < 6; i++)
    {
        const joint = ("tail" + i) as JointName;
        const pitch = i ? -get("tailCurl") : -get("tailLift");
        tail = hang(joint, 0, tail, i ? ("tail" + (i - 1)) as JointName : "pelvis", turned(pitch, get("tailYaw") * (i ? 0.55 : 0.8), 0));
    }

    const reach: number[] = [];
    for (const [leg, paw] of paws.entries())
    {
        const side = leg % 2 ? 1 : -1;
        const front = leg < 2;
        const body = front ? trunk.chest : pelvis;
        const root = front ? "chest" : "pelvis";
        const aim = (joint: JointName, next: JointName, from: Vector3, to: Vector3, parent: Quaternion): Quaternion =>
        {
            const was = bind(next, side).sub(bind(joint, side)).normalize().applyQuaternion(parent);
            const q = new Quaternion().setFromUnitVectors(was, to.clone().sub(from).normalize()).multiply(parent);
            set(joint, side, from, q);
            return q;
        };
        const place = new Vector3(paw.x, paw.y, paw.z);
        // The heading of the body on the ground. Paws point along it.
        const nose = new Vector3(0, 0, -1).applyQuaternion(body.q);
        const heading = Math.atan2(-nose.x, -nose.z + 1e-6);
        const level = new Quaternion().setFromAxisAngle(upward, Math.abs(heading) < 1.4 ? heading : 0);
        const sole = level.clone().multiply(new Quaternion().setFromAxisAngle(rightward, -paw.curl));
        set(front ? "paw" : "foot", side, place, sole);
        if (front)
        {
            const top = bind("blade", side).sub(bind(root)).applyQuaternion(body.q).add(body.p);
            const rest = bind("upper", side).sub(bind(root)).applyQuaternion(body.q).add(body.p);
            // The pastern gives under the leg and folds back in the air.
            const ankle = bind("wrist", side).sub(bind("paw", side)).applyAxisAngle(rightward, 0.35 * (place.z - rest.z) - 0.62 * paw.curl).applyQuaternion(level).add(place);
            // The shoulder blade swings with the reach and slides under the coat.
            const swing = Math.max(-0.5, Math.min(0.5, -1.15 * (place.z - rest.z - 0.03)));
            const slide = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0).applyQuaternion(body.q), swing);
            const bladeQ = slide.clone().multiply(body.q);
            const shoulder = rest.clone().sub(top).applyQuaternion(slide).add(top);
            // Raise or drop the blade rather than overstretch the leg.
            const arm = bind("upper", side).distanceTo(bind("fore", side));
            const lower = bind("fore", side).distanceTo(bind("wrist", side));
            const far = shoulder.distanceTo(ankle);
            const give = Math.min(0.06, far - stretch(far, arm + lower));
            const shift = ankle.clone().sub(shoulder).normalize().multiplyScalar(give);
            shoulder.add(shift);
            set("blade", side, top.add(shift), bladeQ);
            const pole = bend(shoulder, ankle, body.q, side * 0.12, -1);
            const { knee, end, reach: taut } = middle(shoulder, ankle, arm, lower, pole);
            const upperQ = aim("upper", "fore", shoulder, knee, bladeQ);
            aim("fore", "wrist", knee, end, level.clone().slerp(upperQ, 0.3));
            aim("wrist", "paw", end, place, level);
            reach.push(taut);
        }
        else
        {
            const socket = bind("thigh", side).sub(bind(root)).applyQuaternion(body.q).add(body.p);
            const [femur, tibia] = [bind("thigh", side).distanceTo(bind("shin", side)), bind("shin", side).distanceTo(bind("hock", side))];
            let lean = 1.12 * get("hocks") + 0.75 * paw.curl - 0.9 * Math.max(-0.35, Math.min(0.35, place.z - socket.z));
            const heel = bind("hock", side).sub(bind("foot", side));
            const long = heel.length();
            // The heel tips towards the hip before the leg runs out of length: over the toes when
            // pushing off, back when reaching ahead. Angles are from straight up, backwards.
            const hip = socket.clone().sub(place).applyQuaternion(level.clone().invert());
            const flat = Math.max(1e-6, Math.hypot(hip.y, hip.z));
            const towards = Math.atan2(hip.z, hip.y) - Math.atan2(heel.z, heel.y);
            const far = Math.sqrt(Math.max(0, long ** 2 + hip.lengthSq() - 2 * long * flat * Math.cos(lean - towards)));
            const most = Math.acos(Math.max(-1, Math.min(1, (long ** 2 + hip.lengthSq() - stretch(far, femur + tibia) ** 2) / (2 * long * flat))));
            lean = Math.max(towards - most, Math.min(towards + most, lean));
            const ankle = heel.applyAxisAngle(rightward, lean).applyQuaternion(level).add(place);
            const pole = bend(socket, ankle, level, side * (0.1 + 0.35 * get("hocks")), 1);
            // Sitting down, it comes forwards and up, wherever the paw still is.
            pole.addScaledVector(new Vector3(side * 0.1, 0.5, -1).applyQuaternion(level), 2.5 * get("hocks"));
            // Close to the ground the knee goes out to the side instead of down.
            const low = smoothstep(0.13, 0.03, middle(socket, ankle, femur, tibia, pole).knee.y);
            pole.addScaledVector(new Vector3(side, 0.6, 0).applyQuaternion(level), 3 * low);
            const { knee, end, reach: taut } = middle(socket, ankle, femur, tibia, pole);
            const thighQ = aim("thigh", "shin", socket, knee, body.q);
            aim("shin", "hock", knee, end, level.clone().slerp(thighQ, 0.3));
            aim("hock", "foot", end, place, level);
            reach.push(taut);
        }
    }
    return { places, reach };
}
