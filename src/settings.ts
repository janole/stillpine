import type { DaylightName } from "./daylight.ts";
import { daylights, readDaylight } from "./daylight.ts";
import type { GaitFeel } from "./gait.ts";
import { defaultFeel, feelScales, feelSwitches } from "./gait.ts";
import type { StationKey } from "./highland-road.ts";
import { isStationKey } from "./highland-road.ts";
import type { HudMode } from "./hud-modes.ts";
import { readMode } from "./hud-modes.ts";
import type { LookName } from "./looks.ts";
import { defaultLook, readLook } from "./looks.ts";
import type { Precipitation } from "./precipitation.ts";
import { readPrecipitation, writePrecipitation } from "./precipitation.ts";
import { searchText } from "./query.ts";
import type { RouteDirection, ViewName } from "./route.ts";
import { isViewName, viewsIn } from "./route.ts";
import { readSnowDepth } from "./snow-depth.ts";
import { eyeHeight } from "./walker.ts";
import type { WaterConditions } from "./water.ts";
import { readWater, waterSearch } from "./water.ts";
import { readWetness } from "./wetness.ts";
import type { World } from "./world.ts";

// What the address asks for, so any frame can be reproduced from a link: `?world=highland` opens
// the highlands instead of the forest, at the place on their road that `?start=` names, `?seed=` varies the
// world, `?view=` one of the named views, `?route` the scripted walk (`?route=back` walks it from
// the lake to the start), `?t=` the scene time in seconds, `?pause` freezes it, `?off=trees,lake` leaves layers out and `?on=probes` adds opt-in
// ones. `?shadowmap=` sets the sun's shadow-map size (fx.ts reads the techniques, `?shadows=` among them); `?gputime` turns on GPU timestamp queries for the checks, and `?dpr=1.5` fixes
// the drawing buffer's pixels per CSS pixel so frame times compare at one resolution on any screen.
// `?walker=simple` walks the way the first walk did, over the sampler, instead of as a physics body.
// `?walk=momentum:off,bob:0.5,ease:off` switches the gait's feel: instant speeds and turns, the
// step bob scaled (`off` is zero; `?bob=2` is short for `?walk=bob:2`), and the eye jumping with
// the feet over steps; `anchor`, `nod`, `roll`, `spring` and `surge` scale the head's motion the
// same way (`?walk=roll:off,spring:0.5`). `?fov=50` sets the camera's vertical field of view in
// degrees and `?eye=1.7` the eye's height above the feet in metres; the menu changes
// these live and writes them back with `viewSearch`, leaving defaults out. `?idle=off` keeps
// drawing at full rate while the window is unfocused, instead of slowing down and stopping, and
// `?fps=60` limits the frame rate, which otherwise follows the display, `?rest` draws at 30 fps
// while standing still, and `?pixels=1.5` caps the drawing resolution below two device pixels per
// CSS pixel or `?pixels=full` keeps it there, where it otherwise goes down when frames are slow (the
// menu has these three). `?vehicle=` names what to drive (driving.ts reads it);
// without it the 4×4 stands beside the road, except at a named view or on the scripted walk.
// `?light=sunny` swaps the overcast for a blue sky with heaped clouds, `morning` for a low sun and mist, `rainy` for a dark sky and thick haze,
// and `changing` lets rain and low sun take turns from place to place (daylight.ts, weather-state.ts). `?precipitation=rain` lets it rain in any of them, `rain:0.3` more lightly, and `snow` lets it snow (precipitation.ts), `?puddles=on` or `off` says whether that rain brings puddles (without it a rainy link has none, see `Settings.puddles`), `?wetness=0.7` holds the ground at a wetness instead of following the rain (wetness.ts), `?snowcover=1` the snow on it (snow-depth.ts), and `?shafts=off` leaves out the morning's beams. `?look=rally` or `hologram` changes how the HUD looks (looks.ts) and `?hud=minimal`
// or `off` how much of it shows; the H key writes that one. `?hudmap=off` leaves its map out and
// `?hudsize=90` scales it in percent. The menu (menu-settings.ts) changes all of these. Pure, for the Node tests.

/** How free walking moves: a Jolt character, or gliding over the sampler. */
export type WalkerMode = "physics" | "simple";

const shadowMapSizes = [512, 1024, 2048, 4096];

/** Vertical field of view in degrees, unless the address or the menu asks for another. */
export const defaultFov = { fov: 75, chaseFov: 75, cockpitFov: 55 } as const;
/** The settings slider follows the active camera. Only the wagon has separate driving lenses. */
export type Lens = keyof typeof defaultFov;
/** The fields of view and eye heights the address and the menu accept. */
export const fovRange = { min: 30, max: 90 } as const;
export const eyeRange = { min: 1, max: 2 } as const;
/** The frame-rate limits the address accepts; the menu's switch sets `limitedFps`. */
export const fpsRange = { min: 10, max: 240 } as const;
export const limitedFps = 60;
/** The pixel limits the address accepts. */
export const pixelsRange = { min: 0.5, max: 2 } as const;

/** The drawing resolution: device pixels per CSS pixel at most, all there are up to two, or as many as the machine keeps up with. */
export type Pixels = "auto" | "full" | number;

/** The HUD's size in percent. Any larger and its parts would meet. */
export const hudSizeRange = { min: 70, max: 120 } as const;
export const defaultHudSize = 100;

/** Omit the season for the unmodified forest palette. */
export const seasons = ["spring", "summer", "autumn", "winter"] as const;

/** Seasonal base and signed slider adjustments. */
export interface ForestColour
{
    season?: typeof seasons[number];
    warmth: number;
    greens: number;
}

/** Match the sliders' whole steps for links and live edits alike. */
export function forestColour(warmth: number, greens: number, name?: string | null): ForestColour
{
    const step = (value: number): number => Math.abs(value) <= 100 ? Math.round(value) : 0;
    const season = seasons.find(value => value === name);
    const sliders = { warmth: step(warmth), greens: step(greens) };
    return season ? { season, ...sliders } : sliders;
}

/** The scene settings read from a query string. */
export interface Settings
{
    /** The landscape, the forest unless the address names another one. */
    world: World["name"];
    /** Where on the highland road the drive starts. Undefined in the forest. */
    start: StationKey | undefined;
    seed: number;
    view: ViewName | undefined;
    /** The scripted walk to follow from the start, if any. */
    route: RouteDirection | undefined;
    time: number;
    paused: boolean;
    off: string[];
    on: string[];
    /** Shadow-map edge in texels, per cascade. */
    shadowMapSize: number;
    /** The lighting condition, which the menu changes. */
    light: DaylightName;
    /** What falls from the sky and how hard, which the menu changes. */
    precipitation: Precipitation;
    /** Whether puddles come with the rain, which the menu changes. Undefined for a link with rain that does not mention them: it was made without them and keeps its picture. */
    puddles: boolean | undefined;
    /** A level the ground's wetness is held at; undefined follows the rain. */
    wetness: number | undefined;
    /** A level the lying snow is held at; undefined follows the weather. */
    snowCover: number | undefined;
    /** Whether beams of sunlight show in the mist. */
    shafts: boolean;
    /** How the HUD looks and how much of it shows. */
    look: LookName;
    hud: HudMode;
    /** Whether the map is on the HUD, and the HUD's size in percent. */
    hudMap: boolean;
    hudSize: number;
    gpuTiming: boolean;
    /** Device pixels per CSS pixel, overriding the screen's; at most two. */
    pixelRatio: number | undefined;
    walker: WalkerMode;
    walk: GaitFeel;
    water: WaterConditions;
    forest: ForestColour;
    /** Vertical field of view in degrees. */
    fov: number;
    /** Independent vertical fields of view for the 4×4. */
    chaseFov: number;
    cockpitFov: number;
    /** Eye height above the feet in metres. */
    eye: number;
    /** Whether the page draws less, then stops, while the window is unfocused or hidden. */
    idle: boolean;
    /** Frames a second at most; undefined draws every display refresh. */
    fps: number | undefined;
    /** Whether standing still draws at 30 fps. */
    rest: boolean;
    /** `pixelRatio` fixes it instead. */
    pixels: Pixels;
}

/** The settings the menu changes in place. */
export type ViewSettings = Pick<Settings, Lens | "eye" | "walk" | "forest" | "water" | "fps" | "rest" | "pixels" | "light" | "precipitation" | "puddles" | "look" | "hud" | "hudMap" | "hudSize">;

/** Reads the settings, falling back to seed 1 at the start pose, with 2048² shadow maps and the physics walker, for anything missing or invalid. */
export function readSettings(search: string): Settings
{
    const query = new URLSearchParams(search);
    const seed = Number.parseInt(query.get("seed") ?? "", 10);
    const world = query.get("world") === "highland" ? "highland" : "forest";
    const start = query.get("start") ?? "";
    const view = query.get("view") ?? "";
    const time = Number.parseFloat(query.get("t") ?? "");
    const light = readDaylight(query.get("light"));
    const precipitation = readPrecipitation(query.get("precipitation"));
    const mapSize = Number.parseInt(query.get("shadowmap") ?? "", 10);
    return {
        world,
        start: world === "forest" ? undefined : isStationKey(start) ? start : "highland-road",
        seed: Number.isSafeInteger(seed) ? seed : 1,
        // The other views and the scripted walk belong to the forest. In the highlands such a link opens at the start.
        view: isViewName(view) && viewsIn(world).includes(view) ? view : undefined,
        route: world === "forest" ? readRoute(query.get("route")) : undefined,
        time: Number.isFinite(time) ? time : 0,
        paused: query.has("pause"),
        off: (query.get("off") ?? "").split(",").filter(Boolean),
        on: (query.get("on") ?? "").split(",").filter(Boolean),
        shadowMapSize: shadowMapSizes.includes(mapSize) ? mapSize : 2048,
        light,
        precipitation,
        puddles: readPuddles(query.get("puddles"), precipitation),
        wetness: readWetness(query.get("wetness")),
        snowCover: readSnowDepth(query.get("snowcover")),
        shafts: query.get("shafts") !== "off",
        look: readLook(query.get("look")),
        hud: readMode(query.get("hud")),
        hudMap: query.get("hudmap") !== "off",
        hudSize: readInRange(query.get("hudsize"), hudSizeRange) ?? defaultHudSize,
        gpuTiming: query.has("gputime"),
        pixelRatio: readPixelRatio(query.get("dpr")),
        walker: query.get("walker") === "simple" ? "simple" : "physics",
        walk: readFeel(query.get("walk"), query.get("bob")),
        forest: forestColour(Number(query.get("warmth")), Number(query.get("greens")), query.get("season")),
        water: readWater(query.get("water"), daylights[light].sky),
        ...readLens(query),
        idle: query.get("idle") !== "off",
        fps: readInRange(query.get("fps"), fpsRange),
        rest: query.has("rest"),
        pixels: query.get("pixels") === "full" ? "full" : readInRange(query.get("pixels"), pixelsRange) ?? "auto",
    };
}

/** `?fov=` and `?eye=` within their ranges, or the defaults. */
function readLens(query: URLSearchParams): Pick<Settings, Lens | "eye">
{
    // Older links with an explicit field of view set it for every camera.
    const shared = readInRange(query.get("fov"), fovRange);
    return {
        fov: shared ?? defaultFov.fov,
        chaseFov: readInRange(query.get("chaseFov"), fovRange) ?? shared ?? defaultFov.chaseFov,
        cockpitFov: readInRange(query.get("cockpitFov"), fovRange) ?? shared ?? defaultFov.cockpitFov,
        eye: readInRange(query.get("eye"), eyeRange) ?? eyeHeight,
    };
}

/** The query string with the view settings written in place of any given, defaults left out and everything else kept. */
export function viewSearch(search: string, { fov, chaseFov, cockpitFov, eye, walk, forest, water, fps, rest, pixels, light, precipitation, puddles, look, hud, hudMap, hudSize }: ViewSettings): string
{
    const query = new URLSearchParams(search);
    for (const name of ["season", "warmth", "greens", "fov", "chaseFov", "cockpitFov", "eye", "walk", "water", "bob", "fps", "rest", "pixels", "light", "precipitation", "puddles", "look", "hud", "hudmap", "hudsize"]) {query.delete(name);}
    if (light !== "overcast") {query.set("light", light);}
    const falling = writePrecipitation(precipitation);
    if (falling) {query.set("precipitation", falling);}
    // While no rain falls, puddles with the next rain are the default.
    if (puddles === false || puddles && precipitation.kind === "rain") {query.set("puddles", puddles ? "on" : "off");}
    if (look !== defaultLook) {query.set("look", look);}
    if (hud !== "full") {query.set("hud", hud);}
    if (!hudMap) {query.set("hudmap", "off");}
    if (hudSize !== defaultHudSize) {query.set("hudsize", String(hudSize));}
    writeDrawing(query, { fps, rest, pixels });
    const shared = fov !== defaultFov.fov ? fov : undefined;
    if (shared !== undefined) {query.set("fov", String(shared));}
    if (chaseFov !== (shared ?? defaultFov.chaseFov)) {query.set("chaseFov", String(chaseFov));}
    if (cockpitFov !== (shared ?? defaultFov.cockpitFov)) {query.set("cockpitFov", String(cockpitFov));}
    if (eye !== eyeHeight) {query.set("eye", String(eye));}
    for (const name of ["season", "warmth", "greens"] as const)
    {
        if (forest[name]) {query.set(name, String(forest[name]));}
    }
    const pairs = feelSwitches.filter(name => !walk[name]).map(name => `${name}:off`);
    const defaults = defaultFeel();
    for (const name of feelScales)
    {
        if (name !== "bob" && walk[name] !== defaults[name]) {pairs.push(`${name}:${walk[name] === 0 ? "off" : String(walk[name])}`);}
    }
    if (pairs.length > 0) {query.set("walk", pairs.join(","));}
    if (walk.bob !== 1) {query.set("bob", walk.bob === 0 ? "off" : String(walk.bob));}
    const conditions = waterSearch(water);
    if (conditions) {query.set("water", conditions);}
    return searchText(query);
}

/** `on` or `off`; otherwise wanted, unless the link already rains without them. */
function readPuddles(value: string | null, { kind }: Precipitation): boolean | undefined
{
    if (value === "on" || value === "off") {return value === "on";}
    return kind === "rain" ? undefined : true;
}

/** The ways to draw less, each left out while off. */
function writeDrawing(query: URLSearchParams, { fps, rest, pixels }: Pick<ViewSettings, "fps" | "rest" | "pixels">): void
{
    if (fps !== undefined) {query.set("fps", String(fps));}
    if (rest) {query.set("rest", "");}
    if (pixels !== "auto") {query.set("pixels", String(pixels));}
}

/** A number within the range, or none. */
function readInRange(value: string | null, { min, max }: { min: number; max: number }): number | undefined
{
    const number = Number.parseFloat(value ?? "");
    return number >= min && number <= max ? number : undefined;
}

/** `name:off`, `name:on` or `<scale>:<number>` pairs, then a `?bob=` scale; anything not named keeps its default. */
function readFeel(value: string | null, bob: string | null): GaitFeel
{
    const feel = defaultFeel();
    for (const pair of (value ?? "").split(","))
    {
        const [name = "", setting = "on"] = pair.split(":");
        const on = setting !== "off";
        const toggle = feelSwitches.find(known => known === name);
        if (toggle) {feel[toggle] = on;}
        const scale = feelScales.find(known => known === name);
        if (scale) {feel[scale] = on ? readScale(setting) ?? defaultFeel()[scale] : 0;}
    }
    if (bob === "off") {feel.bob = 0;}
    else {feel.bob = readScale(bob ?? "") ?? feel.bob;}
    return feel;
}

/** A scale of zero or more, or none. */
function readScale(value: string): number | undefined
{
    const scale = Number.parseFloat(value);
    return Number.isFinite(scale) && scale >= 0 ? scale : undefined;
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
