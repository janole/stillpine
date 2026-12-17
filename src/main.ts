import type { Backend } from "./backend.ts";
import { requestedBackend, startFailureMessage } from "./backend.ts";
import { attachControls } from "./controls.ts";
import { floorLayer } from "./floor.ts";
import { groundLayer } from "./ground.ts";
import { loadJolt, sampleGround } from "./jolt.ts";
import { lakeLayer } from "./lake.ts";
import type { Layer, LayerUpdate } from "./layer.ts";
import { activeLayers } from "./layer.ts";
import { lightLayer } from "./light.ts";
import type { Physics, Probe } from "./physics.ts";
import { createPhysics } from "./physics.ts";
import { probesLayer } from "./probes.ts";
import { startView } from "./renderer.ts";
import { roadLayer } from "./road.ts";
import type { RouteDirection, ViewName } from "./route.ts";
import { isViewName, namedViews, routeDuration, routePose, startPose, viewNames } from "./route.ts";
import { readSettings } from "./settings.ts";
import type { Solid } from "./solids.ts";
import type { Terrain } from "./terrain.ts";
import { createTerrain } from "./terrain.ts";
import { lakeSightlines, placeTrees } from "./tree-placement.ts";
import { treesLayer } from "./trees.ts";
import type { Pose, Trunk } from "./walker.ts";
import { eyePosition, stepPose, turnPose } from "./walker.ts";

// Starts the renderer, builds the scene from one seeded terrain, and runs the frame loop that
// moves the camera either from the keys and mouse or along the scripted walk. Every feature is a
// layer listed in `layers` below, the one place to swap an implementation; `?off=` leaves layers
// out and `?on=` adds opt-in ones. `window.stillpine` exposes the backend, the
// camera pose, the views, the route, the scene clock and frame timing for the checks in tools/;
// nothing else reads it. The walker collides with the trunks only while the trees are drawn.
// Jolt loads and a worker samples its ground alongside the renderer and the layers; the world is
// built from the colliders the layers added and steps at its fixed rate on the scene clock. A page
// whose physics fails still draws.

/** Frame-time statistics over a scripted walk. */
interface FrameStats
{
    backend: Backend;
    /** Drawing-buffer size in device pixels. */
    width: number;
    height: number;
    frames: number;
    medianMs: number;
    p95Ms: number;
    worstMs: number;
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

/** What the checks in tools/ may touch. */
interface CheckHandle
{
    canvas: HTMLCanvasElement;
    backend: Backend;
    seed: number;
    layers: string[];
    /** Frames drawn by the loop so far. */
    frames: number;
    /** Milliseconds from navigation start to the first drawn frame. */
    loadMs: number;
    /** Draws one frame now, so a check can read the canvas back in the same task. */
    draw: () => void;
    /** The camera's pose and eye position, and whether it follows the route. */
    pose: () => Pose & { y: number; mode: "free" | "route" };
    views: readonly ViewName[];
    /** Stands at a named view, under free control. */
    view: (name: ViewName) => void;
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
}

/** The scene's features, in the order they are built. */
const layers: readonly Layer[] = [lightLayer, groundLayer, floorLayer, roadLayer, treesLayer, lakeLayer, probesLayer];

declare global
{
    interface Window
    {
        stillpine?: CheckHandle;
    }
}

const canvas = document.querySelector("canvas");
const status = document.querySelector("#status");
const help = document.querySelector("#help");
if (!canvas || !status || !help) {throw new Error("Stillpine needs its <canvas>, #status and #help in the page.");}

const request = requestedBackend(location.search);
const settings = readSettings(location.search);
const physicsStart = performance.now();
const joltLoading = loadJolt();
const physicsLoading = Promise.all([joltLoading, sampleGround(settings.seed)]).then(
    ([jolt, ground]) => ({ jolt, ground, loadMs: performance.now() - physicsStart }),
    (error: unknown) =>
    {
        console.error("Stillpine: physics did not start.", error);
        return undefined;
    },
);

try
{
    const view = await startView(canvas, request, { timing: settings.gpuTiming, pixelRatio: settings.pixelRatio });
    const terrain = createTerrain(settings.seed);
    const views = namedViews(terrain);
    const keepClear = Object.values(views).map(pose => ({ x: pose.x, z: pose.z, radius: 2.5 }));
    const trees = placeTrees(terrain, keepClear, lakeSightlines(terrain));
    const active = activeLayers(layers, settings);
    // A WebGL start never yields, so Jolt would only compile once the layers are built; start it first.
    await joltLoading.catch(() => undefined);
    const solids: Solid[] = [];
    const context = { scene: view.scene, camera: view.camera, setLook: view.setLook, terrain, views, trees, settings, solids };
    const trunks: Trunk[] = active.includes(treesLayer) ? trees.map(tree => ({ x: tree.x, z: tree.z, radius: tree.radius * 1.15 })) : [];
    const updates = active.map(layer => layer.add(context)).filter((update): update is LayerUpdate => update !== undefined);
    const waiting = performance.now();
    const loaded = await physicsLoading;
    const waitMs = performance.now() - waiting;
    const physics = loaded ? createPhysics(loaded.jolt, terrain, solids, loaded.ground) : undefined;

    let mode: "free" | "route" = settings.route ? "route" : "free";
    let direction: RouteDirection = settings.route ?? "down";
    let pose: Pose = settings.view ? views[settings.view] : startPose(terrain);
    let clock = settings.time;
    let paused = settings.paused;
    let last: number | undefined;
    let frameTimes: number[] | undefined;
    // While the GPU is timed, only the timed frames are drawn.
    let timing = false;

    const controls = attachControls(canvas, () => { mode = "free"; pose = startPose(terrain); });
    document.addEventListener("pointerlockchange", () => { help.classList.toggle("hidden", document.pointerLockElement === canvas); });

    const placeCamera = (): void =>
    {
        const [x, y, z] = eyePosition(terrain, pose);
        view.camera.position.set(x, y, z);
        view.camera.rotation.set(pose.pitch, pose.yaw, 0, "YXZ");
        for (const update of updates) {update({ eye: [x, y, z], time: clock });}
    };

    const handle: CheckHandle = {
        canvas,
        backend: view.backend,
        seed: terrain.seed,
        layers: active.map(layer => layer.name),
        frames: 0,
        loadMs: 0,
        draw: () => { placeCamera(); view.draw(); },
        pose: () => ({ ...pose, y: eyePosition(terrain, pose)[1], mode }),
        views: viewNames,
        view: name =>
        {
            if (!isViewName(name)) {throw new Error(`No view called "${String(name)}".`);}
            mode = "free";
            pose = views[name];
        },
        reset: () => { mode = "free"; pose = startPose(terrain); },
        route: (seconds = 0, way = "down") => { mode = "route"; direction = way; clock = seconds; },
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
        measure: (seconds, way = "down") => new Promise(resolve =>
        {
            mode = "route";
            direction = way;
            clock = 0;
            paused = false;
            frameTimes = [];
            setTimeout(() =>
            {
                const times = [...(frameTimes ?? [])].sort((a, b) => a - b);
                frameTimes = undefined;
                const at = (q: number): number => times[Math.min(times.length - 1, Math.floor(q * times.length))] ?? Number.NaN;
                resolve({ backend: view.backend, width: canvas.width, height: canvas.height, frames: times.length, medianMs: at(0.5), p95Ms: at(0.95), worstMs: times.at(-1) ?? Number.NaN });
            }, seconds * 1000);
        }),
    };
    if (loaded && physics) {handle.physics = physicsCheck(physics, terrain, loaded.loadMs, waitMs);}
    window.stillpine = handle;
    console.info(`Stillpine: drawing with ${view.backend}${request === "webgl" ? " (forced)" : ""}, seed ${String(terrain.seed)}.`);

    view.loop(seconds =>
    {
        if (timing) {return;}
        const delta = last === undefined ? 0 : seconds - last;
        last = seconds;
        if (delta > 0) {frameTimes?.push(delta * 1000);}
        const step = Math.min(delta, 0.1);
        if (!paused)
        {
            clock += step;
            physics?.advance(step);
        }

        if (controls.takeActivity()) {mode = "free";}
        const look = controls.takeLook();
        if (mode === "route") {pose = routePose(terrain, clock, direction);}
        else {pose = stepPose(terrain, turnPose(pose, look.yaw, look.pitch), controls.walk(), step, trunks);}

        placeCamera();
        view.draw();
        if (handle.frames === 0) {handle.loadMs = Math.round(performance.now());}
        handle.frames += 1;
    });
    status.textContent = view.backend === "webgpu" ? "WebGPU" : "WebGL 2";
    status.classList.add("backend");
}
catch (error)
{
    console.error(error);
    status.textContent = startFailureMessage(request, error);
    status.classList.add("failure");
}

function physicsCheck(physics: Physics, terrain: Terrain, loadMs: number, waitMs: number): PhysicsCheck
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
