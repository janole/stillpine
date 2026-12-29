import { createDashMap } from "./dash-map.ts";
import { conditions, mapPainter, paintNorth, paintScale, strokeRoad } from "./map-paint.ts";
import type { Survey } from "./map-survey.ts";
import type { MapView } from "./map-view.ts";
import { toWorld } from "./map-view.ts";
import type { RaceCourse } from "./race-course.ts";
import type { Terrain } from "./terrain.ts";
import type { Pose } from "./walker.ts";
import type { World, WorldTerrain } from "./world.ts";

// The 4×4's maps: one survey from a worker, the dashboard screen, and a dialog with the whole
// world to pan and zoom. The page holds the drive while the dialog is open. Loaded only with the
// 4×4 or the race and left out by `?off=map`.

const maxScale = 8;
type Place = Pick<Pose, "x" | "z" | "yaw">;

/** What the full map marks, and what waits behind it. */
export interface MapWords
{
    marked: string;
    trip: string;
}

const styles = `
.world-map { position: fixed; inset: 0; width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; outline: none; background: #8fa184; color: #2c2f28; font: 500 14px/1.4 system-ui, sans-serif; }
.world-map canvas { width: 100%; height: 100%; cursor: grab; touch-action: none; outline: none; }
.world-map canvas.dragging { cursor: grabbing; }
.world-map .bar, .world-map .key { position: absolute; background: rgb(250 251 243 / 94%); border-radius: 8px; box-shadow: 0 1px 5px rgb(20 25 18 / 35%); }
.world-map .bar { top: 12px; right: 12px; display: flex; padding: 4px; gap: 2px; }
.world-map button { min-width: 34px; height: 34px; padding: 0 10px; border: 0; border-radius: 5px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.world-map button:hover { background: rgb(44 47 40 / 12%); }
.world-map button:focus-visible { outline: 2px solid #235a7c; }
.world-map .key { left: 12px; top: 12px; padding: 8px 12px; }
.world-map .key h2 { margin: 0 0 4px; font-size: 16px; font-weight: 650; }
.world-map .key div { display: flex; align-items: center; gap: 8px; }
.world-map .key canvas { width: 44px; height: 14px; cursor: inherit; }
.world-map .hint { position: absolute; right: 12px; bottom: 12px; margin: 0; padding: 3px 9px; border-radius: 6px; background: rgb(250 251 243 / 88%); font-size: 12px; pointer-events: none; }
`;

/** Surveys a world in a worker. */
export function survey(world: World): Promise<Survey>
{
    return new Promise((resolve, reject) =>
    {
        const worker = new Worker(new URL("./map-worker.ts", import.meta.url), { type: "module" });
        worker.addEventListener("message", (event: MessageEvent<Survey>) =>
        {
            worker.terminate();
            resolve(event.data);
        });
        worker.addEventListener("error", event =>
        {
            worker.terminate();
            reject(new Error(`The map worker failed: ${event.message}`));
        });
        worker.postMessage(world);
    });
}

/** The full map's dialog. `follow` reports and sets the dashboard's orientation, where there is one. */
function fullMap(terrain: Terrain, painter: ReturnType<typeof mapPainter>, { marked, trip }: MapWords, follow?: { northUp: () => boolean; setNorthUp: (value: boolean) => void })
{
    const { bounds } = terrain;
    const dialog = document.createElement("dialog");
    dialog.className = "world-map";
    dialog.setAttribute("aria-label", "Map of Stillpine");
    // Focusable, so a click between the controls never hands the keys back to the drive.
    dialog.tabIndex = -1;
    const style = document.createElement("style");
    style.textContent = styles;
    const canvas = document.createElement("canvas");
    canvas.tabIndex = 0;
    canvas.setAttribute("aria-label", "Map. Drag or use the arrow keys to pan, plus and minus to zoom.");
    const context = canvas.getContext("2d");
    if (!context) {throw new Error("Cannot draw the map.");}
    const pen = context;
    let wagon: Place = { x: 0, z: 0, yaw: 0 };
    let view: MapView = { x: bounds.x, z: bounds.z, scale: 1, turn: 0, left: 0, top: 0 };
    let queued = false;

    const paint = () =>
    {
        queued = false;
        if (!dialog.open) {return;}
        const { clientWidth: width, clientHeight: height } = canvas;
        const ratio = Math.min(devicePixelRatio, 2);
        const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
        if (canvas.width !== w || canvas.height !== h)
        {
            canvas.width = w;
            canvas.height = h;
        }
        view.left = width / 2;
        view.top = height / 2;
        painter.paint(pen, view, wagon, { width, height, size: 13, ratio });
        paintScale(pen, view.scale, 18, height - 18, 160, 13);
        paintNorth(pen, width - 34, 82, 0, 18);
    };
    const redraw = () =>
    {
        if (queued) {return;}
        queued = true;
        requestAnimationFrame(paint);
    };
    const whole = () => 0.94 * Math.min(canvas.clientWidth, canvas.clientHeight) / (2 * bounds.radius);
    const look = (x: number, z: number, scale: number) =>
    {
        const clamp = (value: number, middle: number) => Math.min(middle + bounds.radius, Math.max(middle - bounds.radius, value));
        view = { ...view, x: clamp(x, bounds.x), z: clamp(z, bounds.z), scale: Math.min(maxScale, Math.max(whole(), scale)) };
        redraw();
    };
    const fit = () => { look(bounds.x, bounds.z, 0); };
    const centre = () => { look(wagon.x, wagon.z, Math.max(view.scale, 1.5)); };
    const pan = (right: number, down: number) => { look(view.x + right / view.scale, view.z + down / view.scale, view.scale); };
    // Keep the ground under the pointer in place, or the middle without one.
    const zoom = (factor: number, left = view.left, top = view.top) =>
    {
        const [x, z] = toWorld(view, left, top);
        const scale = Math.min(maxScale, Math.max(whole(), view.scale * factor));
        look(x - (left - view.left) / scale, z - (top - view.top) / scale, scale);
    };
    const close = () => { dialog.close(); };

    const button = (text: string, title: string, act: () => void) =>
    {
        const element = document.createElement("button");
        element.type = "button";
        element.textContent = text;
        element.title = title;
        element.addEventListener("click", act);
        return element;
    };
    const orient = button("", "Orientation of the dashboard screen (H)", () => { flip(); });
    const orientation = () => { orient.textContent = follow?.northUp() ? "Dash: north up" : "Dash: heading up"; };
    const flip = () =>
    {
        follow?.setNorthUp(!follow.northUp());
        orientation();
    };
    const bar = document.createElement("div");
    bar.className = "bar";
    const zoomIn = button("+", "Zoom in (+)", () => { zoom(1.5); });
    const zoomOut = button("−", "Zoom out (−)", () => { zoom(1 / 1.5); });
    zoomIn.ariaLabel = "Zoom in";
    zoomOut.ariaLabel = "Zoom out";
    bar.append(zoomIn, zoomOut, button("Whole world", "Show everything (0)", fit),
        button(`My ${marked}`, `Centre on the ${marked} (C)`, centre), ...follow ? [orient] : [], button("Close", `Back to the ${trip} (N or Esc)`, close));

    const key = document.createElement("div");
    key.className = "key";
    const title = document.createElement("h2");
    title.textContent = "Stillpine";
    key.append(title, ...conditions.filter(({ condition }) => terrain.links.some(link => link.condition === condition)).map(({ condition, label }) =>
    {
        const sample = document.createElement("canvas");
        sample.width = 88;
        sample.height = 28;
        const ink = sample.getContext("2d");
        const line = new Path2D("M8 14H80");
        if (ink)
        {
            ink.lineCap = "round";
            ink.lineWidth = 16;
            ink.strokeStyle = "#6f6b5a";
            ink.stroke(line);
            strokeRoad(ink, line, condition, 12, 2);
        }
        const row = document.createElement("div");
        row.append(sample, label);
        return row;
    }));
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = `${trip.charAt(0).toUpperCase()}${trip.slice(1)} paused · Drag or arrows to pan · Wheel or + − to zoom · N or Esc to close`;
    dialog.append(style, canvas, key, bar, hint);
    document.body.append(dialog);

    // The canvas fills the window, so client positions are canvas positions. Browsers disagree
    // on the units of movementX and offsetX under display scaling.
    let held = { x: 0, y: 0 };
    canvas.addEventListener("pointerdown", event =>
    {
        held = { x: event.clientX, y: event.clientY };
        canvas.setPointerCapture(event.pointerId);
        canvas.classList.add("dragging");
    });
    canvas.addEventListener("pointermove", event =>
    {
        if (!canvas.hasPointerCapture(event.pointerId)) {return;}
        pan(held.x - event.clientX, held.y - event.clientY);
        held = { x: event.clientX, y: event.clientY };
    });
    canvas.addEventListener("lostpointercapture", () => { canvas.classList.remove("dragging"); });
    canvas.addEventListener("wheel", event =>
    {
        event.preventDefault();
        // Firefox counts lines. A trackpad pinch arrives as a small wheel with Ctrl held.
        const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
        zoom(Math.exp(-Math.max(-120, Math.min(120, pixels)) * (event.ctrlKey ? 0.01 : 0.0022)), event.clientX, event.clientY);
    }, { passive: false });
    const stride = 90;
    const actions: Record<string, () => void> = {
        KeyN: close, KeyC: centre, KeyH: flip, Digit0: fit, Numpad0: fit,
        ArrowLeft: () => { pan(-stride, 0); }, KeyA: () => { pan(-stride, 0); },
        ArrowRight: () => { pan(stride, 0); }, KeyD: () => { pan(stride, 0); },
        ArrowUp: () => { pan(0, -stride); }, KeyW: () => { pan(0, -stride); },
        ArrowDown: () => { pan(0, stride); }, KeyS: () => { pan(0, stride); },
    };
    dialog.addEventListener("keydown", event =>
    {
        if (event.metaKey || event.ctrlKey || event.altKey) {return;}
        // Plus and minus sit on different keys around the world.
        if (event.key === "+" || event.key === "=") {zoom(1.5);}
        else if (event.key === "-") {zoom(1 / 1.5);}
        else if (!event.repeat || event.code !== "KeyN" && event.code !== "KeyH") {actions[event.code]?.();}
        if (event.code.startsWith("Arrow")) {event.preventDefault();}
    });
    new ResizeObserver(() => { if (dialog.open) {look(view.x, view.z, view.scale);} }).observe(canvas);

    return {
        isOpen: () => dialog.open,
        redraw,
        close,
        open: (place: Place) =>
        {
            wagon = place;
            orientation();
            // The map needs the pointer that walking had locked.
            if (document.pointerLockElement) {document.exitPointerLock();}
            dialog.showModal();
            canvas.focus();
            view.left = canvas.clientWidth / 2;
            view.top = canvas.clientHeight / 2;
            fit();
        },
        state: () => ({ x: view.x, z: view.z, scale: view.scale, left: view.left, top: view.top }),
    };
}

/** Both maps of this world. `words` are for a page without the 4×4 and its dashboard. The survey waits for `prepare`, so opening the page never competes with it. */
export function createWorldMap(terrain: WorldTerrain, course?: RaceCourse, words?: MapWords)
{
    const painter = mapPainter(terrain, course);
    const dash = createDashMap(painter);
    let full: ReturnType<typeof fullMap> | undefined;
    let buildMs: number | undefined;
    let preparing = false;
    return {
        dash,
        painter,
        /** Survey the world once, when the driver comes near. */
        prepare: () =>
        {
            if (preparing) {return;}
            preparing = true;
            survey(terrain.world).then(result =>
            {
                painter.survey(result);
                buildMs = result.buildMs;
                dash.invalidate();
                full?.redraw();
            }).catch((error: unknown) => { console.warn("Showing the roads without a base map", error); });
        },
        isOpen: () => full?.isOpen() ?? false,
        /** Open the full map with the wagon marked, or close it. */
        toggle: (place: Place) =>
        {
            full ??= fullMap(terrain, painter, words ?? { marked: "4×4", trip: "drive" }, words ? undefined : dash);
            if (full.isOpen()) {full.close();}
            else {full.open(place);}
        },
        state: () => ({ open: full?.isOpen() ?? false, buildMs, dash: dash.state(), view: full?.state() }),
    };
}

/** Both maps, as the page holds them. */
export type WorldMap = ReturnType<typeof createWorldMap>;
