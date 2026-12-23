import type { Daylight, DaylightName } from "./daylight.ts";
import { daylights } from "./daylight.ts";
import type { ShaftMist } from "./mist.ts";
import type { Air } from "./sky.ts";

// The lighting condition in force. Layers build what depends on it inside `watch`, which runs at
// once and again after every change, so the sky, lights, shadows, water, leaves and paint always
// change together, between two frames.

/** One condition with the air made from its numbers. */
export interface Condition
{
    name: DaylightName;
    daylight: Daylight;
    air: Air & { shafts?: ShaftMist };
}

/** The condition every layer reads, and how to change it while the page runs. */
export interface Conditions
{
    current: () => Condition;
    /** Calls `apply` now and after every change, in the order the layers were built. */
    watch: (apply: (condition: Condition) => void) => void;
    choose: (name: DaylightName) => void;
}

/** Starts in the named condition. `makeAir` runs once for each condition that is used. */
export function createConditions(initial: DaylightName, makeAir: (daylight: Daylight) => Condition["air"]): Conditions
{
    const made = new Map<DaylightName, Condition>();
    const condition = (name: DaylightName): Condition =>
    {
        const known = made.get(name);
        if (known) {return known;}
        const daylight = daylights[name];
        const added = { name, daylight, air: makeAir(daylight) };
        made.set(name, added);
        return added;
    };
    const watchers: ((condition: Condition) => void)[] = [];
    let current = condition(initial);
    return {
        current: () => current,
        watch: apply =>
        {
            watchers.push(apply);
            apply(current);
        },
        choose: name =>
        {
            if (name === current.name) {return;}
            current = condition(name);
            for (const apply of watchers) {apply(current);}
        },
    };
}
