import type { DrivingFrame } from "./driving.ts";
import type { mapPainter } from "./map-paint.ts";
import { paintNorth, paintScale } from "./map-paint.ts";
import type { MapView } from "./map-view.ts";

// The small map in the dashboard. It repaints only while the driver can see it, when the wagon has
// moved by about a pixel or turned by half a degree, and at most fifteen times a second.

// Drawn in units of two pixels, so lines and lettering stay bold from the seat.
const sheet = { width: 256, height: 168, size: 17, ratio: 2 };
// Units per metre: about 370 m across, enough to see the next junction coming.
const scale = 0.7;

/** The screen's canvas and its repainting, as the cockpit needs them. */
export interface DashMap
{
    canvas: HTMLCanvasElement;
    /** Follow the wagon. True if the canvas changed. */
    refresh: (state: Pick<DrivingFrame, "x" | "z" | "yaw" | "occupied" | "camera">) => boolean;
}

/** Paint the wagon's surroundings, heading up unless asked for north. */
export function createDashMap(painter: ReturnType<typeof mapPainter>)
{
    const canvas = document.createElement("canvas");
    canvas.width = sheet.width * sheet.ratio;
    canvas.height = sheet.height * sheet.ratio;
    const context = canvas.getContext("2d");
    if (!context) {throw new Error("Cannot draw the map screen.");}
    const pen = context;
    let northUp = false;
    let stale = true;
    let paints = 0;
    let paintedAt = 0;
    let drawn: { x: number; z: number; yaw: number; view: MapView } | undefined;

    function paint(x: number, z: number, yaw: number)
    {
        const { width, height } = sheet;
        const view = { x, z, scale, turn: northUp ? 0 : yaw, left: width / 2, top: height * (northUp ? 0.5 : 0.68) };
        painter.paint(pen, view, { x, z, yaw }, sheet);
        paintScale(pen, scale, 9, height - 9, 80, 14);
        paintNorth(pen, width - 22, 22, view.turn, 16);
        drawn = { x, z, yaw, view };
    }

    const refresh: DashMap["refresh"] = ({ x, z, yaw, occupied, camera }) =>
    {
        const seen = occupied && camera === "cockpit";
        // Paint once for a look through the window of the parked wagon.
        if (drawn && !seen) {return false;}
        const now = performance.now();
        if (drawn && !stale)
        {
            const still = Math.hypot(x - drawn.x, z - drawn.z) * scale < 0.4 && Math.cos(yaw - drawn.yaw) > Math.cos(0.009);
            if (still || now - paintedAt < 1000 / 15 - 2) {return false;}
        }
        stale = false;
        paintedAt = now;
        paints++;
        paint(x, z, yaw);
        return true;
    };
    return {
        canvas,
        refresh,
        /** Repaint next time it is seen, after new data. */
        invalidate: () => { stale = true; },
        northUp: () => northUp,
        setNorthUp: (value: boolean) =>
        {
            northUp = value;
            stale = true;
        },
        state: () => ({ paints, northUp, ...drawn }),
    };
}
