import type { RaceCourse } from "./race-course.ts";
import type { TeamInput, TeamState } from "./sled-team.ts";
import { dogPlace, restingTeam, stepTeam, teamStep } from "./sled-team.ts";
import type { Terrain } from "./terrain.ts";

// Runs the sled team at its fixed rate under a page that draws at any other. Inputs carry the time
// they were given, and each takes effect in the first step that begins at or after it. So the
// same timed inputs give the same steps, however often the page draws. The clock is the caller's:
// time that it leaves out, as in a pause, does not pass here. Pure.

/** A key going down or up, or a call. */
export type TeamEvent = { at: number } & ({ control: "kick" | "mat" | "brake"; down: boolean } | { call: NonNullable<TeamInput["call"]> });

/** Where one body is drawn. The dogs' pitch and roll are left to whoever plants their paws. */
export interface TeamPose
{
    /** Front left, front right, then the pair at the sled. `travelled` is what each has run, for its stride. */
    dogs: { x: number; y: number; z: number; yaw: number; travelled: number; speed: number }[];
    sled: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number };
}

/** A team running on the caller's clock. */
export interface TeamClock
{
    /** The team after the last step. */
    readonly state: TeamState;
    /** Takes an input. Give those of a frame before running to its time. */
    give: (event: TeamEvent) => void;
    /** Takes every step that ends by `seconds`, and hands each to `each`. */
    run: (seconds: number, each?: (state: TeamState) => void) => void;
    /** The team at `seconds`, one step late so that it always lies between two steps. */
    pose: (seconds: number) => TeamPose;
}

/** Frame times and step times meet; rounding must not decide which comes first. */
const rounding = 1e-6;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const mixAngle = (a: number, b: number, t: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

/** Sets a team at rest going from second 0. */
export function startTeam(course: RaceCourse, ground: Pick<Terrain, "height">, lead?: number): TeamClock
{
    let state = restingTeam(course, ground, lead);
    let before = state;
    const waiting: TeamEvent[] = [];
    const held = { kick: false, mat: false, brake: false };

    /** What the driver does in the step that begins now. A key that went down and up since the last one still counts. */
    const input = (now: number): TeamInput =>
    {
        const tapped = { ...held };
        let call: TeamInput["call"];
        while (waiting[0] && waiting[0].at <= now + rounding)
        {
            const event = waiting.shift();
            if (!event) {break;}
            if ("call" in event)
            {
                ({ call } = event);
                continue;
            }
            held[event.control] = event.down;
            tapped[event.control] ||= event.down;
        }
        return { ...tapped, call };
    };

    return {
        get state() { return state; },
        give: event =>
        {
            const after = waiting.findIndex(({ at }) => at > event.at);
            waiting.splice(after < 0 ? waiting.length : after, 0, event);
        },
        run: (seconds, each) =>
        {
            while ((state.steps + 1) * teamStep <= seconds + rounding)
            {
                before = state;
                state = stepTeam(course, ground, state, input(state.steps * teamStep));
                each?.(state);
            }
        },
        pose: seconds =>
        {
            const t = Math.max(0, Math.min(1, seconds / teamStep - state.steps));
            const dogs = (["lead", "wheel"] as const).flatMap(name => ([-1, 1] as const).map((side, i) =>
            {
                const [a, b] = [before[name], state[name]];
                const travelled = [mix(a.travelled[0], b.travelled[0], t), mix(a.travelled[1], b.travelled[1], t)][i] ?? 0;
                return { ...dogPlace(course, ground, { distance: mix(a.distance, b.distance, t) }, side), travelled, speed: mix(a.speed, b.speed, t) };
            }));
            const [a, b] = [before.sled, state.sled];
            const sled = {
                x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t),
                yaw: mixAngle(a.yaw, b.yaw, t), pitch: mix(a.pitch, b.pitch, t), roll: mix(a.roll, b.roll, t),
            };
            return { dogs, sled };
        },
    };
}
