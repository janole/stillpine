import type { Daylight, DaylightName } from "./daylight.ts";
import { changingDaylight, daylights } from "./daylight.ts";
import type { ShaftMist } from "./mist.ts";
import type { Air } from "./sky.ts";

// The lighting condition in force. Layers build what depends on it inside `watch`, which runs at
// once and again after every change, so the sky, lights, shadows, water, leaves and paint always
// change together, between two frames. The changing light also moves while it is in force: what only
// sets numbers from it belongs in `follow`, so that a move never compiles a shader.

/** One condition with the air made from its numbers. */
export interface Condition
{
    name: DaylightName;
    daylight: Daylight;
    air: Air & { shafts?: ShaftMist; clear?: (share: number, blue: boolean) => void };
}

/** The condition every layer reads, and how to change it while the page runs. */
export interface Conditions
{
    current: () => Condition;
    /** Calls `apply` now and after every change, in the order the layers were built. */
    watch: (apply: (condition: Condition) => void) => void;
    /** Like `watch`, and also calls after every move of the changing light, always after the watchers. */
    follow: (apply: (condition: Condition) => void) => void;
    choose: (name: DaylightName) => void;
    /** Moves the changing light between grey rain at 0 and, at 1, low sun in mist or the `blue` sky. The other lights stay as they are. */
    move: (clearing: number, blue?: boolean) => void;
}

/** Starts in the named condition. `makeAir` runs once for each condition that is used. */
export function createConditions(initial: DaylightName, makeAir: (daylight: Daylight, name: DaylightName) => Condition["air"]): Conditions
{
    const made = new Map<DaylightName, Condition>();
    const condition = (name: DaylightName): Condition =>
    {
        const known = made.get(name);
        if (known) {return known;}
        const daylight = daylights[name];
        const added: Condition = { name, daylight, air: makeAir(daylight, name) };
        made.set(name, added);
        return added;
    };
    const watchers: ((condition: Condition) => void)[] = [];
    const followers: ((condition: Condition) => void)[] = [];
    let clearing = 0;
    let blue = false;
    let current = condition(initial);
    return {
        current: () => current,
        watch: apply =>
        {
            watchers.push(apply);
            apply(current);
        },
        follow: apply =>
        {
            followers.push(apply);
            apply(current);
        },
        choose: name =>
        {
            if (name === current.name) {return;}
            current = condition(name);
            for (const apply of [...watchers, ...followers]) {apply(current);}
        },
        move: (next, nextBlue = false) =>
        {
            if (next === clearing && nextBlue === blue || current.name !== "changing") {return;}
            clearing = next;
            blue = nextBlue;
            current.daylight = changingDaylight(clearing, blue);
            for (const apply of followers) {apply(current);}
        },
    };
}
