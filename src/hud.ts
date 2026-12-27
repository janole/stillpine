import type { DrivingFrame } from "./driving.ts";
import type { HudSize } from "./hud-canvas.ts";
import { fitCanvas, hudSize } from "./hud-canvas.ts";
import { instrumentsPart } from "./hud-instruments.ts";
import { mapPart } from "./hud-map.ts";
import type { HudMode } from "./hud-modes.ts";
import { createMotion, stepFade } from "./hud-motion.ts";
import type { HudContext, HudDrawing, HudFrame, HudPart } from "./hud-part.ts";
import { createPen } from "./hud-pen.ts";
import { roadAheadPart } from "./hud-road-ahead.ts";
import type { LookName } from "./looks.ts";
import { loadFace, looks } from "./looks.ts";
import { readScene } from "./scenes.ts";
import type { Settings } from "./settings.ts";

// The HUD: one 2D canvas over the picture and under the page's controls. Every part of it is
// listed in `parts` below (hud-part.ts has the contract) and wiped and redrawn on its own, only
// when what it shows, its place or the look has changed. The look and the mode are read from the
// settings each frame, so changing them there is all it takes.

/** Everything on the HUD. */
const parts: readonly HudPart[] = [instrumentsPart, mapPart, roadAheadPart];

/** How many of the latest updates `state` can give the slow ones of; a mean hides them. */
const timesKept = 3600;

/** What main.ts tells the HUD each frame. */
export interface HudInput
{
    vehicle?: DrivingFrame;
    /** Seconds since the last frame, 0 for a frame drawn on request. */
    step: number;
    paused: boolean;
    /** Whether the scripted walk or drive is playing, which goes without a HUD unless `?on=hud`. */
    scripted: boolean;
}

/** A part with what is on the canvas now. */
interface Placed
{
    part: HudPart;
    drawing: HudDrawing;
    fade: number;
    shown: string;
    /** What was last drawn, and the device pixels it may have touched. */
    drawn: string;
    wipe?: [x: number, y: number, width: number, height: number];
    draws: number;
}

/** Whether the page is for looking at: a named view, the scripted walk or a vehicle picked in the address, but no scene, which is for playing. */
export function isPosed(search: string, { view, route }: Pick<Settings, "view" | "route">): boolean
{
    return !readScene(search) && (!!view || !!route || new URLSearchParams(search).has("vehicle"));
}

/**
 * Whether the page has a HUD. Named views, the scripted walk and a vehicle picked in the address go
 * without, so their pictures and timings compare across builds; `?on=hud` adds it.
 */
export function wantsHud(search: string, { on, off, ...page }: Pick<Settings, "view" | "route" | "on" | "off">): boolean
{
    if (off.includes("hud")) {return false;}
    return on.includes("hud") || !isPosed(search, page);
}

/** The device pixels a part can touch: its box, sheared and rounded outwards. */
function footprint([left, top, right, bottom]: HudDrawing["box"], x: number, y: number, lean: number, { unit, ratio }: HudSize): [number, number, number, number]
{
    const shear = Math.abs(lean) * Math.max(-left, right);
    const scale = unit * ratio;
    const x0 = Math.floor((x + left) * scale);
    const y0 = Math.floor((y + top - shear) * scale);
    return [x0, y0, Math.ceil((x + right) * scale) - x0, Math.ceil((y + bottom + shear) * scale) - y0];
}

/** Sets up the HUD on its canvas. */
export function createHud(canvas: HTMLCanvasElement, context: HudContext, settings: Pick<Settings, "look" | "hud" | "hudMap" | "hudSize" | "on" | "off">)
{
    const brush = canvas.getContext("2d");
    if (!brush) {throw new Error("The HUD needs a 2D canvas.");}
    const asked = settings.on.includes("hud");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const pen = createPen(brush, looks[settings.look]);
    const motion = createMotion();
    const placed: Placed[] = parts.filter(({ name }) => !settings.off.includes(name))
        .map(part => ({ part, drawing: part.create(context), fade: 0, shown: "", drawn: "", draws: 0 }));
    const faces = new Set<LookName>();
    let current: { look: LookName; mode: HudMode; unit: number } | undefined;
    let updates = 0;
    let spent = 0;
    const times = new Float64Array(timesKept);
    canvas.hidden = false;

    /** Forgets what is drawn, so every part draws again. */
    const renew = (): void => { for (const entry of placed) {entry.drawn = "";} };
    const wear = (name: LookName): void =>
    {
        const look = looks[name];
        pen.restyle(look);
        if (faces.has(name)) {return;}
        faces.add(name);
        // Until it arrives the system's typeface stands in.
        loadFace(look).then(() =>
        {
            if (current?.look !== name) {return;}
            pen.restyle(look);
            renew();
        }).catch((error: unknown) => { console.warn(`Drawing the HUD without ${look.family}`, error); });
    };
    const render = (entry: Placed, frame: HudFrame, size: HudSize): void =>
    {
        const { part, drawing, fade } = entry;
        const lean = part.side === "centre" ? 0 : part.side === "left" ? frame.look.lean : -frame.look.lean;
        const [left, top] = drawing.origin(size, frame.look);
        const sway = motion.sway();
        const x = left + sway.x;
        const y = top + sway.y;
        const drawn = `${entry.shown}@${String(x)},${String(y)}*${String(fade)}`;
        if (drawn === entry.drawn) {return;}
        entry.drawn = drawn;
        brush.resetTransform();
        if (entry.wipe) {brush.clearRect(...entry.wipe);}
        entry.wipe = undefined;
        if (fade === 0) {return;}
        entry.wipe = footprint(drawing.box, x, y, lean, size);
        entry.draws++;
        brush.save();
        brush.beginPath();
        brush.rect(...entry.wipe);
        brush.clip();
        const scale = size.unit * size.ratio;
        brush.setTransform(scale, lean * scale, 0, scale, x * scale, y * scale);
        pen.setFade(fade);
        drawing.draw(pen, frame);
        brush.restore();
    };
    /** Fits the canvas and takes on the settings' look and mode; whatever changed draws every part again. */
    const prepare = (size: HudSize): void =>
    {
        const { look, hud: mode } = settings;
        const resized = fitCanvas(canvas, size);
        // Resizing wiped the whole canvas and moves the parts.
        if (resized) {for (const entry of placed) {entry.wipe = undefined;}}
        if (resized || current?.look !== look || current.mode !== mode || current.unit !== size.unit) {renew();}
        if (current?.look !== look) {wear(look);}
        current = { look, mode, unit: size.unit };
    };
    const update = ({ vehicle, step, paused, scripted }: HudInput): void =>
    {
        const started = performance.now();
        const size = hudSize(innerWidth, innerHeight, devicePixelRatio, settings.hudSize / 100);
        prepare(size);
        const still = paused || reduced.matches;
        motion.step(step, vehicle?.occupied ? { speed: vehicle.gear < 0 ? -vehicle.speed : vehicle.speed, yaw: vehicle.yaw, seconds: vehicle.seconds } : undefined, still);
        const frame: HudFrame = { vehicle, look: looks[settings.look], minimal: settings.hud === "minimal", sweep: motion.sweep(), step: paused ? 0 : step };
        const hidden = settings.hud === "off" || (scripted && !asked);
        for (const entry of placed)
        {
            const shown = hidden || (entry.part === mapPart && !settings.hudMap) ? undefined : entry.drawing.read(frame);
            entry.fade = stepFade(entry.fade, shown !== undefined, step, still);
            entry.shown = shown ?? entry.shown;
            render(entry, frame, size);
        }
        const took = performance.now() - started;
        times[updates % timesKept] = took;
        updates++;
        spent += took;
    };
    return {
        update,
        /** For the checks: what each part shows, how often it was drawn, and the main-thread time per frame. */
        state: () =>
        {
            const sorted = times.slice(0, Math.min(updates, timesKept)).sort();
            const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
            return {
                look: settings.look,
                mode: settings.hud,
                parts: Object.fromEntries(placed.map(({ part, fade, shown, draws }) => [part.name, { visible: fade > 0, shown, draws }])),
                updates,
                meanMs: updates ? spent / updates : 0,
                p95Ms: at(0.95),
                p99Ms: at(0.99),
                worstMs: at(1),
            };
        },
        /** Starts `state`'s counts afresh. */
        resetCounts: (): void =>
        {
            updates = 0;
            spent = 0;
            for (const entry of placed) {entry.draws = 0;}
        },
    };
}
