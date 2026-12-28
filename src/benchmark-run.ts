import type { Backend } from "./backend.ts";
import { backendName } from "./backend.ts";
import type { CaseId, Measured, Viewport } from "./benchmark-suite.ts";
import { caseRequest, timedSeconds, warmUpSeconds } from "./benchmark-suite.ts";
import type { FrameTimes } from "./frame-stats.ts";

// Runs one case in the game that this page has loaded: waits for it, warms up, and has it time its
// walk with the same hook as `stillpine.measure()`. All the while it watches for anything that would
// make the numbers mean something else, and throws instead of returning them. An `Interruption` came
// from outside and waits for the player; any other error is the case's own.
// The page's parts come in through a host, so the Node tests can play them.

/** What the benchmark uses of `window.stillpine`. */
export interface BenchmarkGame
{
    canvas: { width: number; height: number };
    backend: Backend;
    frames: number;
    loadMs: number;
    drawCalls: () => number;
    pose: () => { mode: string };
    menu: () => { open: boolean };
    route: (seconds: number) => void;
    measure: (seconds: number) => Promise<FrameTimes>;
    caughtUp: () => Promise<void>;
    stream: () => { waiting: number };
}

/** The page around the game. */
export interface BenchmarkHost
{
    game: () => BenchmarkGame | undefined;
    /** Why the game could not start, once it says so. */
    failure: () => string | undefined;
    viewport: () => Viewport;
    now: () => number;
    sleep: (ms: number) => Promise<void>;
    /** Tells the player what goes on. Not called while the walk is timed. */
    phase: (text: string) => void;
}

/** Something from outside that spoiled a case, such as a turned phone. */
export class Interruption extends Error {}

/** Milliseconds the game may take to start and settle, and to go without a frame. */
const startLimit = 120_000;
const stallLimit = 10_000;
/** Milliseconds the forest around the start may take after that; the walk itself loads more of it. */
const streamLimit = 15_000;
const pollEvery = 250;
/** Milliseconds at the end of the walk that may be missing from the intervals. */
const missingAllowed = 1000;

const size = ({ width, height }: { width: number; height: number }): string => `${String(width)} × ${String(height)}`;

function sameViewport(a: Viewport, b: Viewport): boolean
{
    return a.width === b.width && a.height === b.height && a.ratio === b.ratio;
}

/** Throws once the game or the page is no longer as it was when this was called. */
function createWatch(game: BenchmarkGame, viewport: Viewport, host: BenchmarkHost): () => void
{
    const buffer = size(game.canvas);
    let { frames } = game;
    let seen = host.now();
    return () =>
    {
        if (!sameViewport(host.viewport(), viewport)) {throw new Interruption(`The page changed from ${size(viewport)} to ${size(host.viewport())}.`);}
        if (size(game.canvas) !== buffer) {throw new Error(`The drawing buffer changed from ${buffer} to ${size(game.canvas)}.`);}
        if (game.menu().open || game.pose().mode !== "route") {throw new Interruption("The walk was left.");}
        // A lost graphics device leaves the loop running without drawing anything.
        if (game.drawCalls() === 0) {throw new Error("The browser took the graphics device away.");}
        if (game.frames !== frames)
        {
            ({ frames } = game);
            seen = host.now();
        }
        else if (host.now() - seen > stallLimit) {throw new Error(`No frame was drawn for ${String(stallLimit / 1000)} s.`);}
    };
}

/** Waits for the game's first frames and shaders. */
async function startGame(host: BenchmarkHost): Promise<{ game: BenchmarkGame; readyAt: number }>
{
    const end = host.now() + startLimit;
    const until = async (test: () => boolean): Promise<void> =>
    {
        for (;;)
        {
            const failure = host.failure();
            if (failure !== undefined) {throw new Error(failure);}
            if (test()) {return;}
            if (host.now() > end) {throw new Error(`The game was not ready within ${String(startLimit / 1000)} s.`);}
            await host.sleep(pollEvery);
        }
    };
    await until(() => (host.game()?.frames ?? 0) >= 3);
    const game = host.game();
    if (!game) {throw new Error("The game went away.");}
    let readyAt: number | undefined;
    let fault: unknown;
    game.caughtUp().then(() => { readyAt = host.now(); }, (error: unknown) => { fault = error ?? new Error("The shaders did not get ready."); });
    await until(() => readyAt !== undefined || fault !== undefined);
    if (readyAt === undefined) {throw fault instanceof Error ? fault : new Error(String(fault));}
    return { game, readyAt };
}

/** Checks that the game draws what the case asks for. */
function checkRequest(id: CaseId, game: BenchmarkGame, viewport: Viewport): string[]
{
    const { backend, ratio } = caseRequest(id);
    if (backend === "webgl" && game.backend !== "webgl") {throw new Error(`Case ${id} asks for WebGL 2 but drew with ${backendName(game.backend)}.`);}
    const wanted = { width: Math.floor(viewport.width * ratio), height: Math.floor(viewport.height * ratio) };
    if (size(game.canvas) !== size(wanted)) {throw new Error(`The drawing buffer is ${size(game.canvas)}, not ${size(wanted)}.`);}
    return backend === "auto" && game.backend === "webgl" ? ["WebGPU was not available here, so this case fell back to WebGL 2."] : [];
}

/** Runs a case. `shared` is the viewport of the run's earlier cases, and `loadedAt` when the game began to load. */
export async function runCase(id: CaseId, shared: Viewport | undefined, loadedAt: number, host: BenchmarkHost): Promise<Omit<Measured, "refreshRate">>
{
    host.phase("Starting");
    const { game, readyAt } = await startGame(host);
    const viewport = host.viewport();
    if (shared && !sameViewport(viewport, shared)) {throw new Interruption(`The page is ${size(viewport)}, but this run began at ${size(shared)}. Turn or resize it back, or start a new run.`);}
    const notes = checkRequest(id, game, viewport);
    const watch = createWatch(game, viewport, host);
    const watchUntil = async (test: () => boolean): Promise<void> =>
    {
        for (;;)
        {
            watch();
            if (test()) {return;}
            await host.sleep(pollEvery);
        }
    };
    const streamEnd = host.now() + streamLimit;
    await watchUntil(() => game.stream().waiting === 0 || host.now() > streamEnd);
    if (game.stream().waiting > 0) {notes.push("The forest was still loading when the warm-up began.");}

    host.phase("Warming up");
    game.route(0);
    const warm = host.now() + warmUpSeconds * 1000;
    await watchUntil(() => host.now() >= warm);

    host.phase("Measuring");
    const began = host.now();
    let result: { frames: FrameTimes; endedAt: number } | undefined;
    void game.measure(timedSeconds).then(frames => { result = { frames, endedAt: host.now() }; });
    await watchUntil(() => result !== undefined);
    if (!result) {throw new Error("The walk was not timed.");}
    const { frames: { frames, elapsedMs, averageFps, medianMs, p95Ms, worstMs, over33, over50 }, endedAt } = result;
    if (frames < 2 || endedAt - began - elapsedMs > missingAllowed) {throw new Error(`The frames cover only ${(elapsedMs / 1000).toFixed(1)} of ${((endedAt - began) / 1000).toFixed(1)} s.`);}
    return {
        backend: game.backend,
        buffer: { width: game.canvas.width, height: game.canvas.height },
        viewport,
        frames: { frames, elapsedMs, averageFps, medianMs, p95Ms, worstMs, over33, over50 },
        startMs: game.loadMs - loadedAt,
        shaderMs: Math.max(0, readyAt - game.loadMs),
        notes,
    };
}
