import { keyList, raceKeys } from "./key-prompts.ts";
import { element } from "./menu-rows.ts";
import type { Gate, RaceState } from "./race.ts";
import { raceCaption, raceTable, raceTime } from "./race.ts";
import type { RaceCourse } from "./race-course.ts";

// What the race says in words and figures: the signs and keys while the team waits, the countdown,
// the clock with the way left and a caption under way, and the times at the end. It is HTML in the
// HUD's look, so screen readers follow it. The H key hides what shows during a run; the countdown,
// the start and the results stay.

/** What the panel needs each frame. */
export interface RacePanelInput
{
    state: RaceState;
    /** Whether the HUD is on. */
    hud: boolean;
}

const lessons = [
    { shape: "turn", text: "Red disc: turn towards its side. Call Gee for right, Haw for left" },
    { shape: "straight", text: "Blue square: straight on. Say nothing" },
    { shape: "caution", text: "Yellow triangle: a tight bend. Slow down" },
] as const;

/** Changes a text only when it differs, so nothing is announced or laid out twice. */
const write = (target: HTMLElement, text: string): void => { if (target.textContent !== text) {target.textContent = text;} };

/** Builds the panel into the page, before `next`. */
export function createRacePanel(next: Element, { junctions }: Pick<RaceCourse, "junctions">, gates: readonly Gate[])
{
    const enter = (text: string): HTMLElement => element("p", "go", [element("kbd", "", ["Enter"]), ` ${text}`]);
    const ready = element("div", "board", [
        element("h2", "", ["Haukitie Sprint"]),
        element("p", "", ["Four dogs, 2.4 km. Call each turn in good time and keep the line taut."]),
        element("ul", "", lessons.map(({ shape, text }) => element("li", "", [element("i", shape), text]))),
        keyList("Keys", raceKeys),
        enter("Start the countdown"),
    ]);
    const rows = element("dl");
    const total = element("strong");
    const results = element("div", "board", [element("h2", "", ["Finish"]), element("p", "total", [total]), rows, enter("Race again")]);
    const count = element("p", "count");
    const clock = element("span", "clock");
    const left = element("span");
    const pace = element("span");
    const breath = element("i");
    const strip = element("div", "strip", [clock, element("small", "", [left, pace]), element("div", "breath", ["Kick", element("b", "", [breath])])]);
    const caption = element("p", "caption");
    caption.role = "status";
    const root = element("section", "race", [strip, count, caption, ready, results]);
    root.ariaLabel = "Race";
    count.role = "status";
    next.before(root);
    let shown = "";

    return {
        /** For the checks: the caption on show. */
        caption: () => caption.textContent,
        update: ({ state, hud }: RacePanelInput): void =>
        {
            const { phase, countdown, seconds, passed, finish, remaining, team, attempt } = state;
            const phaseNow = `${phase} ${String(attempt)}`;
            if (phaseNow !== shown)
            {
                shown = phaseNow;
                ready.hidden = phase !== "ready";
                results.hidden = phase !== "results";
                count.hidden = phase !== "countdown";
                if (finish !== undefined && phase === "results")
                {
                    write(total, raceTime(finish));
                    const splits = gates.flatMap(({ kind, distance }, i) => kind === "split" ? [{ distance, time: passed[i] ?? 0 }] : []);
                    rows.replaceChildren(...splits.map(({ distance, time }, i) => element("div", "", [element("dt", "", [`Split ${String(i + 1)}, ${distance.toFixed()} m`]), element("dd", "", [raceTime(time)])])));
                }
            }
            if (phase === "countdown") {write(count, String(Math.max(1, Math.min(raceTable.countdown, Math.ceil(countdown)))));}
            const under = phase === "running" || phase === "run-out";
            strip.hidden = !hud || !under;
            caption.hidden = !hud || !under;
            write(caption, under ? raceCaption(state, { junctions }, gates) ?? "" : "");
            if (strip.hidden) {return;}
            write(clock, raceTime(seconds, 1));
            write(left, `${remaining.toFixed()} m to go`);
            write(pace, `${(3.6 * Math.hypot(team.sled.vx, team.sled.vz)).toFixed()} km/h`);
            const share = `${(100 * team.breath).toFixed()}%`;
            if (breath.style.width !== share) {breath.style.width = share;}
        },
    };
}
