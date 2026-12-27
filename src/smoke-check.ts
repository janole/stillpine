import type { CheckRun } from "./page-check.ts";

// The steps of the page's own smoke check, which `stillpine.check.start()` loads (page-check.ts). It
// opens the site in frames laid over the page, one after the other: on the default backend, at the
// cards, and with `?renderer=webgl`. Each frame is a fresh start whose errors are collected from
// the beginning, and removing it ends its drawing. tools/check-smoke.mjs asks the same in headless
// Chromium on GitHub, and alone covers a browser without WebGL and a real press of Enter, as a
// scripted one does not click a button.

const sizes = [{ width: 960, height: 540 }, { width: 640, height: 400 }] as const;
type Size = typeof sizes[number];
/** Seconds any single wait may take; a cold start with its shaders needs a few. */
const patience = 20;
/** Fewer colours than this is not a picture of the forest. */
const leastColours = 64;
/** One device pixel per point keeps the load small, and an unfocused frame must not stop drawing. */
const light = "dpr=1&idle=off";

type Page = Window & typeof globalThis;
type Handle = NonNullable<Window["stillpine"]>;

/** A fresh start of the site in a frame. */
interface Opened
{
    page: Page;
    /** Waits until `test` holds. Fails at the first error in the page, or when it takes too long. */
    until: (what: string, test: () => boolean) => Promise<void>;
    handle: () => Handle;
    resize: (size: Size) => void;
    /** Presses a key, or only one half of it. */
    key: (code: string, half?: "keydown" | "keyup") => void;
    /** Removes the frame, and fails if anything went wrong in it. */
    close: () => void;
}

/** The graphics card's name. The check says nothing useful, and takes every core, where the processor draws. */
function graphicsCard(): string
{
    const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    if (!name) {throw new Error("This browser has no WebGL 2.");}
    if (/swiftshader|llvmpipe|software/i.test(name)) {throw new Error(`This browser draws without a graphics card (${name}). Use a normal browser window.`);}
    return name;
}

function describe(value: unknown): string
{
    // Errors of a frame belong to its own realm, so `instanceof` misses them.
    return typeof value === "object" && value !== null && "message" in value ? String(value.message) : String(value);
}

/** Collects everything that goes wrong in a page, from before its first script. */
function collectErrors(page: Page): string[]
{
    const errors: string[] = [];
    page.addEventListener("error", event =>
    {
        const { target } = event;
        // Pictures and styles that fail to load report themselves without a message.
        errors.push(event instanceof page.ErrorEvent ? event.message : `could not load ${target instanceof page.Element ? target.outerHTML.slice(0, 200) : "a file"}`);
    }, true);
    page.addEventListener("unhandledrejection", event => { errors.push(describe(event.reason)); });
    const { console: log } = page;
    const print = log.error.bind(log);
    log.error = (...values: unknown[]): void =>
    {
        errors.push(values.map(describe).join(" "));
        print(...values);
    };
    return errors;
}

/** The files a page asked for and did not get, or got from another site. */
function strayRequests(page: Page): string[]
{
    const files = page.performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    return files.filter(({ name, responseStatus }) => responseStatus >= 400 || /^https?:/.test(name) && new URL(name).origin !== location.origin).map(({ name, responseStatus }) => `${name} (${String(responseStatus)})`);
}

async function open(run: CheckRun, query: string): Promise<Opened>
{
    const frame = document.createElement("iframe");
    const resize = ({ width, height }: Size): void => { Object.assign(frame.style, { width: `${String(width)}px`, height: `${String(height)}px` }); };
    Object.assign(frame.style, { position: "fixed", inset: "0 auto auto 0", border: "0", maxWidth: "none", zIndex: "1000" });
    resize(sizes[0]);
    frame.src = location.pathname + query;
    run.signal.addEventListener("abort", () => { frame.remove(); });
    let errors: string[] = [];
    const label = query || "the cards";
    const until = async (what: string, test: () => boolean): Promise<void> =>
    {
        const end = performance.now() + patience * 1000;
        for (;;)
        {
            if (run.signal.aborted) {throw new Error("The check is over.");}
            if (errors[0] !== undefined) {throw new Error(`${label}: ${errors[0]}`);}
            if (test()) {return;}
            if (document.hidden) {throw new Error("The tab must stay visible: a hidden one draws no frames.");}
            if (performance.now() > end) {throw new Error(`${label}: ${what} did not happen within ${String(patience)} s.`);}
            await new Promise(resolve => { setTimeout(resolve, 4); });
        }
    };
    document.body.append(frame);
    await until("opening the page", () => frame.contentWindow?.location.href !== "about:blank");
    const page = frame.contentWindow as Page | null;
    if (!page) {throw new Error(`${label}: the frame has no page.`);}
    errors = collectErrors(page);
    const [visit] = page.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    if (visit?.domContentLoadedEventStart) {throw new Error(`${label}: the page started before its errors could be collected. Start the check again.`);}
    return {
        page, until, resize,
        handle: () =>
        {
            if (!page.stillpine) {throw new Error(`${label}: the page has no window.stillpine.`);}
            return page.stillpine;
        },
        key: (code, half) =>
        {
            const init = { code, key: code.replace(/^Key/, ""), bubbles: true, cancelable: true };
            for (const type of half ? [half] : ["keydown", "keyup"]) {(page.document.activeElement ?? page.document.body).dispatchEvent(new page.KeyboardEvent(type, init));}
        },
        close: () =>
        {
            const fault = errors[0] ?? strayRequests(page).map(name => `stray request ${name}`)[0];
            frame.remove();
            if (fault !== undefined) {throw new Error(`${label}: ${fault}`);}
        },
    };
}

/** Draws a frame, reads it back in the same task, before the browser clears it, and counts its colours. */
function countColours({ canvas, draw }: Handle): number
{
    draw();
    const copy = new OffscreenCanvas(canvas.width, canvas.height);
    const context = copy.getContext("2d");
    if (!context) {throw new Error("No 2D canvas to read the picture with.");}
    context.drawImage(canvas, 0, 0);
    return new Set(new Uint32Array(context.getImageData(0, 0, copy.width, copy.height).data.buffer)).size;
}

/** Walks with W and returns with R, then poses the views and the route. Returns every pose, to compare between the backends. */
async function walk({ handle, key, until }: Opened, label: string): Promise<Record<string, string>>
{
    const stillpine = handle();
    stillpine.reset();
    const start = stillpine.pose();
    key("KeyW", "keydown");
    await until("walking ahead with W", () => stillpine.pose().z < start.z - 0.5);
    key("KeyW", "keyup");
    const moved = stillpine.pose();
    // The physics walker rides the road's camber, so it may drift a few millimetres sideways.
    if (moved.mode !== "free" || Math.abs(moved.x - start.x) > 0.01) {throw new Error(`${label}: W did not walk straight ahead (${JSON.stringify(moved)}).`);}
    key("KeyR");
    const back = JSON.stringify(stillpine.pose());
    if (back !== JSON.stringify(start)) {throw new Error(`${label}: R returned to ${back}, not ${JSON.stringify(start)}.`);}
    const poses: Record<string, string> = { start: back };
    for (const name of stillpine.views)
    {
        stillpine.view(name);
        poses[name] = JSON.stringify(stillpine.pose());
    }
    stillpine.route(23.5);
    stillpine.pause();
    stillpine.setTime(23.5);
    stillpine.draw();
    poses.route = JSON.stringify(stillpine.pose());
    return poses;
}

/** Switches undergrowth off and on again; the address and the Tab panel must follow. */
function switchFx({ page, handle, key }: Opened, label: string): void
{
    const stillpine = handle();
    const address = (): string | null => new URLSearchParams(page.location.search).get("fx");
    const result = stillpine.setFx("undergrowth:off");
    const option = stillpine.fx().techniques.undergrowth?.option;
    if (result !== "live" || option !== "off") {throw new Error(`${label}: setFx did not switch undergrowth off live (${result}, ${String(option)}).`);}
    if (!address()?.includes("undergrowth:off")) {throw new Error(`${label}: the address ${page.location.search} does not say undergrowth:off.`);}
    key("Tab");
    const panel = page.document.querySelector("#fx");
    const shown = !panel?.classList.contains("hidden") && panel?.querySelector<HTMLSelectElement>("select[name=undergrowth]")?.value;
    key("Tab");
    if (shown !== "off") {throw new Error(`${label}: Tab did not open the panel showing undergrowth off (${String(shown)}).`);}
    stillpine.setFx("undergrowth:procedural");
    if (address() !== null) {throw new Error(`${label}: switching back left ${page.location.search}.`);}
}

/** Checks one backend: frames, a resize, the picture, the walk and the switchboard. */
async function checkBackend(run: CheckRun, query: string, label: string): Promise<{ backend: string; poses: Record<string, string> }>
{
    run.step(`${label}: start`);
    const opened = await open(run, query);
    const { until, handle, resize } = opened;
    await until("drawing three frames", () => (opened.page.stillpine?.frames ?? 0) >= 3);
    const { backend, frames, loadMs } = handle();
    await until("drawing five more frames", () => handle().frames >= frames + 5);

    run.step(`${label}: picture and resize`);
    const colours: number[] = [];
    for (const { width, height } of sizes)
    {
        resize({ width, height } as Size);
        const { canvas } = handle();
        await until(`a canvas of ${String(width)} × ${String(height)}`, () => canvas.clientWidth === width && canvas.clientHeight === height && canvas.width === width && canvas.height === height);
        const count = countColours(handle());
        if (count < leastColours) {throw new Error(`${label}: the canvas looks blank at ${String(width)} × ${String(height)} (${String(count)} colours).`);}
        colours.push(count);
    }

    run.step(`${label}: walk, views and route`);
    const poses = await walk(opened, label);
    run.step(`${label}: switchboard`);
    switchFx(opened, label);
    run.note(label, { backend, loadMs, colours, frames: handle().frames });
    opened.close();
    return { backend, poses };
}

/** The plain page shows the scenes; the arrow keys choose one, and it starts at its address. */
async function checkCards(run: CheckRun): Promise<void>
{
    run.step("cards");
    // Starting a scene makes it the first choice of the next visit, which is not the check's to decide.
    const slot = "stillpine.scene";
    const last = localStorage.getItem(slot);
    const restore = (): void =>
    {
        if (last === null) {localStorage.removeItem(slot);}
        else {localStorage.setItem(slot, last);}
    };
    run.signal.addEventListener("abort", restore);
    // The last scene played is chosen first, and from the end of a row the arrow key goes nowhere.
    localStorage.removeItem(slot);
    const opened = await open(run, "");
    const { page, until, key } = opened;
    await until("showing the cards", () => page.document.activeElement?.matches(".first-screen .card") ?? false);
    const card = (): HTMLElement => page.document.activeElement as HTMLElement;
    const first = card().dataset.scene;
    key("ArrowRight");
    const chosen = card().dataset.scene;
    if (!chosen || chosen === first) {throw new Error(`The arrow keys stayed on the card "${String(first)}".`);}
    card().click();
    await until("starting the chosen scene", () => (page.stillpine?.frames ?? 0) >= 1);
    const scene = new URLSearchParams(page.location.search).get("scene");
    if (scene !== chosen) {throw new Error(`The card "${chosen}" opened ${page.location.search}.`);}
    opened.close();
    restore();
}

/** Checks the built site on both backends and at its cards. */
export async function smokeCheck(run: CheckRun): Promise<void>
{
    run.step("graphics card");
    run.note("card", graphicsCard());
    const adapter = await (navigator as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu?.requestAdapter();

    const first = await checkBackend(run, `?seed=1&${light}`, "default");
    const expected = adapter ? "webgpu" : "webgl";
    if (first.backend !== expected) {throw new Error(`The default page drew with ${first.backend}, not ${expected}.`);}
    await checkCards(run);
    const forced = await checkBackend(run, `?renderer=webgl&${light}`, "forced WebGL");
    if (forced.backend !== "webgl") {throw new Error(`?renderer=webgl opened on ${forced.backend}.`);}

    run.step("same poses on both backends");
    for (const [name, pose] of Object.entries(first.poses))
    {
        if (forced.poses[name] !== pose) {throw new Error(`The pose "${name}" differs between the backends: ${pose} and ${String(forced.poses[name])}.`);}
    }
}
