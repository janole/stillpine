import type { ViewName } from "./route.ts";
import { isViewName } from "./route.ts";

// What the address asks for, so any frame can be reproduced from a link: `?seed=` picks the
// world, `?view=` one of the named views, `?route` the scripted walk, `?t=` the scene time in
// seconds, `?pause` freezes it and `?off=trees,lake` leaves layers out. Pure, for the Node tests.

/** The scene settings read from a query string. */
export interface Settings
{
    seed: number;
    view: ViewName | undefined;
    route: boolean;
    time: number;
    paused: boolean;
    off: string[];
}

/** Reads the settings, falling back to seed 1 at the start pose for anything missing or invalid. */
export function readSettings(search: string): Settings
{
    const query = new URLSearchParams(search);
    const seed = Number.parseInt(query.get("seed") ?? "", 10);
    const view = query.get("view") ?? "";
    const time = Number.parseFloat(query.get("t") ?? "");
    return {
        seed: Number.isSafeInteger(seed) ? seed : 1,
        view: isViewName(view) ? view : undefined,
        route: query.has("route"),
        time: Number.isFinite(time) ? time : 0,
        paused: query.has("pause"),
        off: (query.get("off") ?? "").split(",").filter(Boolean),
    };
}
