import type { Call, RaceCourse } from "./race-course.ts";
import type { TeamInput, TeamState } from "./sled-team.ts";
import { teamStep, teamTable } from "./sled-team.ts";
import type { TeamPose } from "./team-clock.ts";
import { startTeam } from "./team-clock.ts";
import type { Terrain } from "./terrain.ts";

// One timed run of the sled dog course, from the waiting team to the result. The clock starts at
// "Go", whether or not the team leaves then, and stops when the first lead dog's nose crosses the
// finish after every gate before it. The team glides on past the line while the time stands. Time
// passes only in `advance`, so a page that stops calling it has paused everything. Pure.

/** The race's own numbers, in seconds and metres. */
export const raceTable = {
    countdown: 3,
    /** How far the end of the runners is past the finish when the result comes up. */
    clear: 12,
} as const;

/** The states of a run, in order. */
export type RacePhase = "ready" | "countdown" | "running" | "run-out" | "results";

/** A line across the course that a run has to cross. */
export interface Gate
{
    kind: "split" | "crossing" | "finish";
    distance: number;
}

/** What the driver does in one frame. A key that went down and up since the last frame counts as held in this one. */
export interface RaceInput extends Omit<TeamInput, "call">
{
    calls: readonly NonNullable<TeamInput["call"]>[];
}

/** A run as it stands. */
export interface RaceState
{
    phase: RacePhase;
    /** Runs started on this page. */
    attempt: number;
    /** Seconds until "Go", and since then until the finish. */
    countdown: number;
    seconds: number;
    /** The time at each gate passed so far, in the order of `gates`. */
    passed: readonly number[];
    /** The final time, once there is one. */
    finish?: number;
    /** Metres from the first lead dog's nose to the finish. */
    remaining: number;
    /** The least clear metres there were between the sled and a wheel dog. */
    closest: number;
    team: TeamState;
    /** Seconds since "Go", which go on after the finish. */
    clock: number;
}

/** The gates of a course in order: a split after each turn, the crossing to go straight over and the finish. */
export function raceGates({ splits, junctions, length }: Pick<RaceCourse, "splits" | "junctions" | "length">): Gate[]
{
    return [
        ...splits.map((distance): Gate => ({ kind: "split", distance })),
        ...junctions.filter(({ call }) => call === "straight").map(({ distance }): Gate => ({ kind: "crossing", distance })),
        { kind: "finish" as const, distance: length },
    ].sort((a, b) => a.distance - b.distance);
}

/** Times the gates. Each counts once, forwards and only after those before it. */
export function timeGates(gates: readonly Pick<Gate, "distance">[])
{
    const times: number[] = [];
    return {
        times,
        /** The nose went from `from` to `to` metres in the `lasting` seconds before `now`. */
        move: (from: number, to: number, now: number, lasting: number): void =>
        {
            for (;;)
            {
                const next = gates[times.length];
                if (!next || from >= next.distance || to < next.distance) {return;}
                times.push(now - lasting * (to - next.distance) / (to - from));
            }
        },
    };
}

const controls = ["kick", "mat", "brake"] as const;
const released: RaceInput = { calls: [], kick: false, mat: false, brake: false };
const nose = (team: TeamState): number => team.lead.distance + teamTable.dogReach;

/** Sets up a race on a course, its team waiting behind the start. */
export function createRace(course: RaceCourse, ground: Pick<Terrain, "height">)
{
    const gates = raceGates(course);
    let phase: RacePhase = "ready";
    let attempt = 0;
    /** Seconds since "Go", negative before it. */
    let time = -raceTable.countdown;
    let team = startTeam(course, ground);
    let timing = timeGates(gates);
    let closest = team.state.clearance;
    const held = { kick: false, mat: false, brake: false };

    const start = (): void =>
    {
        phase = "countdown";
        attempt++;
        time = -raceTable.countdown;
        team = startTeam(course, ground);
        timing = timeGates(gates);
        closest = team.state.clearance;
        for (const control of controls) {held[control] = false;}
    };
    const finish = (): number | undefined => timing.times[gates.length - 1];
    const steer = (at: number, { calls, ...wanted }: RaceInput): void =>
    {
        for (const control of controls)
        {
            if (wanted[control] === held[control]) {continue;}
            held[control] = wanted[control];
            team.give({ at, control, down: wanted[control] });
        }
        for (const call of calls) {team.give({ at, call });}
    };

    return {
        gates,
        /** Starts the countdown, from the waiting team or the results. */
        begin: (): boolean =>
        {
            if (phase !== "ready" && phase !== "results") {return false;}
            start();
            return true;
        },
        /** Gives up the run under way and starts the next. */
        restart: (): boolean =>
        {
            if (phase === "ready") {return false;}
            start();
            return true;
        },
        /** Lets `seconds` pass with the driver doing `input`, and hands every step of the team to `each`. */
        advance: (seconds: number, input: RaceInput, each?: (team: TeamState, attempt: number) => void): void =>
        {
            if (phase === "ready") {return;}
            const from = Math.max(0, time);
            time += seconds;
            if (time < 0) {return;}
            const leaving = phase === "countdown";
            if (leaving) {phase = "running";}
            steer(from, phase === "results" ? released : leaving ? { ...input, calls: [] } : input);
            let last = nose(team.state);
            team.run(time, state =>
            {
                const now = nose(state);
                timing.move(last, now, state.steps * teamStep, teamStep);
                last = now;
                closest = Math.min(closest, state.clearance);
                each?.(state, attempt);
            });
            if (phase === "running" && finish() !== undefined) {phase = "run-out";}
            if (phase === "run-out" && team.state.sled.distance - teamTable.tail > course.length + raceTable.clear) {phase = "results";}
        },
        pose: (): TeamPose => team.pose(Math.max(0, time)),
        state: (): RaceState => ({
            phase, attempt, closest,
            countdown: Math.max(0, -time),
            seconds: finish() ?? Math.max(0, time),
            passed: timing.times,
            finish: finish(),
            remaining: Math.max(0, course.length - nose(team.state)),
            team: team.state,
            clock: Math.max(0, time),
        }),
    };
}

/** A race and its team. */
export type Race = ReturnType<typeof createRace>;

/** A time as minutes, seconds and `digits` decimals. Cut off rather than rounded, so a clock never shows a time before it is reached. */
export function raceTime(seconds: number, digits: 1 | 2 = 2): string
{
    const parts = 10 ** digits;
    // A step's time is a rounded number itself.
    const all = Math.floor(seconds * parts + 1e-6);
    const [minutes, rest, part] = [Math.floor(all / parts / 60), Math.floor(all / parts) % 60, all % parts];
    return `${String(minutes)}:${String(rest).padStart(2, "0")}.${String(part).padStart(digits, "0")}`;
}

const calls: Record<Call, string> = { right: "Gee! To the right", left: "Haw! To the left", straight: "Straight on" };
/** Seconds a split and the start stay up. */
const splitFor = 4;
const goFor = 1.2;
/** Metres of slack from which the line is worth a word. */
const slackAt = 0.35;

/** What the leaders make of the next junction. It never says which call is right before they have to know. */
function junctionCaption({ heard }: TeamState, junctions: RaceCourse["junctions"]): string | undefined
{
    const next = junctions[heard.junction];
    if (!next || !heard.listening && !heard.committed) {return undefined;}
    if (heard.listening) {return heard.call === "straight" ? "The leaders are listening" : calls[heard.call];}
    if (heard.call === next.call) {return calls[heard.call];}
    return heard.call === "straight" ? "No call. The leaders check" : "Not that way. The leaders check";
}

/** The one line that says what is happening to the team, if anything is. */
export function raceCaption({ phase, seconds, passed, finish, team }: RaceState, { junctions }: Pick<RaceCourse, "junctions">, gates: readonly Gate[]): string | undefined
{
    if (finish !== undefined) {return phase === "run-out" ? `Finish ${raceTime(finish)}` : undefined;}
    if (phase !== "running") {return undefined;}
    if (seconds < goFor) {return "Go!";}
    const junction = junctionCaption(team, junctions);
    if (junction) {return junction;}
    if (team.saving) {return "Too close. The brake is on";}
    if (team.regroup > 0) {return "The team finds its stride again";}
    const last = passed.length - 1;
    const time = passed[last];
    if (time !== undefined && gates[last]?.kind === "split" && seconds - time < splitFor) {return `Split ${String(last + 1)}  ${raceTime(time)}`;}
    return teamTable.line - team.line > slackAt ? "Slack line. Drag the mat" : undefined;
}
