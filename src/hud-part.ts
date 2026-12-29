import type { DrivingFrame } from "./driving.ts";
import type { HudSize } from "./hud-canvas.ts";
import type { Pen } from "./hud-pen.ts";
import type { Look } from "./looks.ts";
import type { RaceCourse } from "./race-course.ts";
import type { Terrain } from "./terrain.ts";

// The one seam everything on the HUD enters through, as `Layer` is for the scene. A part lives in
// its own module, exports a `HudPart` and is listed once in hud.ts, which places it, moves it,
// fades it, and redraws it only when what it shows has changed. Parts must not overlap: each one
// wipes its own box before drawing.

/** What a part is built from. */
export interface HudContext
{
    terrain: Terrain;
    /** The race course to show on the map, if there is one. */
    course?: RaceCourse;
}

/** What a part sees each frame. */
export interface HudFrame
{
    /** The vehicle in the scene, driven or parked. */
    vehicle?: DrivingFrame;
    look: Look;
    /** Whether only what is read at a glance should show. */
    minimal: boolean;
    /** 0 to 1 since the engine started, for instruments that sweep in. */
    sweep: number;
    /** Seconds since the last frame; 0 while the scene is paused. */
    step: number;
}

/** A built part, keeping what it last read. Lengths are in HUD units from its origin, y down. */
export interface HudDrawing
{
    /** Where the origin sits in a window measured in HUD units. */
    origin: (size: HudSize, look: Look) => readonly [x: number, y: number];
    /** Everything it can draw lies in here: left, top, right, bottom. */
    box: readonly [number, number, number, number];
    /**
     * Works out what to show and returns it as text; a different text redraws the part. Returns
     * undefined to hide, and must then keep its last values, since they fade out.
     */
    read: (frame: HudFrame) => string | undefined;
    /** Draws what was last read. */
    draw: (pen: Pen, frame: HudFrame) => void;
}

/** One replaceable part of the HUD. */
export interface HudPart
{
    /** The name `?off=` uses. */
    name: string;
    /** The side of the screen it stands on, which decides the direction it leans. */
    side: "left" | "centre" | "right";
    create: (context: HudContext) => HudDrawing;
}
