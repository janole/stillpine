import { capture } from "./pointer-lock.ts";
import type { DriverInput } from "./vehicle.ts";
import type { WalkInput } from "./walker.ts";

// Keyboard and mouse for the walk: W and S or the up and down arrows walk, A and D step sideways,
// the left and right arrows turn, Shift runs (so Shift with up and left runs round a left curve),
// the mouse looks while the pointer is locked to the canvas (a click locks it, Escape releases it)
// and its left button then swings the axe,
// R resets, M mutes, H changes the HUD, K lists the keys and Escape opens the menu. The race reads
// its own keys from `takePresses`. Losing focus
// drops every held key, so the walker never keeps going on its own. Keys typed into a form control
// (the switchboard, the menu) are its own, and a click on the canvas takes the focus back.

const lookSensitivity = 0.0022;

/** The input read once per frame. */
export interface Controls
{
    /** Movement for this frame. */
    walk: () => WalkInput;
    drive: () => DriverInput;
    /** Whether the axe's button went down since the last call, and whether it is held. The click that captures the mouse does not count. */
    takeSwing: () => { pressed: boolean; held: boolean };
    /** The keys that went down since the last call, by their codes, without those that act at once. */
    takePresses: () => ReadonlySet<string>;
    release: () => void;
    /** Mouse look since the last call, in radians of yaw and pitch. */
    takeLook: () => { yaw: number; pitch: number };
    /** Whether the user has pressed or moved anything since the last call. */
    takeActivity: () => boolean;
}

const forwardKeys = new Set(["KeyW", "ArrowUp"]);
const backKeys = new Set(["KeyS", "ArrowDown"]);
const leftKeys = new Set(["KeyA"]);
const rightKeys = new Set(["KeyD"]);
const turnLeftKeys = new Set(["ArrowLeft"]);
const turnRightKeys = new Set(["ArrowRight"]);
const runKeys = new Set(["ShiftLeft", "ShiftRight"]);

/** Only the occupied wagon and the race defer reset until a tap or hold is known. */
export function attachControls(canvas: HTMLCanvasElement, onReset: (road: boolean) => void, onMute: () => void, onKey: (key: "Escape" | "KeyE" | "KeyH" | "KeyK" | "KeyN" | "KeyV") => void, canRecover: () => boolean): Controls
{
    const held = new Set<string>();
    let presses = new Set<string>();
    let yaw = 0;
    let pitch = 0;
    let active = false;
    let button = { pressed: false, held: false };

    const anyHeld = (keys: Set<string>): boolean => [...keys].some(key => held.has(key));
    let hold: number | undefined;
    const cancelReset = () =>
    {
        window.clearTimeout(hold);
        hold = undefined;
    };
    const release = () =>
    {
        cancelReset();
        held.clear();
        presses.clear();
        button = { pressed: false, held: false };
    };

    window.addEventListener("keydown", event =>
    {
        // A key the switchboard's panel took first is not a walking key.
        if (event.repeat || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || inFormControl(event.target)) {return;}
        if (event.code === "KeyM")
        {
            onMute();
            return;
        }
        if (event.code === "KeyR")
        {
            if (hold !== undefined) {return;}
            if (!canRecover()) {onReset(false); return;}
            hold = window.setTimeout(() =>
            {
                hold = undefined;
                if (canRecover()) {onReset(true);}
            }, 750);
            return;
        }
        if (event.code === "Escape")
        {
            // Or the same press would close the menu it opens.
            event.preventDefault();
            onKey("Escape");
            return;
        }
        if (event.code === "KeyE" || event.code === "KeyH" || event.code === "KeyK" || event.code === "KeyN" || event.code === "KeyV")
        {
            onKey(event.code);
            return;
        }
        held.add(event.code);
        presses.add(event.code);
        active = true;
    });
    window.addEventListener("keyup", event =>
    {
        held.delete(event.code);
        if (event.code === "KeyR" && hold !== undefined)
        {
            cancelReset();
            if (canRecover()) {onReset(false);}
        }
    });
    window.addEventListener("blur", release);
    document.addEventListener("visibilitychange", () => { if (document.hidden) {release();} });

    canvas.addEventListener("click", () =>
    {
        if (document.activeElement instanceof HTMLElement) {document.activeElement.blur();}
        void capture(canvas);
    });
    canvas.addEventListener("mousedown", event =>
    {
        if (event.button === 0 && document.pointerLockElement === canvas) {button = { pressed: true, held: true };}
    });
    window.addEventListener("mouseup", event => { if (event.button === 0) {button.held = false;} });
    document.addEventListener("mousemove", event =>
    {
        if (document.pointerLockElement !== canvas) {return;}
        yaw -= event.movementX * lookSensitivity;
        pitch -= event.movementY * lookSensitivity;
        active = true;
    });

    return {
        release,
        takePresses: () =>
        {
            const taken = presses;
            presses = new Set();
            return taken;
        },
        takeSwing: () =>
        {
            const { pressed, held } = button;
            button = { pressed: false, held };
            return { pressed, held };
        },
        drive: () => ({
            throttle: Number(anyHeld(forwardKeys)),
            brake: Number(anyHeld(backKeys)),
            steer: Number(anyHeld(rightKeys) || anyHeld(turnRightKeys)) - Number(anyHeld(leftKeys) || anyHeld(turnLeftKeys)),
            handbrake: held.has("Space"),
        }),
        walk: () =>
        {
            const run = anyHeld(runKeys);
            const arrows = (anyHeld(turnLeftKeys) ? 1 : 0) - (anyHeld(turnRightKeys) ? 1 : 0);
            const keys = (anyHeld(rightKeys) ? 1 : 0) - (anyHeld(leftKeys) ? 1 : 0);
            return {
                forward: (anyHeld(forwardKeys) ? 1 : 0) - (anyHeld(backKeys) ? 1 : 0),
                strafe: keys,
                turn: arrows,
                run,
            };
        },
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

/** Whether a key event belongs to an input, button, disclosure or dialog in the page. */
function inFormControl(target: EventTarget | null): boolean
{
    return target instanceof HTMLElement && target.closest("input, select, textarea, button, summary, dialog") !== null;
}
