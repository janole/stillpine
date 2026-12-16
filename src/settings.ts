import type { ViewName } from "./route.ts";
import { isViewName } from "./route.ts";

// What the address asks for, so any frame can be reproduced from a link: `?seed=` picks the
// world, `?view=` one of the named views, `?route` the scripted walk, `?t=` the scene time in
// seconds, `?pause` freezes it, `?off=trees,lake` leaves layers out and `?on=probes` adds opt-in
// ones. `?shadows=cascades|single|off` and `?shadowmap=` pick the sun's shadow setup, so its cost
// can be compared; `?gputime` turns on GPU timestamp queries for the checks. Pure, for the Node
// tests.

/** How the sun casts shadows. */
export type ShadowMode = "cascades" | "single" | "off";

const shadowModes: readonly ShadowMode[] = ["cascades", "single", "off"];
const shadowMapSizes = [512, 1024, 2048, 4096];

/** The scene settings read from a query string. */
export interface Settings
{
    seed: number;
    view: ViewName | undefined;
    route: boolean;
    time: number;
    paused: boolean;
    off: string[];
    on: string[];
    shadows: ShadowMode;
    /** Shadow-map edge in texels, per cascade. */
    shadowMapSize: number;
    gpuTiming: boolean;
}

/** Reads the settings, falling back to seed 1 at the start pose, with cascaded 2048² shadows, for anything missing or invalid. */
export function readSettings(search: string): Settings
{
    const query = new URLSearchParams(search);
    const seed = Number.parseInt(query.get("seed") ?? "", 10);
    const view = query.get("view") ?? "";
    const time = Number.parseFloat(query.get("t") ?? "");
    const shadows = query.get("shadows") ?? "";
    const mapSize = Number.parseInt(query.get("shadowmap") ?? "", 10);
    return {
        seed: Number.isSafeInteger(seed) ? seed : 1,
        view: isViewName(view) ? view : undefined,
        route: query.has("route"),
        time: Number.isFinite(time) ? time : 0,
        paused: query.has("pause"),
        off: (query.get("off") ?? "").split(",").filter(Boolean),
        on: (query.get("on") ?? "").split(",").filter(Boolean),
        shadows: shadowModes.find(mode => mode === shadows) ?? "cascades",
        shadowMapSize: shadowMapSizes.includes(mapSize) ? mapSize : 2048,
        gpuTiming: query.has("gputime"),
    };
}
