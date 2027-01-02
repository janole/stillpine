import { uniform } from "three/tsl";

import { aquaticLayer } from "./aquatic.ts";
import { createAxe } from "./axe.ts";
import { axeLayer } from "./axe-layer.ts";
import type { Backend } from "./backend.ts";
import { backendName, requestedBackend, startFailureMessage } from "./backend.ts";
import { bouldersLayer } from "./boulders.ts";
import { physicsWalker } from "./character.ts";
import { chipsLayer } from "./chips.ts";
import { cumulus } from "./clouds.ts";
import type { Condition } from "./conditions.ts";
import { createConditions } from "./conditions.ts";
import { attachControls } from "./controls.ts";
import { courseSignsLayer } from "./course-signs.ts";
import type { Daylight, DaylightName } from "./daylight.ts";
import { changingBetween, daylights } from "./daylight.ts";
import { isDeadwood } from "./deadwood.ts";
import { boulderCircles, stretchPoint } from "./dense-stretch.ts";
import { cameraLens, chooseVehicle, createDriving, driveDuration, driverCamera } from "./driving.ts";
import type { Edit, EditRequest, Target } from "./edits.ts";
import { createEdits, encodeEdits, placementVersion } from "./edits.ts";
import type { EditsPlace } from "./edits-address.ts";
import { editsKeeper } from "./edits-address.ts";
import { attachEditsPanel } from "./edits-panel.ts";
import { farForest } from "./far-forest.ts";
import { feetLayer } from "./feet.ts";
import { createFelling } from "./felling.ts";
import { fishLayer } from "./fish.ts";
import { floorLayer } from "./floor.ts";
import type { ForestPhysics } from "./forest-physics.ts";
import { createForestPhysics } from "./forest-physics.ts";
import type { ForestSolid } from "./forest-solids.ts";
import { solidAfter } from "./forest-solids.ts";
import type { FrameTimes } from "./frame-stats.ts";
import { frameStats } from "./frame-stats.ts";
import type { FxState, Preset } from "./fx.ts";
import { createBoard, fxSearch, presetNames, readFx } from "./fx.ts";
import { attachFxPanel } from "./fx-panel.ts";
import { footfall, stepBob, stillBob } from "./gait.ts";
import { groundLayer } from "./ground.ts";
import { headPose, stepHead, stillHead } from "./head.ts";
import type { StationKey } from "./highland-road.ts";
import { createHud, isPosed, wantsHud } from "./hud.ts";
import { nextMode } from "./hud-modes.ts";
import type { DrawMode } from "./idle.ts";
import { drawMode, frameDue, watchAttention } from "./idle.ts";
import { createImpacts } from "./impacts.ts";
import { loadJolt } from "./jolt.ts";
import { attachKeyPrompts } from "./key-prompts.ts";
import { lakeLayer } from "./lake.ts";
import type { LakePlan } from "./lake-data.ts";
import type { LakeLayer } from "./lake-stream.ts";
import { lakeWorkshop, streamLakes, wantedLake } from "./lake-stream.ts";
import { attachLakeSwitches } from "./lake-switches.ts";
import { lakebedLayer } from "./lakebed.ts";
import type { Layer, LayerContext, LayerFrame, LayerUpdate } from "./layer.ts";
import { activeLayers } from "./layer.ts";
import { lightLayer } from "./light.ts";
import type { LookName } from "./looks.ts";
import { looks, wearLook } from "./looks.ts";
import type { MenuEntry } from "./menu.ts";
import { createMenu, showOnMove } from "./menu.ts";
import { createMapPanel } from "./menu-map.ts";
import { controlsPanel, creditsPanel } from "./menu-pages.ts";
import { createSettingsPanel } from "./menu-settings.ts";
import { mistyAir } from "./mist.ts";
import { opened } from "./opening.ts";
import { createPageCheck, lockTab, wrongPlace } from "./page-check.ts";
import { createPalette } from "./palette.ts";
import type { Probe } from "./physics.ts";
import { plantsLayer } from "./plants.ts";
import { recapture } from "./pointer-lock.ts";
import type { Precipitation } from "./precipitation.ts";
import { createWeather, precipitationKinds, toIntensity } from "./precipitation.ts";
import { probesLayer } from "./probes.ts";
import { puddlesLayer } from "./puddles.ts";
import type { Quality } from "./quality.ts";
import { createQuality, qualities } from "./quality.ts";
import { createQualityChange } from "./quality-change.ts";
import type { Race, RaceState } from "./race.ts";
import { createRace } from "./race.ts";
import type { RaceView } from "./race-camera.ts";
import { createRaceCamera, nextView } from "./race-camera.ts";
import type { RaceCourse } from "./race-course.ts";
import { surveyCourse } from "./race-course.ts";
import { groomed } from "./race-ground.ts";
import { createRacePanel } from "./race-panel.ts";
import { raceTeamLayer } from "./race-team-layer.ts";
import { raceTrailLayer } from "./race-trail.ts";
import { rainLayer } from "./rain.ts";
import { roadsidePose } from "./recovery.ts";
import { reedsLayer } from "./reeds.ts";
import type { View } from "./renderer.ts";
import { startView } from "./renderer.ts";
import { roadLayer } from "./road.ts";
import type { RouteDirection, ViewName } from "./route.ts";
import { isViewName, namedViews, routeDuration, routePose, startPose, stationPose, viewsIn } from "./route.ts";
import { sampleGround } from "./sample-ground.ts";
import type { Scans } from "./scans.ts";
import { pageCover, uncoverPage } from "./scene-cover.ts";
import { createScenePanel } from "./scene-panel.ts";
import { directSearch, fullSearch, readScene, shortSearch } from "./scenes.ts";
import type { ForestColour, Lens } from "./settings.ts";
import { readSettings, viewSearch } from "./settings.ts";
import { bankOf } from "./shore-gravel.ts";
import type { Air } from "./sky.ts";
import { blendedAir, plainAir } from "./sky.ts";
import type { TeamState } from "./sled-team.ts";
import { snowLayer } from "./snow.ts";
import { createSnowDepth, toSnowDepth } from "./snow-depth.ts";
import { snowGroundLayer } from "./snow-ground.ts";
import { attachSound } from "./sound.ts";
import type { TileCover, TileLayer } from "./stream.ts";
import { streamWorld } from "./stream.ts";
import { groundTechniques, needsScans, techniques } from "./techniques.ts";
import type { Terrain } from "./terrain.ts";
import { tilingLayer } from "./tiling.ts";
import { placeWalkTrees } from "./tree-placement.ts";
import { treesLayer } from "./trees.ts";
import { createTrunkList } from "./trunk-list.ts";
import { roams, vehicles } from "./vehicle.ts";
import { createVehicleLayer } from "./vehicle-layer.ts";
import { vistaLayer } from "./vista.ts";
import { walkGround } from "./walk-ground.ts";
import type { Pose, Trunk, Walker } from "./walker.ts";
import { eyeHeight, eyePosition, simpleWalker } from "./walker.ts";
import { depthBelow } from "./water-optics.ts";
import type { WeatherState } from "./weather-state.ts";
import { driveWeather, weatherByPlace } from "./weather-state.ts";
import { wetGroundLayer } from "./wet-ground.ts";
import { surfaceLevel } from "./wet-surfaces.ts";
import { createWetness, toWetness } from "./wetness.ts";
import type { World } from "./world.ts";
import { chooseWorld, createWorld } from "./world.ts";
import type { WorldMap } from "./world-map.ts";
import { walkRocks } from "./world-tile.ts";

// Starts the renderer, builds the scene from one seeded terrain, and runs the frame loop that
// moves the camera either from the keys and mouse or along the scripted walk. Every feature is a
// layer listed in `layers` below, the one place to swap an implementation; `?off=` leaves layers
// out and `?on=` adds opt-in ones. `window.stillpine` exposes the backend, the
// camera pose, the views, the route, the scene clock and frame timing for the checks in tools/;
// nothing else reads it. `?walker=` picks how free walking moves: `physics`, the default, is a Jolt
// character in the physics world, `simple` glides over the sampler and collides with the trunks
// only while the trees are drawn; a page whose physics failed walks the simple way. The scripted
// walk sets the pose directly in both, so its frames compare across walkers.
// Jolt loads and a worker samples its ground alongside the renderer and the layers; the world is
// built from the colliders the layers added and steps at its fixed rate on the scene clock. A page
// whose physics fails still draws, without the parked 4×4 of the opening walk. The menu
// behind Escape (menu.ts) holds the game while it is open and draws a frame only when a setting
// changes the picture. It keeps the address in step, so a copied link reproduces the settings; the
// switchboard (fx.ts, its panel behind Tab) does the same for the techniques in techniques.ts.

/** Frame-time statistics over a scripted walk. */
interface FrameStats extends FrameTimes
{
    backend: Backend;
    /** Drawing-buffer size in device pixels. */
    width: number;
    height: number;
}

/** GPU time per frame, from timestamp queries around every render pass. */
interface GpuStats
{
    backend: Backend;
    width: number;
    height: number;
    frames: number;
    medianMs: number;
    p95Ms: number;
}

/** CPU time per physics step over the most recent steps. */
interface StepStats
{
    steps: number;
    medianMs: number;
    p95Ms: number;
    worstMs: number;
}

/** The physics world as the checks see it. */
interface PhysicsCheck
{
    /** Milliseconds to fetch, compile and start Jolt with the ground sampled, and to build the world. */
    loadMs: number;
    /** How long the page had to wait for that after building its layers. */
    waitMs: number;
    buildMs: number;
    /** Static bodies besides the ground, and the trunks and stones in them. */
    bodies: number;
    solids: number;
    /** Steps taken so far. */
    steps: () => number;
    stepTime: () => StepStats;
    /** Drops a 20 cm box `lift` metres above a ground position and returns its number. */
    drop: (x: number, z: number, lift?: number) => number;
    /** A dropped box's interpolated centre, the sampler's height under it, and whether it sleeps. */
    probe: (index: number) => { position: [number, number, number]; ground: number; resting: boolean } | undefined;
}

/** The change log as the checks see it. */
interface EditsCheck
{
    /** The version of the placement rules the ids belong to. */
    version: number;
    changes: readonly Edit[];
    /** The log as `?edits=` writes it, and where it is kept. */
    code: string;
    place: EditsPlace;
    /** Why the log this page was opened with was not replayed. */
    refused?: string;
}

/** What the checks in tools/ may touch. */
interface CheckHandle
{
    canvas: HTMLCanvasElement;
    backend: Backend;
    seed: number;
    /** The description that the page and its workers build their terrain from. */
    world: World;
    /** Where on the highland road this page starts; absent in the forest. */
    start?: StationKey;
    layers: string[];
    /** Frames drawn by the loop so far. */
    frames: number;
    /** Milliseconds from navigation start to the first drawn frame. */
    loadMs: number;
    scans?: Scans["stats"];
    /** Draws one frame now, so a check can read the canvas back in the same task. */
    draw: () => void;
    drawCalls: () => number;
    /** Resolves once the GPU has finished the frames drawn so far, their shaders included. */
    caughtUp: View["caughtUp"];
    /** The camera's pose and eye position, and whether it follows the route. */
    pose: () => Pose & { y: number; mode: "free" | "route" | "drive" | "race" };
    /** Where the camera is and how it is turned, including head motion. Rotation in radians, vertical field of view in degrees. */
    camera: () => { position: [number, number, number]; pitch: number; yaw: number; roll: number; fov: number };
    /** How free walking moves: the walker asked for, or `simple` if physics failed. */
    walker: "simple" | "physics";
    /** Fixed-step telemetry, and a fresh scripted run starting at the requested second. */
    vehicle?: ReturnType<typeof createDriving>["state"];
    drive?: (seconds?: number) => void;
    /** The HUD's look, mode and parts, with what each shows and its cost; absent on a page without one. */
    hud?: Pick<ReturnType<typeof createHud>, "state" | "resetCounts">;
    /** Which key prompt shows, if any. */
    keyPrompts: ReturnType<typeof attachKeyPrompts>["state"];
    /** Whether the menu is open, at which entry, and whether it has made way for the picture. */
    menu: ReturnType<typeof createMenu>["state"];
    /** The race course with its junctions, signs and split places in metres from the start; absent without `?on=course` or the race. `at` gives the line anywhere on it. */
    course?: Pick<RaceCourse, "length" | "from" | "to" | "junctions" | "signs" | "splits" | "at">;
    /** The sled dog race; absent outside its scene. `begin` and `restart` do what Enter and a held R do, and `view` sees it from the runners or from behind. */
    race?: Pick<Race, "gates" | "begin"> & {
        restart: () => void;
        state: () => RaceState & { view: RaceView; caption: string | null };
        view: (view: RaceView) => void;
        step: (seconds: number) => void;
        huskies: () => { strands: number };
    };
    /** What the full map last drew, and the base map's build time. */
    map?: WorldMap["state"];
    driveDuration: number;
    /** How the loop draws now: every refresh, slowed while the window is away, or stopped. */
    drawing: () => DrawMode;
    views: readonly ViewName[];
    /** Stands at a named view, under free control. */
    view: (name: ViewName) => void;
    /** Place the walker at a repeatable comparison pose. */
    place: (pose: Pose) => void;
    /** Returns to the start pose, as the R key does. */
    reset: () => void;
    /** Follows the scripted walk, down to the lake or back, from a time in seconds. */
    route: (seconds?: number, direction?: RouteDirection) => void;
    routeDuration: number;
    /** The scene clock in seconds; it drives the route and anything animated. */
    time: () => number;
    setTime: (seconds: number) => void;
    pause: () => void;
    play: () => void;
    /** With `?gputime`: draws the current pose `frames` times and reports GPU time per frame. */
    gpuTime: (frames: number) => Promise<GpuStats | undefined>;
    /** Plays the route, down to the lake unless told otherwise, from its start for `seconds` and reports the frame times. */
    measure: (seconds: number, direction?: RouteDirection) => Promise<FrameStats>;
    /** The physics world, once built; absent if Jolt failed to start. */
    physics?: PhysicsCheck;
    /** Tile counts, latest build and attach costs and estimated streamed buffer capacity. */
    stream: ReturnType<typeof streamWorld>["stats"];
    /** The lake that is loaded or on its way, and what the last visit cost. */
    lake: ReturnType<typeof streamLakes>["state"];
    /** Counts and bytes of what the GPU holds. */
    memory: View["memory"];
    /** The lighting condition, and changing it as the menu does. The next frame drawn shows it. */
    light: () => DaylightName;
    setLight: (name: DaylightName) => void;
    /** What falls and how hard, and changing it as the menu does: `setPrecipitation("rain", 0.3)`. */
    precipitation: () => Precipitation;
    setPrecipitation: (kind: Precipitation["kind"], intensity?: number) => void;
    /** The level of quality drawn, if it is one, and changing it or the puddles that come with rain, as the menu does. The game goes on until the shaders are ready; the promise resolves when the next frame shows the change. */
    quality: () => Quality | undefined;
    setQuality: (level: Quality) => Promise<void>;
    setPuddles: (on: boolean) => Promise<void>;
    /** What `changing` light shows here, and holding a state everywhere: `setWeather({ clearing: 1, blue: true, rain: 0 })`. Without one the place decides again. */
    weather: () => WeatherState;
    setWeather: (state?: WeatherState) => void;
    /** How wet the open ground is, from 0 to 1. */
    wetness: () => number;
    /** Holds a wetness from 0 to 1, or follows the rain again without one. */
    setWetness: (level?: number) => void;
    /** How much snow lies on open ground, from 0 to 1. */
    snowCover: () => number;
    /** Holds a level of lying snow from 0 to 1, or follows the weather again without one. */
    setSnowCover: (level?: number) => void;
    /** The technique switchboard: the preset, and each technique's option and band edges. */
    fx: () => FxState;
    /** What the mixed plants draw now, near and farther off, and the time spent placing a tile of them; absent with `?off=plants`. */
    plants?: LayerContext["plants"];
    /** The changes to the seeded forest, in order. */
    edits: () => EditsCheck;
    /** Young trees leaning under the 4×4 and stems still falling; absent without the 4×4 or the trees. */
    impacts?: ReturnType<typeof createImpacts>["state"];
    /** Trees on their way down, and for how long the longest; absent without physics or with `?off=trees`. */
    felling?: ReturnType<typeof createFelling>["state"];
    /** The axe: how far it is raised, the swings so far and what the last one met; absent without physics or with `?off=axe`. */
    axe?: ReturnType<typeof createAxe>["state"];
    /** Swings the axe once, as a click does while walking freely. The scene must be running. */
    swing?: () => void;
    /** Wood chips drawn now, on the ground and in the air; absent with `?off=chips`. */
    chips?: LayerContext["chips"];
    /** Drops, grit and clouds in the air that the wheels threw; absent without a vehicle or with `?off=spray`. */
    spray?: LayerContext["spray"];
    /** Grains and puffs of snow in the air behind the sled dogs; absent outside the race or with `?off=powder`. */
    powder?: LayerContext["powder"];
    /** Drops on the 4×4's windscreen, left and right window, how many of them run, and the wipers' angle in radians, speed and sweeps; absent without its model. */
    glass?: LayerContext["glass"];
    vehicleSnow?: LayerContext["vehicleSnow"];
    /** Mud, dust and wetness by wheel and at the back; `start(1)` starts over that dirty and `pass(600, 0.5)` lets ten minutes of rain at it. Absent with `?off=mud`. */
    vehicleDirt?: LayerContext["vehicleDirt"];
    /** Marks in the snow and how much of their depth has filled since the first; absent with `?off=snowcover`. */
    tracks?: LayerContext["tracks"];
    /** The coarse landscape's middle and how often a worker or, after a jump, the page moved it; absent in the forest or with `?off=vista`. */
    vista?: LayerContext["vista"];
    /** Records a change and shows it: `{ kind: "cut", target: "t1234", height: 0.4, side: 90 }` or `{ kind: "clear", target: "f12" }`; `kind: "notch"` is one blow of the axe, and the last of them fells the tree. Throws if it cannot be made. */
    applyEdit: (edit: EditRequest) => Edit;
    /** Forgets every change, as the panel's Reset does. */
    resetEdits: () => void;
    /** What a change could name within `reach` metres of a place, nearest first. */
    editTargets: (x: number, z: number, reach?: number) => Target[];
    /** Live material adjustments, independent of graphics quality. */
    forestColour: () => ForestColour;
    setForestColour: (changes: Partial<ForestColour>) => void;
    /** Sets techniques (`"trunks:simple,undergrowth:off"` or an object; `preset` picks a preset). Returns `"reload"` when the page reloads to show it. */
    setFx: (changes: string | Record<string, string>) => "live" | "reload";
    /** The page's own smoke check, on both backends: start it, then read its status until it has a result. The scene here stands still until a reload. */
    check: ReturnType<typeof createPageCheck>;
}

/** The scene's features, in the order they are built. */
const layers: readonly Layer[] = [lightLayer, groundLayer, floorLayer, plantsLayer, roadLayer, lakebedLayer, treesLayer, bouldersLayer, chipsLayer, reedsLayer, aquaticLayer, fishLayer, lakeLayer, feetLayer, tilingLayer, wetGroundLayer, puddlesLayer, vistaLayer, snowGroundLayer, probesLayer, courseSignsLayer, raceTrailLayer, raceTeamLayer, axeLayer, rainLayer, snowLayer];

declare global
{
    interface Window
    {
        stillpine?: CheckHandle;
    }
}

/** Under a lower limit on frames a second, all frames look slow. */
const fastEnough = 50;

/** What the player reads while a new quality is compiled. */
const preparing = "Preparing the new picture. You can go on.";

const canvas = document.querySelector("canvas");
const hudCanvas = document.querySelector<HTMLCanvasElement>("#hud");
const status = document.querySelector("#status");
const keysRoot = document.querySelector<HTMLElement>("#keys");
const menuRoot = document.querySelector<HTMLDialogElement>("#menu");
const menuButton = document.querySelector<HTMLButtonElement>("#open-menu");
const page = document.querySelector("main");
const fxRoot = document.querySelector<HTMLElement>("#fx");
if (!canvas || !hudCanvas || !status || !keysRoot || !menuRoot || !menuButton || !page || !fxRoot) {throw new Error("Stillpine needs its <main>, <canvas>, #hud, #status, #keys, #menu, #open-menu and #fx in the page.");}

// On the first screen the choice of a scene decides the address.
await opened;
/** What the address asks for, a scene's settings spelled out. */
const asked = (): string => fullSearch(location.search);
/** The address of this page with another query string, as short as its scene allows and still past the cards. */
const addressOf = (search: string): string => `${location.pathname}${directSearch(shortSearch(search))}${location.hash}`;
const request = requestedBackend(location.search);
const settings = readSettings(asked());
const scene = readScene(location.search);
const raceLayers = [courseSignsLayer, raceTrailLayer, raceTeamLayer];
const racing = !!scene?.race && settings.world === "forest";
if (racing) {settings.on.push(...raceLayers.map(({ name }) => name));}
/** Says that the game could not start, in place of a scene's picture. */
const fail = (error: unknown): void =>
{
    console.error(error);
    status.textContent = startFailureMessage(request, error);
    status.classList.remove("backend");
    status.classList.add("failure");
    uncoverPage(true);
};
const physicsStart = performance.now();
const joltLoading = loadJolt();
const chosen = chooseVehicle(asked(), settings);
const kind = chosen?.kind;
const wantsMap = (roams(kind) || racing) && !settings.off.includes("map");
// Fetch the model alongside Jolt, so the scene never waits for one after the other. The uses below
// handle a failure.
if (kind === "offroad" && !settings.off.includes("model")) {import("./wagon.ts").catch(() => undefined);}
if (kind === "quad" && !settings.off.includes("model")) {import("./quad.ts").catch(() => undefined);}
if (chosen) {import("./spray.ts").catch(() => undefined);}
if (wantsMap) {import("./world-map.ts").catch(() => undefined);}
const choice = readFx(techniques, asked());
const world = chooseWorld(settings, choice);
const physicsLoading = Promise.all([joltLoading, sampleGround(world)]).then(
    ([jolt, ground]) => ({ jolt, ground, loadMs: performance.now() - physicsStart }),
    (error: unknown) =>
    {
        console.error("Stillpine: physics did not start.", error);
        return undefined;
    },
);

try
{
    const terrain = createWorld(world);
    const course = activeLayers([courseSignsLayer], settings, terrain).length > 0 ? surveyCourse(terrain) : undefined;
    // A lake takes about a second to lay out, so its worker starts before the renderer.
    const plan: LakePlan = { water: settings.water, layers: activeLayers(layers, settings, terrain).map(layer => layer.name) };
    const workshop = lakeWorkshop(terrain, plan);
    const views = namedViews(terrain, settings.start);
    const race = racing && course ? createRace(course, { height: groomed(course, terrain.height) }) : undefined;
    /** Behind the waiting team, where the race loads the forest first. */
    const raceStart = (): Pose | undefined =>
    {
        const sled = race?.pose().sled;
        return sled && { x: sled.x, z: sled.z, yaw: sled.yaw, pitch: 0 };
    };
    const opening = raceStart() ?? (settings.view ? { ...views[settings.view] } : startPose(terrain, settings.start));
    // A drive on the highland road starts at the wheel; the views of the lake go without.
    const station = settings.view ? undefined : stationPose(terrain, settings.start);
    // Another view or a route in the address takes the scene's own start away.
    const atStart = !!scene && !settings.route && settings.view === readSettings(`?${scene.search}`).view;
    if (atStart && scene.pitch !== undefined) {opening.pitch = scene.pitch;}
    // With the country out to the mountains drawn, the air lets it show.
    const openView = activeLayers([vistaLayer], settings, terrain).length > 0;
    // The first lakeshore introduces a whole set of shaders. On a known route
    // let the opening cover absorb their first draw, before the clock starts.
    const firstBank = race && course?.spots.find(spot => wantedLake(terrain, spot));
    const firstLake = wantedLake(terrain, opening) ?? (firstBank && wantedLake(terrain, firstBank));
    const lakeLoading = firstLake && workshop.build(firstLake);
    const view = await startView(canvas, request, { timing: settings.gpuTiming, pixelRatio: settings.pixelRatio, fov: settings.fov, far: openView ? 30_000 : 2000 });
    view.setResolution(settings.pixels);
    const trees = placeWalkTrees(terrain);
    const query = new URLSearchParams(asked());
    const worldMap = wantsMap ? await import("./world-map.ts").then(module => module.createWorldMap(terrain, course, race ? { marked: "team", trip: "race" } : kind === "quad" ? { marked: "quad", trip: "ride" } : undefined)).catch((error: unknown) =>
    {
        console.warn("Driving without the map", error);
        return undefined;
    }) : undefined;
    const vehicleLayer = chosen ? await createVehicleLayer(chosen.kind, settings, chosen.opening) : undefined;
    // Only a page with a vehicle needs the code for what its wheels throw up.
    const sprayLayer = chosen && vehicleLayer ? await import("./spray.ts").then(module => module.createSprayLayer(chosen.kind)).catch((error: unknown) =>
    {
        console.warn("Driving without spray", error);
        return undefined;
    }) : undefined;
    const powderLayer = race ? await import("./race-powder.ts").then(module => module.racePowderLayer) : undefined;
    if (powderLayer) {settings.on.push(powderLayer.name);}
    const active = activeLayers([...layers, ...vehicleLayer ? [vehicleLayer] : [], ...sprayLayer ? [sprayLayer] : [], ...powderLayer ? [powderLayer] : []], settings, terrain);
    // A WebGL start never yields, so Jolt would only compile once the layers are built; start it first.
    await joltLoading.catch(() => undefined);
    const solids: ForestSolid[] = [];
    if (!active.includes(tilingLayer) || !active.includes(groundLayer)) {delete choice.options.tiling;}
    const scans = needsScans(choice) ? await view.preloadScans().catch((error: unknown) =>
    {
        delete choice.options.tiling;
        delete choice.options.scans;
        console.warn("Using procedural materials after scan preload failed", error);
    }) : undefined;
    const fx = createBoard(groundTechniques(!!scans, view.floatTargets), choice, view.backend);
    const fxAddress = (): string => addressOf(fxSearch(techniques, asked(), fx.choice()));
    const quality = createQuality(fx, settings);
    fx.onChange(() => { history.replaceState(history.state, "", fxAddress()); });
    const palette = createPalette(fx, settings.forest);
    const keeper = editsKeeper(terrain, () => localStorage);
    const replayed = keeper.read(asked());
    const shown = (): boolean => fx.option("edits") === "on";
    const edits = createEdits(replayed.edits, shown());
    fx.watch("edits", () => { edits.show(shown()); });
    const tiles: TileLayer[] = [];
    const cover: TileCover[] = [];
    const lakes: LakeLayer[] = [];
    const waterLevel = uniform(terrain.home.level);
    const weather = createWeather(settings.precipitation);
    // One level lies everywhere, so a clear spell in the changing light does not hold up the snow.
    const falling = () =>
    {
        const { kind, intensity } = weather.current();
        return { snow: kind === "snow" ? intensity : 0, rain: weather.rain() };
    };
    const snowDepth = createSnowDepth(falling(), settings.snowCover);
    const snowCover = surfaceLevel(snowDepth, fx, "snowCover");
    // The sunny day and the changing light share one sky, so its clouds are painted once.
    let blueAir: Air | undefined;
    const blueSky = (daylight: Daylight): Air =>
    {
        const { cumulus: clouds, haze: { forest } } = daylight;
        return blueAir ??= plainAir(daylight, {
            heaped: clouds && cumulus(clouds, daylight, terrain.seed, view.addScreenPass),
            forest: terrain.wooded && forest ? farForest(terrain.seed, forest.near, forest.far, snowCover.node) : undefined,
            snow: snowCover.node,
            open: openView,
        });
    };
    const makeAir = (daylight: Daylight, name?: DaylightName): Condition["air"] =>
    {
        const { mist } = daylight;
        if (name === "changing")
        {
            const { grey, clear, blue } = changingBetween;
            return blendedAir(plainAir(grey, { open: openView }), mistyAir(clear, terrain, view.camera, settings.shafts, openView), blueSky(blue));
        }
        if (daylight.cumulus) {return blueSky(daylight);}
        return mist ? mistyAir({ ...daylight, mist }, terrain, view.camera, settings.shafts, openView) : plainAir(daylight, { open: openView });
    };
    const conditions = createConditions(settings.light, makeAir);
    const changing = driveWeather(conditions, weather, weatherByPlace(terrain));
    changing.update(opening.x, opening.z, settings.time);
    const wetness = createWetness(weather.soaking(), settings.wetness);
    // Snow hides the wet ground, and gives the puddles back as it melts.
    const surfaces = surfaceLevel({ level: () => wetness.level() * (1 - snowCover.level()) }, fx, "wetness");
    const context: LayerContext = { cover, tiles, lakes, waterLevel, lakeShown: uniform(0), waterDepth: depthBelow(waterLevel), scans: scans?.sets, palette, edits, scene: view.scene, camera: view.camera, setLook: view.setLook, addMirror: view.addMirror, addScreenPass: view.addScreenPass, addLighting: view.addLighting, addMap: view.addMap, release: view.release, conditions, weather, wetness: surfaces, snowCover, sceneCopy: view.sceneCopy, terrain, views, course, trees, settings, fx, solids, curves: new Map(), vehicleSteps: [], footfalls: [], resets: [], teamSteps: [] };
    if (race && active.includes(raceTeamLayer))
    {
        const { createTeamDogs } = await import("./race-husky.ts");
        context.huskies = { make: createTeamDogs, fur: Math.max(0, Math.min(1, Number(query.get("fur") ?? 1) || 0)), strands: 0 };
    }
    const stand: Trunk[] = trees.map(tree => ({ id: tree.id, x: tree.x, z: tree.z, radius: tree.radius * 1.15 }));
    const trunkList = createTrunkList(edits);
    if (active.includes(treesLayer)) {trunkList.add(stand);}
    if (active.includes(bouldersLayer)) {trunkList.add(walkRocks(terrain).flatMap(boulderCircles));}
    const trunks = trunkList.standing;
    const updates = active.map(layer => layer.add(context)).filter((update): update is LayerUpdate => update !== undefined);
    const waiting = performance.now();
    const loaded = await physicsLoading;
    const waitMs = performance.now() - waiting;
    const afterEdits = solidAfter(edits, terrain.height, context.curves);
    // The stumps and logs of the mixed plants are solid only while they are drawn.
    const standing = (solid: ForestSolid): ForestSolid[] => isDeadwood(solid) && fx.option("plants") !== "mixed" ? [] : afterEdits(solid);
    const physics = loaded ? createForestPhysics(loaded.jolt, terrain, solids, loaded.ground, standing) : undefined;
    if (physics)
    {
        edits.watch(physics.refresh);
        fx.watch("plants", () => { physics.refresh(new Set(physics.find((solid): solid is ForestSolid => isDeadwood(solid)).map(({ id }) => id ?? ""))); });
    }

    const gravel = !settings.off.includes("lakebed") && bankOf(terrain, settings.water) !== "off";
    const stream = streamWorld(terrain, gravel, tiles, cover, physics, trunkList, { trees: active.includes(treesLayer), deadwood: active.includes(plantsLayer), boulders: active.includes(bouldersLayer) });
    // The first frame stands on solid ground, also where that is streamed.
    stream.ensure(opening.x, opening.z);
    // At the north road the 4×4 waits behind the walker, within reach of its door, and on the highland road beside them; otherwise beside the opening walk.
    const onNorthRoad = settings.view === "spruces" ? { ...stretchPoint(terrain, 2.4, 0.2), pitch: 0 } : undefined;
    const driving = physics && kind && vehicleLayer ? createDriving(physics, terrain, trunks, kind, roams(kind) ? onNorthRoad ?? station ?? roadsidePose(terrain, stand, vehicles[kind]) : station, context.vehicleSteps, { start: stationPose(terrain, settings.start), ensure: stream.ensure }) : undefined;
    // Only the 4×4 is heavy enough, and what it breaks must be on show: otherwise young trunks are solid.
    const impacts = physics && driving && kind === "offroad" && active.includes(treesLayer) ? createImpacts(physics, edits, driving.hull) : undefined;
    const switchImpacts = (): void => { impacts?.enable(shown() && fx.option("impacts") === "on"); };
    switchImpacts();
    fx.watch("impacts", switchImpacts);
    fx.watch("edits", switchImpacts);
    const felling = physics && active.includes(treesLayer) ? createFelling(physics, edits, terrain.height, context.curves) : undefined;
    const water = streamLakes(terrain, workshop, plan, lakes, view.scene, waterLevel);
    const hud = wantsHud(asked(), settings) ? createHud(hudCanvas, { terrain, course }, settings) : undefined;

    let mode: "free" | "route" | "race" = race ? "race" : settings.route ? "route" : "free";
    let direction: RouteDirection = settings.route ?? "down";
    // The route's pose; free walking keeps its own in the walker.
    let pose = opening;
    const ground = walkGround(terrain);
    const walker: Walker = physics && settings.walker === "physics" ? physicsWalker(physics, ground, pose, settings.walk) : simpleWalker(ground, pose, trunks, settings.walk);
    // The eye's step and head motion, only while walking freely, so the scripted walk compares across builds.
    let bob = stillBob;
    let head = stillHead;
    const walkerName = physics && settings.walker === "physics" ? "physics" : "simple";
    let clock = settings.time;
    let paused = settings.paused;
    let last: number | undefined;
    let frameTimes: number[] | undefined;
    // While the GPU is timed, only the timed frames are drawn.
    let timing = false;
    // The page's own check stops this scene for good.
    let checking = false;
    // Away from the window, draw less and then stop; looking again restarts the loop.
    let awaySince: number | undefined;
    // When the walker last started standing still, for 30 fps at rest.
    let stillSince: number | undefined;
    let halted = false;
    // Runs once, after the next frame the loop draws.
    let onDrawn: (() => void) | undefined;

    const stepped = (team: TeamState, attempt: number): void => { for (const each of context.teamSteps) {each(team, attempt);} };
    const raceCamera = course && race ? createRaceCamera(course, terrain) : undefined;
    const racePanel = course && race ? createRacePanel(keysRoot, course, race.gates) : undefined;
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
    let raceView: RaceView = "runners";
    /** Moves the race's view on by `step` seconds. */
    const seeRace = (step: number) =>
    {
        if (!race || !raceCamera) {return undefined;}
        const { sled, lead } = race.state().team;
        return raceCamera.follow(raceView, race.pose(), { sled: sled.distance, lead: lead.distance }, reducedMotion.matches, step);
    };
    let raceEye = seeRace(0);
    /** Back at the start of the course, or at the race after a check stood elsewhere. */
    const toRace = (): void =>
    {
        const at = raceStart();
        if (!at) {return;}
        mode = "race";
        raceCamera?.cut();
        raceEye = seeRace(0);
        stream.ensure(at.x, at.z);
        water.ensure(at, clock);
    };
    const free = (at: Pose): void =>
    {
        if (driving?.occupied()) {driving.park();}
        mode = "free";
        stream.ensure(at.x, at.z);
        water.ensure(at, clock);
        walker.place(at);
        bob = stillBob;
        head = stillHead;
    };
    const current = (vehicle = driving?.frame()): { pose: Pose; eye: [number, number, number]; roll: number; look: { pitch: number; yaw: number } } =>
    {
        if (vehicle?.occupied) {return driverCamera(terrain, vehicle, !settings.off.includes("stabilization"));}
        if (mode === "race" && race && raceEye)
        {
            const { x, z, yaw } = race.pose().sled;
            return { pose: { x, z, yaw, pitch: raceEye.look.pitch }, ...raceEye };
        }
        // The walkers put the eye at the standard height; the menu may raise or lower it.
        const lift = settings.eye - eyeHeight;
        if (mode === "route")
        {
            const [x, y, z] = eyePosition(terrain, pose);
            return { pose, eye: [x, y + lift, z], roll: 0, look: pose };
        }
        const here = walker.pose();
        const [x, y, z] = walker.eye();
        const moved = headPose(head, bob, settings.walk, here.pitch);
        const { up, right } = moved;
        // Right is (cos, -sin) in x and z.
        const blow = axe?.kick() ?? { pitch: 0, roll: 0 };
        return {
            pose: here,
            eye: [x + Math.cos(here.yaw) * right + moved.forwardX, y + lift + up, z - Math.sin(here.yaw) * right + moved.forwardZ],
            roll: moved.roll + blow.roll,
            look: { pitch: here.pitch + moved.pitch + blow.pitch, yaw: here.yaw + moved.yaw },
        };
    };
    // Before the walking controls, so the panel's keys reach it first.
    attachFxPanel(fxRoot, fx, {
        frames: () => window.stillpine?.frames ?? 0,
        gpuTime: async () => timing ? undefined : await view.gpuTime(),
        timingAvailable: view.timingAvailable,
        setTiming: view.setTiming,
        reload: () => { location.replace(fxAddress()); },
    });
    // A quality that is still being prepared counts, so that another scene or a reload opens with it.
    const settingsAddress = (): string =>
    {
        const { choice, puddles } = change.chosen().plan();
        return addressOf(viewSearch(fxSearch(techniques, asked(), choice), { ...settings, puddles }));
    };
    const keepAddress = (): void => { history.replaceState(history.state, "", settingsAddress()); };
    attachLakeSwitches(fxRoot, settings.water, () => { location.replace(settingsAddress()); });
    const sound = attachSound(terrain, settings.walk, driving && kind === "offroad" && !settings.off.includes("vehicle-audio") ? trunks : undefined);
    let { refused } = replayed;
    let place: EditsPlace = !terrain.wooded ? "nowhere" : new URLSearchParams(location.search).get("edits") === "local" && !refused ? "browser" : "address";
    const showEdits = terrain.wooded ? attachEditsPanel(fxRoot, () => { resetEdits(); }) : () => undefined;
    showEdits(edits.list().length, place, refused);
    if (refused) {console.warn(`Stillpine: the changes to the forest were not replayed, because ${refused}.`);}
    // The address keeps a log that was refused until something new is changed or reset.
    const keepEdits = (): void =>
    {
        const kept = keeper.write(asked(), edits.list());
        ({ place } = kept);
        refused = undefined;
        history.replaceState(history.state, "", addressOf(kept.search));
        showEdits(edits.list().length, place);
        showStatus();
        redraw();
    };
    // Breaks and blows come in bursts, and browsers limit how often an address may change.
    let keeping: number | undefined;
    const keepSoon = (): void =>
    {
        keeping ??= window.setTimeout(() =>
        {
            keeping = undefined;
            keepEdits();
        }, 500);
    };
    impacts?.onRecord(keepSoon);
    felling?.onRecord(keepSoon);
    // Its notches must be on show.
    const axeOut = (): boolean => shown() && fx.option("felling") === "on";
    const axe = physics && !race && active.includes(axeLayer) ? createAxe(physics, edits, { sound: sound.axe, record: keepSoon }) : undefined;
    const resetEdits = (): void =>
    {
        edits.reset();
        keepEdits();
    };
    const backendLabel = backendName(view.backend);
    const canRecover = () => !!race || roams(kind) && !!driving?.occupied();
    /** Starts the next run, from the results or, given up, from anywhere in one. */
    const raceAgain = (start: () => boolean): void =>
    {
        if (!start()) {return;}
        controls.release();
        toRace();
    };
    const reset = (road = false) =>
    {
        if (race)
        {
            if (road) {raceAgain(race.restart);}
            return;
        }
        if (canRecover()) {controls.release();}
        for (const startOver of context.resets) {startOver();}
        if (driving?.occupied()) {driving.right(road);}
        else
        {
            // A fresh scene, unlike a rain that stops, is as wet and as white as its weather keeps it.
            const start = scene ? opening : startPose(terrain, settings.start);
            changing.update(start.x, start.z, clock);
            wetness.settle(weather.soaking());
            snowDepth.settle(falling());
            free(start);
        }
    };
    const vehicleName = kind === "offroad" ? "4×4" : kind === "quad" ? "quad bike" : kind ?? "";
    const abilities = { vehicle: driving && vehicleName, astride: kind === "quad", offroad: roams(kind), map: !!worldMap, hud: !!hud, axe: !!axe && axeOut(), race: !!race };
    const keyPrompts = attachKeyPrompts(keysRoot, abilities);
    const showStatus = (): void => { status.textContent = [backendLabel, change.waiting() && preparing, sound.muted() && "Muted", refused && `Changes not replayed: ${refused}`].filter(Boolean).join(" · "); };
    const controls = attachControls(canvas, reset, () =>
    {
        sound.setMuted(!sound.muted());
        showStatus();
    }, key =>
    {
        if (key === "Escape")
        {
            openMenu();
            return;
        }
        if (key === "KeyH")
        {
            if (!hud) {return;}
            settings.hud = nextMode(settings.hud);
            keepAddress();
            return;
        }
        if (key === "KeyK")
        {
            keyPrompts.toggle();
            return;
        }
        if (race)
        {
            if (key === "KeyV") {raceView = nextView(raceView);}
            if (key === "KeyN") {openRaceMap();}
            return;
        }
        if (!driving) {return;}
        if (key === "KeyV")
        {
            if (driving.occupied()) {driving.switchCamera();}
            return;
        }
        if (key === "KeyN")
        {
            if (!worldMap || !driving.occupied()) {return;}
            controls.release();
            worldMap.toggle(driving.frame());
            return;
        }
        if (driving.occupied())
        {
            const exit = driving.leave();
            if (exit)
            {
                if (roams(kind)) {controls.release();}
                free(exit);
            }
        }
        else if (driving.enter(mode === "route" ? pose : walker.pose())) {mode = "free";}
    }, canRecover);

    const openRaceMap = (): void =>
    {
        if (!race || !worldMap) {return;}
        controls.release();
        worldMap.prepare();
        worldMap.toggle(race.pose().sled);
    };
    // Behind the menu the picture stands still, so it is only drawn for a moment after a change.
    let drawUntil = 0;
    const redraw = (): void => { drawUntil = performance.now() / 1000 + 0.3; };
    window.addEventListener("resize", redraw);
    const setLight = (name: DaylightName): void =>
    {
        if (!Object.hasOwn(daylights, name)) {throw new Error(`No light called "${name}".`);}
        settings.light = name;
        conditions.choose(name);
        change.follow();
        redraw();
        menu.refresh();
        keepAddress();
    };
    const setPrecipitation = (kind: Precipitation["kind"], intensity = settings.precipitation.intensity): void =>
    {
        if (!precipitationKinds.includes(kind)) {throw new Error(`No precipitation called "${kind}".`);}
        settings.precipitation = { kind, intensity: toIntensity(intensity) };
        change.follow();
        weather.choose(settings.precipitation);
        redraw();
        menu.refresh();
        keepAddress();
    };
    let worn: LookName | undefined;
    const wear = (): void =>
    {
        if (worn === settings.look) {return;}
        worn = settings.look;
        // Whatever was drawn or measured in the fallback typeface is drawn again.
        void wearLook(page, worn).then(() =>
        {
            redraw();
            menu.refresh();
        });
    };
    const change = createQualityChange(quality, {
        views: view.views,
        pause: () => new Promise(resolve => { setTimeout(resolve, 50); }),
        changed: () =>
        {
            settingsPanel.say(change.waiting() ? preparing : "");
            showStatus();
            redraw();
            menu.refresh();
            keepAddress();
        },
    });
    const setQuality = (level: Quality): Promise<void> =>
    {
        if (!qualities.includes(level)) {throw new Error(`No quality called "${level}".`);}
        return change.change(settled => { settled.choose(level); });
    };
    const setPuddles = (on: boolean): Promise<void> => change.change(settled => { settled.setPuddles(on); });
    /** The first frame after some changes holds the page while its shaders compile, so this says so before it. Resolves once that frame is drawn. */
    const busyWith = (text: string, change: () => void): Promise<void> => new Promise(resolve =>
    {
        settingsPanel.say(text);
        setTimeout(() =>
        {
            change();
            const others = onDrawn;
            onDrawn = () =>
            {
                others?.();
                settingsPanel.say("");
                resolve();
            };
        }, 50);
    });
    const lensNow = (): Lens => cameraLens(driving?.frame());
    const settingsPanel = createSettingsPanel(settings, {
        offroad: !!driving && roams(kind),
        hud: !!hud,
        map: !settings.off.includes("map"),
        lens: lensNow,
        hudInView: () =>
        {
            return !!hud && !!driving?.occupied();
        },
        apply: () =>
        {
            palette.set(settings.forest);
            change.follow();
            weather.choose(settings.precipitation);
            sound.update();
            view.setResolution(settings.pixels);
            wear();
            redraw();
            keepAddress();
        },
        weather: {
            own: readSettings(scene ? `?${scene.search}` : ""),
            setLight: name =>
            {
                settings.light = name;
                return busyWith("Changing the light…", () => { setLight(settings.light); });
            },
        },
        quality: () => change.chosen().level(),
        setQuality,
        puddles: { shown: () => change.chosen().puddles.shown(), available: () => change.chosen().puddles.available() },
        setPuddles: on => { void setPuddles(on); },
        undergrowth: { shown: () => change.chosen().undergrowth.shown(), available: () => change.chosen().undergrowth.available() },
        setUndergrowth: amount => change.change(settled => { settled.setUndergrowth(amount); }),
        forestFloor: terrain.wooded ? { shown: () => change.chosen().forestFloor(), set: floor => change.change(settled => { settled.setForestFloor(floor); }) } : undefined,
        resetQuality: () => { void change.change(settled => { settled.reset(); }); },
        muted: sound.muted,
        setMuted: next =>
        {
            sound.setMuted(next);
            showStatus();
        },
    });
    const you = (): Pose => mode === "race" ? current().pose : mode === "route" ? pose : walker.pose();
    const mapPanel = worldMap && (driving ?? race) ? createMapPanel(terrain, worldMap.painter, () =>
    {
        const vehicle = driving?.frame();
        return { look: looks[settings.look], you: vehicle?.occupied ? vehicle : you(), parked: vehicle?.occupied ? undefined : vehicle };
    }, () =>
    {
        worldMap.prepare();
        worldMap.toggle(driving?.frame() ?? you());
    }) : undefined;
    const scenePanel = createScenePanel(scene?.id);
    const entries: MenuEntry[] = [
        { id: "continue", title: "Continue", act: () => { menu.close(); } },
        { id: "scenes", title: "Scenes", panel: scenePanel.panel, show: scenePanel.show },
        ...mapPanel ? [{ id: "map", title: "Map", panel: mapPanel.panel, show: mapPanel.draw }] : [],
        { id: "settings", title: "Settings", panel: settingsPanel.panel, show: settingsPanel.refresh },
        { id: "controls", title: "Controls", panel: controlsPanel(abilities) },
        { id: "credits", title: "Credits", panel: creditsPanel() },
    ];
    // Whether the mouse was looking around, so closing the menu captures it again.
    let looking = false;
    let resumeLooking = false;
    const menu = createMenu(menuRoot, entries, "scenes", {
        opened: () =>
        {
            resumeLooking = looking;
            if (document.pointerLockElement) {document.exitPointerLock();}
            controls.release();
            sound.hold(true);
            page.classList.add("paused");
            // The dialog returns the focus here, so the keys go back to walking and driving.
            canvas.focus({ preventScroll: true });
        },
        closed: () =>
        {
            sound.hold(false);
            page.classList.remove("paused");
            if (resumeLooking) {void recapture(canvas);}
        },
    });
    fx.onChange(() =>
    {
        redraw();
        menu.refresh();
    });
    const openMenu = (): void => { menu.open(); };
    menuButton.addEventListener("click", openMenu);
    if (isPosed(asked(), settings)) {showOnMove(menuButton);}
    document.addEventListener("pointerlockchange", () =>
    {
        const locked = document.pointerLockElement === canvas;
        menuButton.classList.toggle("hidden", locked);
        // The browser keeps the Escape that releases the mouse to itself. Switching windows and the
        // full map release it too, and must not open the menu.
        if (!locked && looking && document.hasFocus() && !worldMap?.isOpen()) {openMenu();}
        looking = locked;
    });
    wear();

    const raceFrame = (): LayerFrame["race"] =>
    {
        if (!race) {return undefined;}
        const { team, phase, attempt, clock: gone } = race.state();
        // From anywhere else the driver shows, too.
        return { pose: race.pose(), team, attempt, clock: gone, ready: phase !== "ready", view: mode === "race" ? raceView : "chase", wanted: course?.junctions[team.heard.junction]?.call };
    };
    /** Poses everything for the next frame, `step` seconds after the last. */
    const placeFrame = (step = 0): void =>
    {
        const held = paused || menu.isOpen();
        const vehicle = driving?.frame();
        const near = !!driving && !vehicle?.occupied && driving.nearby(mode === "route" ? pose : walker.pose());
        if (vehicle)
        {
            sound.vehicle(vehicle, held, { rain: weather.rain(), wipers: context.glass?.().wiper.speed ?? 0 });
            if (vehicle.occupied || near) {worldMap?.prepare();}
        }
        const lens = cameraLens(vehicle);
        view.setFieldOfView(settings[lens]);
        raceEye = seeRace(held ? 0 : step);
        const { eye: [x, y, z], roll, look } = current(vehicle);
        stream.update(x, z, fx.band("undergrowth").far ?? 22);
        view.camera.position.set(x, y, z);
        view.camera.rotation.set(look.pitch, look.yaw, roll, "YXZ");
        const frame: LayerFrame = { eye: [x, y, z], time: clock, vehicle, impacts: impacts?.frame(), felling: felling?.frame(), axe: axe?.frame(), race: raceFrame() };
        for (const { speed, radius } of frame.impacts?.snaps ?? []) {sound.crack(speed, radius);}
        if (frame.felling) {sound.felling(frame.felling, held);}
        // The vehicle's place, so both of its cameras see the same weather.
        const here = vehicle?.occupied ? vehicle : { x, z };
        changing.update(here.x, here.z, clock);
        snowCover.update();
        surfaces.update();
        for (const update of updates) {update(frame);}
        water.update(frame, step);
        if (race) {racePanel?.update({ state: race.state(), hud: settings.hud !== "off" });}
        // The race's own panel shows its keys.
        const scripted = mode === "race" || mode === "route" || !!vehicle?.scripted;
        hud?.update({ vehicle, step, paused: held, scripted });
        keyPrompts.update({ near, driving: !!vehicle?.occupied, scripted, mode: hud ? settings.hud : "off", step });
    };

    const check = createPageCheck({
        load: async () => (await import("./smoke-check.ts")).smokeCheck,
        hold: () =>
        {
            checking = true;
            view.loop(null);
            sound.hold(true);
            status.textContent = "Checking the page. Reload to walk on.";
        },
        refusal: () => wrongPlace(location) ?? (document.hidden ? "The tab must be visible: a hidden one draws no frames." : undefined),
        limit: 60,
        alone: lockTab,
    });
    const handle: CheckHandle = {
        canvas,
        check,
        stream: stream.stats,
        lake: water.state,
        memory: view.memory,
        backend: view.backend,
        seed: terrain.seed,
        world,
        start: settings.start,
        layers: active.map(layer => layer.name),
        frames: 0,
        loadMs: 0,
        scans: scans?.stats,
        drawCalls: view.drawCalls,
        caughtUp: view.caughtUp,
        draw: () => { placeFrame(); view.draw(); },
        pose: () =>
        {
            const { pose: here, eye } = current();
            return { ...here, y: eye[1], mode: driving?.occupied() ? "drive" : mode };
        },
        camera: () =>
        {
            const { position, rotation } = view.camera;
            return { position: [position.x, position.y, position.z], pitch: rotation.x, yaw: rotation.y, roll: rotation.z, fov: view.camera.fov };
        },
        walker: walkerName,
        drawing: () => (halted || checking ? "halt" : drawMode(awaySince, performance.now() / 1000, settings.rest ? stillSince : undefined)),
        views: viewsIn(world.name),
        view: name =>
        {
            if (!isViewName(name)) {throw new Error(`No view called "${String(name)}".`);}
            free(views[name]);
        },
        place: free,
        reset,
        driveDuration,
        vehicle: driving?.state,
        hud: hud && { state: hud.state, resetCounts: hud.resetCounts },
        keyPrompts: keyPrompts.state,
        menu: menu.state,
        course: course && { length: course.length, from: course.from, to: course.to, junctions: course.junctions, signs: course.signs, splits: course.splits, at: course.at },
        race: race && {
            gates: race.gates,
            begin: () =>
            {
                const attempt = race.state().attempt;
                raceAgain(race.begin);
                return race.state().attempt > attempt;
            },
            restart: () => { raceAgain(race.restart); },
            state: () => ({ ...race.state(), view: raceView, caption: racePanel?.caption() ?? null }),
            view: next => { raceView = next; },
            huskies: () => ({ strands: context.huskies?.strands ?? 0 }),
            step: seconds =>
            {
                if (!paused || !Number.isFinite(seconds) || seconds <= 0 || seconds > 360) {return;}
                race.advance(seconds, { kick: false, mat: false, brake: false, calls: [] }, stepped);
                clock += seconds;
                raceCamera?.cut();
                placeFrame();
            },
        },
        map: worldMap?.state,
        drive: driving ? (seconds = 0) =>
        {
            mode = "free";
            clock = Math.min(driveDuration, Math.max(0, seconds));
            driving.drive(clock);
        } : undefined,
        route: (seconds = 0, way = "down") => { driving?.park(); mode = "route"; direction = way; clock = seconds; },
        routeDuration,
        time: () => clock,
        setTime: seconds => { clock = seconds; },
        pause: () => { paused = true; },
        play: () => { paused = false; },
        gpuTime: async frames =>
        {
            timing = true;
            await view.gpuTime();
            const times: number[] = [];
            for (let i = 0; i < frames; i++)
            {
                handle.draw();
                times.push(await view.gpuTime() ?? Number.NaN);
            }
            timing = false;
            if (times.some(Number.isNaN)) {return undefined;}
            times.sort((a, b) => a - b);
            const at = (q: number): number => times[Math.min(times.length - 1, Math.floor(q * times.length))] ?? Number.NaN;
            return { backend: view.backend, width: canvas.width, height: canvas.height, frames, medianMs: at(0.5), p95Ms: at(0.95) };
        },
        light: () => conditions.current().name,
        setLight,
        precipitation: weather.current,
        setPrecipitation,
        vista: context.vista,
        quality: quality.level,
        setQuality,
        setPuddles,
        weather: changing.state,
        setWeather: state =>
        {
            changing.hold(state);
            redraw();
        },
        wetness: surfaces.level,
        setWetness: level =>
        {
            wetness.hold(level === undefined ? undefined : toWetness(level));
            redraw();
        },
        snowCover: snowCover.level,
        setSnowCover: level =>
        {
            snowDepth.hold(level === undefined ? undefined : toSnowDepth(level));
            redraw();
        },
        fx: fx.state,
        edits: () => ({ version: placementVersion, changes: edits.list(), code: encodeEdits(terrain.seed, edits.list()), place, refused }),
        impacts: impacts?.state,
        felling: felling?.state,
        axe: axe?.state,
        swing: axe?.swing,
        chips: context.chips,
        plants: context.plants,
        spray: context.spray,
        powder: context.powder,
        glass: context.glass,
        vehicleSnow: context.vehicleSnow,
        vehicleDirt: context.vehicleDirt,
        tracks: context.tracks,
        applyEdit: request =>
        {
            if (!terrain.wooded) {throw new Error("Only the forest keeps changes.");}
            const edit = edits.apply(request);
            keepEdits();
            return edit;
        },
        resetEdits,
        editTargets: (x, z, reach = 5) => edits.near(x, z, reach),
        forestColour: () => ({ ...settings.forest }),
        setForestColour: settingsPanel.setForestColour,
        setFx: changes =>
        {
            const pairs = typeof changes === "string" ? changes.split(",").filter(Boolean).map(pair => pair.split(":")) : Object.entries(changes);
            let reload = false;
            change.drop();
            for (const [name = "", option = ""] of pairs)
            {
                if (name === "preset") {reload = fx.setPreset(presetName(option)) || reload;}
                else {reload = fx.set(name, option) || reload;}
            }
            if (reload) {location.replace(fxAddress());}
            return reload ? "reload" : "live";
        },
        measure: (seconds, way = "down") => new Promise(resolve =>
        {
            handle.route(0, way);
            paused = false;
            frameTimes = [];
            setTimeout(() =>
            {
                const times = frameTimes ?? [];
                frameTimes = undefined;
                resolve({ backend: view.backend, width: canvas.width, height: canvas.height, ...frameStats(times) });
            }, seconds * 1000);
        }),
    };
    if (loaded && physics) {handle.physics = physicsCheck(physics, terrain, loaded.loadMs, waitMs);}
    // Unless the address says otherwise, a driving scene starts at the wheel.
    if (station || atStart && scene.seated) {driving?.enter(driving.frame(), true);}
    if (query.has("drive")) {handle.drive?.(settings.time);}
    if (firstLake && lakeLoading) {await water.start(opening, firstLake, lakeLoading);}
    window.stillpine = handle;
    console.info(`Stillpine: drawing with ${view.backend}${request === "webgl" ? " (forced)" : ""}, seed ${String(terrain.seed)}.`);

    // Whether to draw a frame at `seconds`, given how the page draws now; stops the loop once halted.
    let drawing: DrawMode = "full";
    const frameWanted = (seconds: number): boolean =>
    {
        drawing = drawMode(awaySince, seconds, settings.rest ? stillSince : undefined);
        if (drawing !== "halt") {return frameDue(drawing, last, seconds, settings.fps);}
        halted = true;
        last = undefined;
        view.loop(null);
        return false;
    };
    // Walks by the keys and mouse for `step` seconds; true if neither the body nor the view moved.
    const walkFreely = (step: number): boolean =>
    {
        const look = controls.takeLook();
        const before = walker.pose();
        walker.move(look, controls.walk(), step);
        const after = walker.pose();
        const previousPhase = bob.phase;
        bob = stepBob(bob, Math.hypot(after.x - before.x, after.z - before.z), walker.grounded(), step);
        if (Math.floor(bob.phase) > Math.floor(previousPhase))
        {
            sound.land(after, bob);
            const foot = footfall(after, { x: after.x - before.x, z: after.z - before.z }, Math.floor(bob.phase));
            for (const each of context.footfalls) {each(foot);}
        }
        head = stepHead(head, bob, { eyeY: walker.eye()[1], yaw: after.yaw, dx: after.x - before.x, dz: after.z - before.z }, settings.walk, step);
        return look.yaw === 0 && look.pitch === 0 && samePose(before, after);
    };
    // The race takes its own keys and leaves the walker and the physics world alone.
    const runRace = (step: number): void =>
    {
        const presses = controls.takePresses();
        controls.takeLook();
        stillSince = undefined;
        if (!race || paused) {return;}
        if (presses.has("Enter"))
        {
            raceAgain(race.begin);
            return;
        }
        const { throttle, brake, handbrake } = controls.drive();
        const pressed = (...keys: string[]): boolean => keys.some(key => presses.has(key));
        const calls: ("left" | "right")[] = [];
        if (pressed("KeyA", "ArrowLeft")) {calls.push("left");}
        if (pressed("KeyD", "ArrowRight")) {calls.push("right");}
        race.advance(step, {
            calls,
            kick: throttle > 0 || pressed("KeyW", "ArrowUp"),
            mat: brake > 0 || pressed("KeyS", "ArrowDown"),
            brake: handbrake || pressed("Space"),
        }, stepped);
    };
    const move = (step: number, seconds: number): void =>
    {
        const activity = controls.takeActivity();
        const button = controls.takeSwing();
        if (axe && (mode !== "free" || driving?.occupied() || !axeOut())) {axe.putAway();}
        if (!paused)
        {
            clock += step;
            wetness.advance(step, weather.soaking());
            snowDepth.advance(step, falling());
        }
        if (mode === "race")
        {
            runRace(step);
            return;
        }
        if (driving?.occupied())
        {
            controls.takeLook();
            stillSince = undefined;
            if (!paused) {driving.advance(step, controls.drive());}
            return;
        }
        if (!paused) {physics?.advance(step);}
        if (activity && mode === "route") {free(pose);}
        if (mode === "route") {pose = routePose(terrain, clock, direction);}
        const still = mode === "free" && walkFreely(step);
        if (axe && mode === "free" && !paused && axeOut())
        {
            if (button.pressed) {axe.swing();}
            const { eye, look } = current();
            axe.advance(step, { eye, ...look }, button.held);
        }
        stillSince = still && !axe?.frame() && !felling?.state().falling ? stillSince ?? seconds : undefined;
    };
    // Only the picture this page opened with: one laid over it later belongs to the next scene.
    const picture = pageCover();
    let uncovered = !picture;
    /** When the shaders of the first frame were ready. */
    let ready: number | undefined;
    let uncovering = false;
    // New shaders hold the page until they are ready. So the picture stays for those of the first
    // frame, then until the plants are in place, though no more than three seconds on a slow machine,
    // and then for the plants' shaders. Otherwise the game would freeze just as the player sets off.
    const uncover = (): void =>
    {
        if (handle.frames === 1) {void view.caughtUp().then(() => { ready = performance.now(); }).catch(fail);}
        if (uncovering || ready === undefined) {return;}
        const waiting = handle.frames <= 2 || !!context.plants?.().waiting;
        if (waiting && performance.now() - ready <= 3000) {return;}
        uncovering = true;
        void view.caughtUp().then(() =>
        {
            uncovered = true;
            if (pageCover() === picture) {uncoverPage();}
        }).catch(fail);
    };
    const frame = (seconds: number): void =>
    {
        if (timing || checking || !frameWanted(seconds)) {return;}
        const delta = last === undefined ? 0 : seconds - last;
        last = seconds;
        if (delta > 0) {frameTimes?.push(delta * 1000);}
        // The game waits behind the menu and the full map, and nothing under the full map shows.
        const covered = !!worldMap?.isOpen();
        const waiting = covered || menu.isOpen();
        if (waiting)
        {
            controls.release();
            controls.takeLook();
            if (driving) {sound.vehicle(driving.frame(), true);}
            // Someone may be waiting for a frame that a long compile has held up.
            if (covered || seconds > drawUntil && !onDrawn) {return;}
        }
        // Nor does anything happen under a scene's picture.
        const step = waiting || !uncovered ? 0 : Math.min(delta, 0.1);
        if (!uncovered)
        {
            controls.release();
            controls.takeLook();
            controls.takeSwing();
        }
        else if (!waiting) {move(step, seconds);}
        // Frames that are slow on purpose, or because shaders are being made, say nothing about the resolution.
        const telling = drawing === "full" && !waiting && uncovered && !change.waiting() && delta > 0 && (settings.fps ?? fastEnough) >= fastEnough;
        view.pace(telling ? delta * 1000 : null);
        placeFrame(step);
        view.draw(!!race && !uncovered && handle.frames === 0);
        if (handle.frames === 0) {handle.loadMs = Math.round(performance.now());}
        handle.frames += 1;
        if (!uncovered) {uncover();}
        onDrawn?.();
        onDrawn = undefined;
    };
    const tick = (seconds: number): void =>
    {
        try {frame(seconds);}
        catch (error)
        {
            if (uncovered) {throw error;}
            view.loop(null);
            fail(error);
        }
    };
    view.loop(tick);
    // A run waits behind the menu when the player looks away, or it would go on without them.
    const holdRace = (): void =>
    {
        const phase = race?.state().phase;
        if (mode === "race" && (phase === "countdown" || phase === "running" || phase === "run-out") && !worldMap?.isOpen()) {openMenu();}
    };
    document.addEventListener("visibilitychange", () => { if (document.hidden) {holdRace();} });
    if (settings.idle)
    {
        watchAttention(away =>
        {
            if (away)
            {
                holdRace();
                awaySince ??= performance.now() / 1000;
                return;
            }
            awaySince = undefined;
            if (halted && !checking)
            {
                halted = false;
                view.loop(tick);
            }
        });
    }
    showStatus();
    menuButton.hidden = false;
    status.classList.add("backend");
}
catch (error)
{
    fail(error);
}

/** A preset's name, or none for the defaults; anything else throws, so a check cannot misspell one. */
function presetName(name: string): Preset | undefined
{
    if (name === "" || name === "defaults") {return undefined;}
    const preset = presetNames.find(known => known === name);
    if (!preset) {throw new Error(`No preset called "${name}".`);}
    return preset;
}

function samePose(a: Pose, b: Pose): boolean
{
    return a.x === b.x && a.z === b.z && a.yaw === b.yaw && a.pitch === b.pitch;
}

function physicsCheck(physics: ForestPhysics, terrain: Terrain, loadMs: number, waitMs: number): PhysicsCheck
{
    const probes: Probe[] = [];
    return {
        loadMs: Math.round(loadMs),
        waitMs: Math.round(waitMs),
        buildMs: Math.round(physics.buildMs),
        bodies: physics.bodies,
        solids: physics.solids,
        steps: physics.steps,
        stepTime: () =>
        {
            const times = physics.stepTimes().sort((a, b) => a - b);
            const at = (q: number): number => times[Math.min(times.length - 1, Math.floor(q * times.length))] ?? Number.NaN;
            return { steps: times.length, medianMs: at(0.5), p95Ms: at(0.95), worstMs: times.at(-1) ?? Number.NaN };
        },
        drop: (x, z, lift) => probes.push(physics.drop(x, z, lift)) - 1,
        probe: index =>
        {
            const probe = probes[index];
            if (!probe) {return undefined;}
            const position = probe.position();
            return { position, ground: terrain.height(position[0], position[2]), resting: probe.resting() };
        },
    };
}
