import type { GaitFeel } from "./gait.ts";
import type { RouteDirection, ViewName } from "./route.ts";
import { isViewName } from "./route.ts";

// What the address asks for, so any frame can be reproduced from a link: `?seed=` picks the
// world, `?view=` one of the named views, `?route` the scripted walk (`?route=back` walks it from
// the lake to the start), `?t=` the scene time in seconds, `?pause` freezes it, `?off=trees,lake` leaves layers out and `?on=probes` adds opt-in
// ones. `?shadows=cascades|single|off` and `?shadowmap=` pick the sun's shadow setup, so its cost
// can be compared; `?gputime` turns on GPU timestamp queries for the checks, and `?dpr=1.5` fixes
// the drawing buffer's pixels per CSS pixel so frame times compare at one resolution on any screen.
// `?walker=simple` walks the way the first walk did, over the sampler, instead of as a physics body.
// `?walk=momentum:off,bob:0.5,ease:off` switches the gait's feel: instant speeds and turns, the
// step bob scaled (`off` is zero; `?bob=2` is short for `?walk=bob:2`), and the eye jumping with
// the feet over steps.
// Pure, for the Node tests.

/** How free walking moves: a Jolt character, or gliding over the sampler. */
export type WalkerMode = "physics" | "simple";

/** How the sun casts shadows. */
export type ShadowMode = "cascades" | "single" | "off";

const shadowModes: readonly ShadowMode[] = ["cascades", "single", "off"];
const shadowMapSizes = [512, 1024, 2048, 4096];

/** The scene settings read from a query string. */
export interface Settings
{
    seed: number;
    view: ViewName | undefined;
    /** The scripted walk to follow from the start, if any. */
    route: RouteDirection | undefined;
    time: number;
    paused: boolean;
    off: string[];
    on: string[];
    shadows: ShadowMode;
    /** Shadow-map edge in texels, per cascade. */
    shadowMapSize: number;
    gpuTiming: boolean;
    /** Device pixels per CSS pixel, overriding the screen's; at most two. */
    pixelRatio: number | undefined;
    walker: WalkerMode;
    walk: GaitFeel;
}

/** Reads the settings, falling back to seed 1 at the start pose, with cascaded 2048² shadows and the physics walker, for anything missing or invalid. */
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
        route: readRoute(query.get("route")),
        time: Number.isFinite(time) ? time : 0,
        paused: query.has("pause"),
        off: (query.get("off") ?? "").split(",").filter(Boolean),
        on: (query.get("on") ?? "").split(",").filter(Boolean),
        shadows: shadowModes.find(mode => mode === shadows) ?? "cascades",
        shadowMapSize: shadowMapSizes.includes(mapSize) ? mapSize : 2048,
        gpuTiming: query.has("gputime"),
        pixelRatio: readPixelRatio(query.get("dpr")),
        walker: query.get("walker") === "simple" ? "simple" : "physics",
        walk: readFeel(query.get("walk"), query.get("bob")),
    };
}

/** `name:off`, `name:on` or `bob:<scale>` pairs, then a `?bob=` scale; everything is on by default. */
function readFeel(value: string | null, bob: string | null): GaitFeel
{
    const feel: GaitFeel = { momentum: true, bob: 1, ease: true };
    for (const pair of (value ?? "").split(","))
    {
        const [name, setting = "on"] = pair.split(":");
        const on = setting !== "off";
        if (name === "momentum") {feel.momentum = on;}
        if (name === "ease") {feel.ease = on;}
        if (name === "bob")
        {
            const scale = Number.parseFloat(setting);
            feel.bob = on ? (Number.isFinite(scale) && scale >= 0 ? scale : 1) : 0;
        }
    }
    const scale = Number.parseFloat(bob ?? "");
    if (bob === "off") {feel.bob = 0;}
    else if (Number.isFinite(scale) && scale >= 0) {feel.bob = scale;}
    return feel;
}

/** `?route` walks down to the lake, `?route=back` from it; absent, no scripted walk. */
function readRoute(value: string | null): RouteDirection | undefined
{
    if (value === null) {return undefined;}
    return value === "back" ? "back" : "down";
}

/** A pixel ratio above zero and at most two, or none. */
function readPixelRatio(value: string | null): number | undefined
{
    const ratio = Number.parseFloat(value ?? "");
    return ratio > 0 && ratio <= 2 ? ratio : undefined;
}
