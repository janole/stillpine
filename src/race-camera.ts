import type { RaceCourse } from "./race-course.ts";
import { flightLine } from "./race-ground.ts";
import { teamTable } from "./sled-team.ts";
import type { TeamPose } from "./team-clock.ts";
import type { Terrain } from "./terrain.ts";

// Where the race is seen from: standing on the runners behind the handlebar, or from behind and
// above. On the runners the view leans with the sled and turns towards the team, so the leaders
// stay in sight as they go round a corner first. The steady view, for reduced motion, keeps the
// horizon level and turns and climbs more slowly. The chase view rides along the course itself,
// which keeps it out of the trees, and so does the front view, just ahead of the leaders and looking
// back at them. Both fly on a smooth line over the bumps, like a drone. Pure.

/** Side is for inspecting a stride. */
export type RaceView = "runners" | "chase" | "front" | "side";

const round = ["runners", "chase", "front"] as const;
/** The view V goes on to. */
export const nextView = (view: RaceView): RaceView => round[(round.findIndex(name => name === view) + 1) % round.length] ?? "runners";

/** An eye and where it looks, in metres and radians. */
export interface RaceEye
{
    eye: [number, number, number];
    look: { yaw: number; pitch: number };
    roll: number;
}

/** The views' numbers, in metres, radians and seconds. */
export const cameraTable = {
    /** The driver's eye above the runners and behind the middle of the sled. */
    height: 1.62,
    back: 0.8,
    /** How far the view turns from where the sled points to where the dogs are. */
    towardsTeam: 0.7,
    pitch: -0.13,
    /** Shares of the sled's pitch and roll that reach the eye. */
    nod: 0.6,
    tilt: 0.45,
    /** How soon the view follows, live and steady. */
    follow: 0.16,
    steadyFollow: 0.5,
    chaseBack: 8,
    chaseHeight: 3.4,
    /** From the sled to the pair of dogs the chase view looks at. */
    chaseAhead: 3.5,
    /** Metres ahead of the middle of the leaders, to the right of the line, and above the ground. */
    frontAhead: 1.9,
    frontAside: 0.65,
    frontHeight: 1.05,
} as const;

const angle = (value: number): number => Math.atan2(Math.sin(value), Math.cos(value));

/** Follows a team's poses. */
export function createRaceCamera(course: Pick<RaceCourse, "at" | "from" | "to">, ground: Pick<Terrain, "height">)
{
    const table = cameraTable;
    const line = flightLine(course, ground.height);
    let last: { y: number; yaw: number; pitch: number; roll: number } | undefined;

    const runners = ({ dogs, sled }: TeamPose, steady: boolean, step: number): RaceEye =>
    {
        const [ahead, aside] = [[-Math.sin(sled.yaw), -Math.cos(sled.yaw)], [Math.cos(sled.yaw), -Math.sin(sled.yaw)]] as const;
        const middle = (key: "x" | "z"): number => dogs.reduce((sum, dog) => sum + dog[key], 0) / dogs.length;
        const team = Math.atan2(sled.x - middle("x"), sled.z - middle("z"));
        const wanted = {
            y: sled.y - table.back * Math.sin(sled.pitch) + table.height,
            yaw: sled.yaw + angle(team - sled.yaw) * table.towardsTeam,
            pitch: table.pitch + (steady ? 0 : sled.pitch * table.nod),
            roll: steady ? 0 : sled.roll * table.tilt,
        };
        const share = 1 - Math.exp(-step / (steady ? table.steadyFollow : table.follow));
        const from = last ?? wanted;
        last = {
            // The body takes up the bumps, but the eye may not lag behind on a slope.
            y: from.y + (wanted.y - from.y) * Math.min(1, share * 2),
            yaw: from.yaw + angle(wanted.yaw - from.yaw) * share,
            pitch: from.pitch + (wanted.pitch - from.pitch) * share,
            roll: from.roll + (wanted.roll - from.roll) * share,
        };
        const lean = steady ? 0 : Math.sin(sled.roll) * table.height * table.tilt;
        return {
            eye: [sled.x - ahead[0] * table.back - aside[0] * lean, last.y, sled.z - ahead[1] * table.back - aside[1] * lean],
            look: { yaw: last.yaw, pitch: last.pitch },
            roll: last.roll,
        };
    };
    const chase = ({ dogs, sled }: TeamPose, distance: number): RaceEye =>
    {
        const { x, z } = course.at(distance - table.chaseBack);
        const y = line(distance - table.chaseBack) + table.chaseHeight;
        const [left, right] = [dogs[2] ?? sled, dogs[3] ?? sled];
        const [tx, ty, tz] = [(left.x + right.x) / 2, line(distance + table.chaseAhead) + 0.6, (left.z + right.z) / 2];
        return { eye: [x, y, z], look: { yaw: Math.atan2(x - tx, z - tz), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)) }, roll: 0 };
    };
    const front = ({ dogs, sled }: TeamPose, distance: number): RaceEye =>
    {
        const [left, right, wheelLeft, wheelRight] = [dogs[0] ?? sled, dogs[1] ?? sled, dogs[2] ?? sled, dogs[3] ?? sled];
        // The team is drawn between two steps, so go by where it is drawn, or it would judder this close.
        const near = course.at(distance);
        const drawn = distance - ((left.x + right.x) / 2 - near.x) * Math.sin(near.yaw) - ((left.z + right.z) / 2 - near.z) * Math.cos(near.yaw);
        const { x: mx, z: mz, yaw } = course.at(drawn + table.frontAhead);
        const [x, z] = [mx + Math.cos(yaw) * table.frontAside, mz - Math.sin(yaw) * table.frontAside];
        const y = line(drawn + table.frontAhead) + table.frontHeight;
        const middle = (key: "x" | "z"): number => (left[key] + right[key] + wheelLeft[key] + wheelRight[key]) / 4;
        const [tx, ty, tz] = [middle("x"), line(drawn - teamTable.pairGap / 2) + 0.4, middle("z")];
        return { eye: [x, y, z], look: { yaw: Math.atan2(x - tx, z - tz), pitch: Math.atan2(ty - y, Math.hypot(tx - x, tz - z)) }, roll: 0 };
    };
    return {
        /** The view `step` seconds after the last one, the sled and the leaders being this many metres along the course. */
        follow: (view: RaceView, pose: TeamPose, along: { sled: number; lead: number }, steady: boolean, step: number): RaceEye =>
        {
            // The view on the runners goes on meanwhile, so changing back does not swing it round.
            const near = runners(pose, steady, step);
            const dog = pose.dogs[2];
            if (view === "side" && dog)
            {
                return {
                    eye: [dog.x - Math.cos(dog.yaw) * 1.04, dog.y + 0.46, dog.z + Math.sin(dog.yaw) * 1.04],
                    look: { yaw: dog.yaw - Math.PI / 2, pitch: 0 },
                    roll: 0,
                };
            }
            if (view === "front") {return front(pose, along.lead);}
            return view === "chase" ? chase(pose, along.sled) : near;
        },
        /** Forgets where it was, for a team that starts again elsewhere. */
        cut: (): void => { last = undefined; },
    };
}
