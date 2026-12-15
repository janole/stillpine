import type { WalkInput } from "./walker.ts";

// Keyboard and mouse for the walk: WASD or the arrow keys move, Shift runs, the mouse looks while
// the pointer is locked to the canvas (a click locks it, Escape releases it), R resets. Losing
// focus drops every held key, so the walker never keeps going on its own.

const lookSensitivity = 0.0022;

/** The input read once per frame. */
export interface Controls
{
    /** Movement for this frame. */
    walk: () => WalkInput;
    /** Mouse look since the last call, in radians of yaw and pitch. */
    takeLook: () => { yaw: number; pitch: number };
    /** Whether the user has pressed or moved anything since the last call. */
    takeActivity: () => boolean;
}

const forwardKeys = new Set(["KeyW", "ArrowUp"]);
const backKeys = new Set(["KeyS", "ArrowDown"]);
const leftKeys = new Set(["KeyA", "ArrowLeft"]);
const rightKeys = new Set(["KeyD", "ArrowRight"]);
const runKeys = new Set(["ShiftLeft", "ShiftRight"]);

/** Listens on the window and the canvas; `onReset` runs when R is pressed. */
export function attachControls(canvas: HTMLCanvasElement, onReset: () => void): Controls
{
    const held = new Set<string>();
    let yaw = 0;
    let pitch = 0;
    let active = false;

    const anyHeld = (keys: Set<string>): boolean => [...keys].some(key => held.has(key));
    const release = (): void => { held.clear(); };

    window.addEventListener("keydown", event =>
    {
        if (event.metaKey || event.ctrlKey || event.altKey) {return;}
        if (event.code === "KeyR")
        {
            if (!event.repeat) {onReset();}
            return;
        }
        held.add(event.code);
        active = true;
    });
    window.addEventListener("keyup", event => { held.delete(event.code); });
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", () => { if (document.hidden) {release();} });

    canvas.addEventListener("click", () =>
    {
        if (document.pointerLockElement !== canvas) {void canvas.requestPointerLock();}
    });
    document.addEventListener("mousemove", event =>
    {
        if (document.pointerLockElement !== canvas) {return;}
        yaw -= event.movementX * lookSensitivity;
        pitch -= event.movementY * lookSensitivity;
        active = true;
    });

    return {
        walk: () => ({
            forward: (anyHeld(forwardKeys) ? 1 : 0) - (anyHeld(backKeys) ? 1 : 0),
            strafe: (anyHeld(rightKeys) ? 1 : 0) - (anyHeld(leftKeys) ? 1 : 0),
            run: anyHeld(runKeys),
        }),
        takeLook: () =>
        {
            const look = { yaw, pitch };
            yaw = 0;
            pitch = 0;
            return look;
        },
        takeActivity: () =>
        {
            const was = active;
            active = false;
            return was;
        },
    };
}
