import type { Call, CourseSpot, Junction, RaceCourse } from "./race-course.ts";
import type { Terrain } from "./terrain.ts";

// Four dogs in two pairs, a towline and a sled on two runners, one fixed step at a time. The
// leaders run along the course and the wheel pair, nearest the sled, runs where they did. Both
// pull through lines that can only pull. The sled is a free body on the ground: it swings after
// the wheel pair, slides when it is pulled round too fast and gains on the team downhill, and the
// driver has to settle it before it does. Every number lives in `teamTable`; they are game
// parameters, not measurements. Pure, so the same inputs give the same run.

/** Seconds in one step. */
export const teamStep = 1 / 60;

/** The team's numbers: metres, seconds, kilograms, newtons and watts. */
export const teamTable = {
    /** Two dogs of a pair, about 23 kg each. */
    pairMass: 46,
    /** From a dog's middle to its rump, where its tug line ends, and half its width. */
    dogReach: 0.45,
    dogRadius: 0.15,
    /** From the middle of the team to each dog of a pair. */
    abreast: 0.35,
    /** The most a pair pulls with, from a standing start, and what it keeps up on a rise. */
    pull: 170,
    power: 520,
    /** How soon a pair answers a change of pace, and the hardest it slows down, in m/s². The wheel dogs can do more, or they would run into the leaders. */
    answer: 0.25,
    slowing: 2.6,
    wheelSlowing: 6,
    /** How soon the dogs lean into a changed load, which both pairs share. */
    leanIn: 0.4,

    /** The sled with its driver and what turns it, in kg m². */
    sledMass: 95,
    sledInertia: 40,
    /** From the middle of the sled to its bow and to the ends of its runners, half its width. */
    bow: 1,
    tail: 1,
    sledRadius: 0.3,
    /** Where the runners press on the snow: this far fore and aft of a place behind the middle, where the driver stands. That and the driver's own balance, in newton metres per radian a second, keep the sled from fishtailing. */
    footing: 0.4,
    stance: 0.2,
    balance: 50,
    /** How the driver leans to point the sled at the team, in newton metres a radian and at most: enough to follow a bend with a light line, too little for a junction. */
    lean: 160,
    mostLean: 60,

    /** The lines when they just hang straight: between the pairs' middles, and from the wheel dogs' rumps to the bow. */
    pairGap: 2.2,
    line: 2,
    /** Newtons a metre and newton seconds a metre. The line is four times as stiff by `stretch`, more beyond, so it gives little more. */
    stiffness: 1800,
    damping: 260,
    stretch: 0.2,

    /** Runner drag as a share of the weight, on the packed middle and in the soft shoulder. */
    packedDrag: 0.035,
    softDrag: 0.14,
    /** Metres from the middle of the trail where it begins to soften and where it is soft. */
    packed: 1.3,
    soft: 2.3,
    /** Air drag in newtons at 1 m/s. */
    air: 0.36,
    /** The most the runners hold sideways, in m/s², and the slip at which they do: a share of the speed, and a little at rest. */
    grip: 4,
    slipShare: 0.1,
    slipRest: 0.3,
    /** What the driver's mat and brake add as drag, how much better the mat holds the tail, and how soon both bite. */
    mat: 130,
    matGrip: 1.35,
    brake: 560,
    bite: 0.15,

    /** The driver brakes unasked when the sled could come closer to the wheel dogs than this, and lets go at `eased`. The dogs then need `regroup` seconds, with less power and at a shorter stride, to settle again. */
    closest: 0.6,
    eased: 1.2,
    dig: 5,
    regroup: 5,
    unsettled: 0.5,
    wary: 0.85,

    /** A kick's push, how long it lasts, the time between two, and the speed at which the foot no longer keeps up. */
    kick: 320,
    kickSeconds: 0.35,
    kickEvery: 0.9,
    kickFades: 13,
    /** What a kick without breath does instead: the foot drags for as long. */
    spentKick: -70,
    /** The share of a full breath each kick takes, the rest before it comes back, and the seconds to get all of it back. */
    kickBreath: 0.12,
    breathRest: 1.5,
    breathSeconds: 14,

    /** Metres before a junction from which the dogs listen, and where the leaders have made up their minds. */
    listen: 50,
    commit: 8,
    /** Without the right call the leaders slow to this for the junction, this hard, until the whole team is this far past it. */
    unsurePace: 2.4,
    unsureSlowing: 1.5,
    unsureUntil: 12,
    /** How gently the dogs stop at the end of the course, in m/s², and how far before it. */
    easing: 0.65,
    spare: 4,
} as const;

/** What the driver does during one step. A call is given once, the others are held. */
export interface TeamInput
{
    call?: Exclude<Call, "straight">;
    kick: boolean;
    mat: boolean;
    brake: boolean;
}

/** Two dogs side by side. */
export interface Pair
{
    /** Metres along the course of the middle between them. */
    distance: number;
    speed: number;
    /** What each dog has run on its own line, left then right, in metres. */
    travelled: readonly [number, number];
    /** The part of the load it leans into, in newtons. */
    load: number;
}

/** The sled's place and motion. `yaw` as on the course: 0 looks down -z, positive turns left. */
export interface Sled
{
    x: number;
    y: number;
    z: number;
    yaw: number;
    /** Nose up and right side up, in radians, from the ground under both runners. */
    pitch: number;
    roll: number;
    vx: number;
    vz: number;
    turning: number;
    /** Metres along the course and to the right of it. */
    distance: number;
    aside: number;
}

/** What the leaders have been told about the next junction. */
export interface Heard
{
    /** Which junction, counted from the start. It is past the last one once all are behind. */
    junction: number;
    /** The call they go by. "straight" is silence. */
    call: Call;
    /** Whether they listen now, and whether they have made up their minds. */
    listening: boolean;
    committed: boolean;
    /** Calls accepted so far, for whatever sounds or shows once for each. */
    accepted: number;
}

/** The whole team after a step. */
export interface TeamState
{
    steps: number;
    lead: Pair;
    wheel: Pair;
    sled: Sled;
    /** Metres from the wheel dogs' rumps to the bow, and what the lines to the leaders and to the sled carry, in newtons. */
    line: number;
    leadTension: number;
    tension: number;
    /** Clear metres between the sled and the nearer wheel dog. */
    clearance: number;
    /** How far the mat and the brake have bitten, from 0 to 1, and whether the driver brakes unasked. */
    mat: number;
    brake: number;
    saving: boolean;
    /** Seconds until the dogs have found their stride again. */
    regroup: number;
    /** From 0 to 1, seconds since the last kick began, and the push of the one under way, in newtons; negative while a tired foot drags. */
    breath: number;
    sinceKick: number;
    push: number;
    heard: Heard;
}

/** Where a dog is. */
export interface DogPlace
{
    x: number;
    y: number;
    z: number;
    yaw: number;
}

type Course = Pick<RaceCourse, "to" | "junctions" | "at">;
type Ground = Pick<Terrain, "height">;
type Vector = readonly [x: number, z: number];

const gravity = 9.81;
const table = teamTable;
const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
const forward = (yaw: number): Vector => [-Math.sin(yaw), -Math.cos(yaw)];
const rightward = (yaw: number): Vector => [Math.cos(yaw), -Math.sin(yaw)];
const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1];
const towards = (from: number, to: number, seconds: number): number => from + (to - from) * (1 - Math.exp(-teamStep / seconds));

/** How soft the trail is this far to the side of its middle, from 0 to 1. */
export function softness(aside: number): number
{
    const t = clamp((Math.abs(aside) - table.packed) / (table.soft - table.packed), 0, 1);
    return t * t * (3 - 2 * t);
}

/** Where a dog of a pair is; `side` is -1 for the left and 1 for the right. */
export function dogPlace(course: Pick<Course, "at">, ground: Ground, pair: Pick<Pair, "distance">, side: -1 | 1): DogPlace
{
    const spot = course.at(pair.distance);
    const [rx, rz] = rightward(spot.yaw);
    const [x, z] = [spot.x + rx * side * table.abreast, spot.z + rz * side * table.abreast];
    return { x, y: ground.height(x, z), z, yaw: spot.yaw };
}

/** The pull of a line stretched by `stretch` metres and growing by `rate` metres a second. It never pushes. */
export function linePull(stretch: number, rate: number): number
{
    if (stretch <= 0) {return 0;}
    return Math.max(0, table.stiffness * stretch * (1 + 3 * (stretch / table.stretch) ** 2) + table.damping * rate);
}

/** The ground under both runners: the sled's height, its slopes ahead and to the right, in metres a metre. */
function underRunners(ground: Ground, x: number, z: number, yaw: number): { y: number; ahead: number; right: number }
{
    const [fx, fz] = forward(yaw);
    const [rx, rz] = rightward(yaw);
    const under = (along: number, across: number): number => ground.height(x + fx * along + rx * across, z + fz * along + rz * across);
    const [reach, half] = [table.bow * 0.7, table.sledRadius];
    const [a, b, c, d] = [under(reach, -half), under(reach, half), under(-reach, -half), under(-reach, half)];
    return { y: (a + b + c + d) / 4, ahead: (a + b - c - d) / (4 * reach), right: (b + d - a - c) / (4 * half) };
}

/** Where a place is along the course and to the right of it, found from a distance close by. */
function onCourse(course: Pick<Course, "at">, x: number, z: number, near: number): { distance: number; aside: number; spot: CourseSpot }
{
    let spot = course.at(near);
    for (let i = 0; i < 3; i++)
    {
        const off: Vector = [x - spot.x, z - spot.z];
        // Beside a bend, a metre along the course is longer or shorter than one along its middle.
        const ahead = dot(off, forward(spot.yaw)) / Math.max(0.3, 1 + spot.curvature * dot(off, rightward(spot.yaw)));
        spot = course.at(spot.distance + clamp(ahead, -1, 1));
    }
    return { distance: spot.distance, aside: dot([x - spot.x, z - spot.z], rightward(spot.yaw)), spot };
}

/** The distance from a point to a segment. */
function toSegment(p: Vector, a: Vector, b: Vector): number
{
    const along: Vector = [b[0] - a[0], b[1] - a[1]];
    const t = clamp(dot([p[0] - a[0], p[1] - a[1]], along) / dot(along, along), 0, 1);
    return Math.hypot(p[0] - a[0] - along[0] * t, p[1] - a[1] - along[1] * t);
}

/** Clear metres between the sled and the nearer wheel dog, both rounded at their ends; negative where they overlap. */
function clearanceOf(course: Pick<Course, "at">, wheel: number, { x, z, yaw }: Pick<Sled, "x" | "z" | "yaw">): number
{
    const [fx, fz] = forward(yaw);
    const { bow, tail, sledRadius, dogReach, dogRadius, abreast } = table;
    const at = (along: number): Vector => [x + fx * along, z + fz * along];
    const [nose, end] = [at(bow - sledRadius), at(sledRadius - tail)];
    const spot = course.at(wheel);
    const [dx, dz] = forward(spot.yaw);
    const [rx, rz] = rightward(spot.yaw);
    const half = dogReach - dogRadius;
    return Math.min(...[-abreast, abreast].map(side =>
    {
        const middle: Vector = [spot.x + rx * side, spot.z + rz * side];
        const [head, rump]: Vector[] = [[middle[0] + dx * half, middle[1] + dz * half], [middle[0] - dx * half, middle[1] - dz * half]];
        if (!head || !rump) {return Infinity;}
        const cross = (a: Vector, b: Vector, c: Vector): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        const meet = cross(nose, end, head) * cross(nose, end, rump) < 0 && cross(head, rump, nose) * cross(head, rump, end) < 0;
        const apart = meet ? 0 : Math.min(toSegment(head, nose, end), toSegment(rump, nose, end), toSegment(nose, head, rump), toSegment(end, head, rump));
        return apart - sledRadius - dogRadius;
    }));
}

/** Where the towline ends behind the wheel dogs. */
function hitch(course: Pick<Course, "at">, wheel: number): { at: Vector; along: Vector }
{
    const spot = course.at(wheel);
    const along = forward(spot.yaw);
    return { at: [spot.x - along[0] * table.dogReach, spot.z - along[1] * table.dogReach], along };
}

/** The team at rest on a straight line, its leaders at `lead` metres: just behind the start unless told otherwise. */
export function restingTeam(course: Course, ground: Ground, lead = -table.dogReach): TeamState
{
    const pair = (distance: number): Pair => ({ distance, speed: 0, travelled: [0, 0], load: 0 });
    const wheel = pair(lead - table.pairGap);
    const spot = course.at(wheel.distance - table.dogReach - table.line - table.bow);
    const { y, ahead, right } = underRunners(ground, spot.x, spot.z, spot.yaw);
    const sled: Sled = { x: spot.x, y, z: spot.z, yaw: spot.yaw, pitch: Math.atan(ahead), roll: Math.atan(right), vx: 0, vz: 0, turning: 0, distance: spot.distance, aside: 0 };
    const next = course.junctions.findIndex(({ distance }) => distance - table.commit > lead);
    return {
        steps: 0, lead: pair(lead), wheel, sled,
        line: table.line, leadTension: 0, tension: 0, clearance: clearanceOf(course, wheel.distance, sled),
        mat: 0, brake: 0, saving: false, regroup: 0, breath: 1, sinceKick: 60, push: 0,
        heard: { junction: next < 0 ? course.junctions.length : next, call: "straight", listening: false, committed: false, accepted: 0 },
    };
}

/** What the leaders make of a call. The last one counts until they commit; before a crossing to go straight over, the opposite call takes back a wrong one. */
function listen(junctions: readonly Junction[], heard: Heard, lead: number, call: TeamInput["call"]): Heard
{
    const { unsureUntil, commit, listen: from } = table;
    const passed = junctions[heard.junction];
    const now = passed && lead > passed.distance + unsureUntil ? { ...heard, junction: heard.junction + 1, call: "straight" as const } : heard;
    const next = junctions[now.junction];
    const listening = !!next && lead >= next.distance - from && lead < next.distance - commit;
    const committed = !!next && lead >= next.distance - commit;
    if (!listening || !call || call === now.call) {return { ...now, listening, committed };}
    const takenBack = next.call === "straight" && now.call !== "straight";
    return { ...now, listening, committed, call: takenBack ? "straight" : call, accepted: now.accepted + 1 };
}

/** How fast the leaders want to go: what the course allows, less at a junction they are unsure of, and to a stop at the end. */
function wantedPace(course: Course, heard: Heard, lead: number): number
{
    const { unsurePace, unsureSlowing, commit, easing, spare } = table;
    const pace = Math.min(course.at(lead).pace, Math.sqrt(2 * easing * Math.max(0, course.to - spare - lead)));
    const next = course.junctions[heard.junction];
    if (!next || next.call === heard.call || lead < next.distance - table.listen) {return pace;}
    return Math.min(pace, Math.sqrt(unsurePace ** 2 + 2 * unsureSlowing * Math.max(0, next.distance - commit - lead)));
}

/** One pair's step: it works towards a speed, within its strength, against its share of the load, the lines and the slope. */
function run(pair: Pair, spot: CourseSpot, wanted: number, load: number, lines: number, strength: number, slowing: number): Pair
{
    const { pairMass, answer, pull, power, leanIn, abreast } = table;
    const leaning = towards(pair.load, load, leanIn);
    const slope = -pairMass * gravity * spot.grade;
    const effort = pairMass * (wanted - pair.speed) / answer + (wanted > 0 ? leaning : 0) - slope;
    // At the end of its strength a dog gives way to the load. Without any it still stands its ground.
    const most = Math.min(pull, power * strength / Math.max(0.1, pair.speed));
    const force = clamp(effort, -pairMass * slowing - slope, most) + slope + lines;
    const speed = Math.max(0, pair.speed + force / pairMass * teamStep);
    const moved = speed * teamStep;
    const [left, right] = pair.travelled;
    return {
        distance: pair.distance + moved, speed, load: leaning,
        travelled: [left + moved * (1 - spot.curvature * abreast), right + moved * (1 + spot.curvature * abreast)],
    };
}

/** Whether the driver has to brake unasked, or still does. */
function mustBrake({ wheel, sled, clearance, saving }: TeamState): boolean
{
    const { closest, dig, eased, bite, bow, dogReach } = table;
    // Coming out of a turn the sled can swing up beside the dogs on a taut line, so the way along the course counts too.
    const room = Math.min(clearance, wheel.distance - dogReach - sled.distance - bow);
    const closing = dot([sled.vx, sled.vz], forward(sled.yaw)) - wheel.speed;
    if (saving) {return room < eased && closing > -0.5;}
    return closing > 0 && room < closest + closing * bite * 3 + closing ** 2 / (2 * dig);
}

/** The driver's free foot: when a kick begins, what it pushes and the breath it takes. */
function kickOff(state: TeamState, wanted: boolean): Pick<TeamState, "breath" | "sinceKick" | "push">
{
    const { kick, spentKick, kickSeconds, kickEvery, kickFades, kickBreath, breathRest, breathSeconds } = table;
    if (wanted && state.sinceKick >= kickEvery)
    {
        const { vx, vz, yaw } = state.sled;
        const speed = dot([vx, vz], forward(yaw));
        const reach = clamp(1 - speed / kickFades, 0, 1);
        // A tired leg pushes less, and one without any breath left is a burden. So a key held down loses time.
        const push = state.breath < kickBreath ? spentKick * clamp(speed, 0, 1) : kick * Math.min(1, state.breath * 2) * reach;
        return { breath: Math.max(0, state.breath - kickBreath), sinceKick: 0, push };
    }
    const sinceKick = state.sinceKick + teamStep;
    const rested = sinceKick > breathRest ? teamStep / breathSeconds : 0;
    return { breath: Math.min(1, state.breath + rested), sinceKick, push: sinceKick < kickSeconds ? state.push : 0 };
}

/** The driver's step on the runners: the mat, the brake and kicks. */
function drive(state: TeamState, input: TeamInput): Pick<TeamState, "mat" | "brake" | "saving" | "regroup" | "breath" | "sinceKick" | "push">
{
    const saving = mustBrake(state);
    const braking = input.brake || saving;
    return {
        mat: towards(state.mat, input.mat ? 1 : 0, table.bite),
        brake: towards(state.brake, braking ? 1 : 0, table.bite),
        saving,
        regroup: saving ? table.regroup : Math.max(0, state.regroup - teamStep),
        // Braking and the mat take the foot that would kick.
        ...kickOff(state, input.kick && !input.mat && !braking),
    };
}

/** The sled's step under the line, the slope, the snow and the driver. `pulled` is the force at the bow and `team` the place the line leads to. */
function slide(course: Course, ground: Ground, sled: Sled, pulled: Vector, team: Vector, feet: Pick<TeamState, "mat" | "brake" | "push">): Sled
{
    const { sledMass, sledInertia, bow, footing, stance, balance, lean, mostLean, packedDrag, softDrag, air, grip, slipShare, slipRest, mat, matGrip, brake } = table;
    const [ahead, right] = [forward(sled.yaw), rightward(sled.yaw)];
    let along = dot([sled.vx, sled.vz], ahead);
    let across = dot([sled.vx, sled.vz], right);
    let { turning } = sled;
    const soft = softness(sled.aside);

    // What the runners hold sideways, at two places so that they also hold the sled straight.
    const slip = slipShare * Math.abs(along) + slipRest;
    const held = (place: number, most: number): number => -most * clamp((across - turning * place) / slip, -1, 1);
    const half = sledMass * grip / 2;
    const [fore, aft] = [footing - stance, -footing - stance];
    const [front, back] = [held(fore, half), held(aft, half * (1 + (matGrip - 1) * feet.mat))];
    const pullAhead = dot(pulled, ahead);
    const pullRight = dot(pulled, right);
    across += (pullRight - sledMass * gravity * Math.sin(sled.roll) + front + back) / sledMass * teamStep;
    const sight: Vector = [team[0] - sled.x, team[1] - sled.z];
    const leaning = clamp(lean * Math.atan2(dot(sight, right), dot(sight, ahead)), -mostLean, mostLean);
    turning -= (pullRight * bow + front * fore + back * aft + leaning + balance * turning) / sledInertia * teamStep;

    // Drag can stop the sled but not send it back. A dug-in brake also holds it sideways and from turning, so it stands on a slope.
    const rub = sledMass * gravity * (packedDrag + (softDrag - packedDrag) * soft) + mat * feet.mat + brake * feet.brake;
    const slowed = (speed: number, by: number): number => speed - clamp(speed, -by * teamStep, by * teamStep);
    across = slowed(across, rub / sledMass);
    turning = slowed(turning, brake * feet.brake * table.sledRadius / sledInertia);
    along += (pullAhead - sledMass * gravity * Math.sin(sled.pitch) + feet.push) / sledMass * teamStep;
    along = slowed(along, (rub + air * along * along) / sledMass);

    let [vx, vz] = [ahead[0] * along + right[0] * across, ahead[1] * along + right[1] * across];
    let [x, z] = [sled.x + vx * teamStep, sled.z + vz * teamStep];
    let place = onCourse(course, x, z, sled.distance);
    const { aside, spot } = place;
    // The bank beside the trail is loose, deep snow: it takes the sideways speed and lets nothing through.
    const room = Math.max(0, (aside > 0 ? spot.right : spot.left) - table.sledRadius - 0.1);
    if (Math.abs(aside) > room)
    {
        const out = rightward(spot.yaw);
        const over = aside - Math.sign(aside) * room;
        const outward = dot([vx, vz], out);
        const lost = outward * aside > 0 ? outward : 0;
        [vx, vz] = [vx - out[0] * lost, vz - out[1] * lost];
        [x, z] = [x - out[0] * over, z - out[1] * over];
        place = onCourse(course, x, z, place.distance);
    }
    const yaw = sled.yaw + turning * teamStep;
    const under = underRunners(ground, x, z, yaw);
    return { x, y: under.y, z, yaw, pitch: Math.atan(under.ahead), roll: Math.atan(under.right), vx, vz, turning, distance: place.distance, aside: place.aside };
}

/** The team one step later. */
export function stepTeam(course: Course, ground: Ground, state: TeamState, input: TeamInput): TeamState
{
    const { bow, pairGap, line, unsettled } = table;
    const { lead, wheel, sled } = state;
    const heard = listen(course.junctions, state.heard, lead.distance, input.call);

    const end = hitch(course, wheel.distance);
    const [fx, fz] = forward(sled.yaw);
    const reach: Vector = [end.at[0] - sled.x - fx * bow, end.at[1] - sled.z - fz * bow];
    const length = Math.hypot(...reach);
    const along: Vector = length > 1e-6 ? [reach[0] / length, reach[1] / length] : end.along;
    const [rx, rz] = rightward(sled.yaw);
    const noseSpeed: Vector = [sled.vx - rx * sled.turning * bow, sled.vz - rz * sled.turning * bow];
    const rate = wheel.speed * dot(end.along, along) - dot(noseSpeed, along);
    const tension = linePull(length - line, rate);
    const leadTension = linePull(lead.distance - wheel.distance - pairGap, lead.speed - wheel.speed);

    const feet = drive(state, input);
    // Both pairs lean into half of the load each. The leaders' half reaches the sled through the line between the pairs.
    const load = tension * dot(end.along, along);
    const strength = feet.regroup > 0 ? unsettled : 1;
    const wanted = input.brake ? 0 : wantedPace(course, heard, lead.distance) * (feet.regroup > 0 ? table.wary : 1);
    // The wheel dogs keep their distance behind the leaders.
    const kept = Math.max(0, lead.speed + 2 * (lead.distance - wheel.distance - pairGap));
    const nextLead = run(lead, course.at(lead.distance), wanted, load / 2, -leadTension, strength, table.slowing);
    const nextWheel = run(wheel, course.at(wheel.distance), kept, load / 2, leadTension - load, strength, table.wheelSlowing);
    const nextSled = slide(course, ground, sled, [along[0] * tension, along[1] * tension], end.at, feet);

    return {
        steps: state.steps + 1, lead: nextLead, wheel: nextWheel, sled: nextSled,
        line: length, leadTension, tension, clearance: clearanceOf(course, nextWheel.distance, nextSled),
        ...feet, heard,
    };
}
