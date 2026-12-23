import type { HudMode } from "./hud-modes.ts";
import type { Look, LookName } from "./looks.ts";
import { loadFace, looks } from "./looks.ts";

// The controls as key caps at the bottom centre, only while they help: the walking keys for a few
// seconds at the start, E beside the vehicle, the main driving keys for a few seconds after getting
// in. K or the page's Controls button brings back the whole list for what you are doing. It is
// HTML in the HUD's look rather than a HUD part: the lists are always in the page, faded out, so
// screen readers find them, and pages without a HUD can still ask for them.

/** Seconds the walking list stays at the start, and the driving keys after getting in. */
const startSeconds = 9;
const entrySeconds = 6;

/** An action and its key caps. */
export type KeyRow = readonly [action: string, ...keys: string[]];

/** What the page can do, which decides the keys worth naming. */
export interface Abilities
{
    /** What the vehicle is called, if there is one. */
    vehicle?: string;
    /** Whether it reverses and recovers like the 4×4. */
    offroad: boolean;
    map: boolean;
    hud: boolean;
}

/** Every key by what it is for, and the few shown after getting in. */
export function keyRows({ vehicle, offroad, map, hud }: Abilities): Record<"walking" | "driving" | "anytime" | "entry", KeyRow[]>
{
    return {
        walking: [
            ["Walk", "W", "A", "S", "D"],
            ["Walk and turn", "↑", "↓", "←", "→"],
            ["Run", "Shift"],
            ["Mouse look and sound", "Click"],
            ...vehicle ? [[`Get in the ${vehicle}, beside it`, "E"] as const] : [],
            ["Back to the start", "R"],
        ],
        driving: [
            ["Throttle", "W", "↑"],
            [offroad ? "Brake, hold for reverse" : "Brake", "S", "↓"],
            ["Steer", "A", "D", "←", "→"],
            ["Handbrake", "Space"],
            ["Cockpit or chase view", "V"],
            [offroad ? "Recover, hold for the road" : "Set it upright", "R"],
            ...map ? [["Map", "N"] as const] : [],
            ["Get out", "E"],
        ],
        anytime: [
            ...hud ? [["More or less HUD", "H"] as const] : [],
            ["Mute", "M"],
            ["Techniques", "Tab"],
            ["Release the mouse", "Esc"],
            ["Show or hide this list", "K"],
        ],
        entry: [
            ["Throttle", "W"],
            [offroad ? "Brake, reverse" : "Brake", "S"],
            ["Steer", "A", "D"],
            ["Handbrake", "Space"],
            ["View", "V"],
            ["Get out", "E"],
            ["All keys", "K"],
        ],
    };
}

/** What the page tells the prompts each frame. */
export interface PromptInput
{
    /** On foot within reach of the vehicle. */
    near: boolean;
    driving: boolean;
    /** Whether the scripted walk or drive is playing. */
    scripted: boolean;
    /** How much of the HUD shows; `off` as well on a page without one. */
    mode: HudMode;
    /** Seconds since the last frame. */
    step: number;
}

/** What shows: at most one of the whole list, the keys after getting in and the prompt to get in. */
export type Prompt = "list" | "entry" | "enter" | undefined;

/** Decides what shows. Only a list someone asked for appears without the HUD or over a scripted run. */
export function createPrompts()
{
    let start = startSeconds;
    let entry = 0;
    let asked = false;
    let driving = false;
    let shown: Prompt;
    return {
        step: (input: PromptInput): Prompt =>
        {
            const drives = input.driving && !input.scripted;
            start = input.near || input.driving ? 0 : Math.max(0, start - input.step);
            entry = !drives ? 0 : driving ? Math.max(0, entry - input.step) : entrySeconds;
            if (drives !== driving) {asked = false;}
            driving = drives;
            const quiet = input.scripted || input.mode === "off";
            const full = !quiet && input.mode === "full";
            if (asked || (full && start > 0)) {shown = "list";}
            else if (full && entry > 0) {shown = "entry";}
            else {shown = !quiet && input.near && !input.driving ? "enter" : undefined;}
            return shown;
        },
        /** Puts the whole list away if it shows, or brings it up. */
        toggle: (): void =>
        {
            asked = shown !== "list";
            start = 0;
            entry = 0;
        },
    };
}

function element(tag: string, className = "", children: (Node | string)[] = []): HTMLElement
{
    const made = document.createElement(tag);
    if (className) {made.className = className;}
    made.append(...children);
    return made;
}

const caps = (keys: readonly string[]): HTMLElement[] => keys.map(key => element("kbd", "", [key]));

function keyList(title: string, rows: readonly KeyRow[]): HTMLElement
{
    const list = element("dl", "", rows.map(([action, ...keys]) => element("div", "", [element("dt", "", [action]), element("dd", "", caps(keys))])));
    return element("section", "", [element("h2", "", [title]), list]);
}

/** Builds the prompts into `root` and wires the page's Controls button. */
export function attachKeyPrompts(root: HTMLElement, button: HTMLButtonElement, abilities: Abilities)
{
    const rows = keyRows(abilities);
    const anytime = (): HTMLElement => keyList("Anytime", rows.anytime);
    const onFoot = element("div", "keys", [keyList("Walking", rows.walking), anytime()]);
    const atWheel = element("div", "keys", [keyList("Driving", rows.driving), anytime()]);
    const strip = element("div", "strip", rows.entry.map(([action, ...keys]) => element("span", "", [...caps(keys), action])));
    // The list for the wheel says the same to a screen reader.
    strip.ariaHidden = "true";
    const enter = element("div", "enter");
    // Announced when it fills, on coming near.
    enter.ariaLive = "polite";
    const enterText = [...caps(["E"]), `Get in the ${abilities.vehicle ?? "vehicle"}`];
    root.append(onFoot, atWheel, strip, enter);

    const prompts = createPrompts();
    let shown: Prompt;
    let worn: LookName | undefined;
    let wasDriving: boolean | undefined;
    const wear = (name: LookName): void =>
    {
        worn = name;
        const look: Look = looks[name];
        const { colours, glow, family, strong, plain } = look;
        const values = { ink: colours.ink, main: colours.main, glow: glow ?? "transparent", face: `"${family}"`, strong: String(strong), plain: String(plain) };
        for (const [key, value] of Object.entries(values)) {root.style.setProperty(`--${key}`, value);}
        loadFace(look).catch((error: unknown) => { console.warn(`Showing the keys without ${family}`, error); });
    };
    const toggle = (): void => { prompts.toggle(); };
    button.addEventListener("click", () =>
    {
        // The keys go back to walking and driving.
        button.blur();
        toggle();
    });
    button.hidden = false;
    return {
        toggle,
        update: (input: PromptInput, look: LookName): void =>
        {
            const next = prompts.step(input);
            if (next && look !== worn) {wear(look);}
            if (next === shown && input.driving === wasDriving) {return;}
            shown = next;
            wasDriving = input.driving;
            onFoot.classList.toggle("shown", next === "list" && !input.driving);
            atWheel.classList.toggle("shown", next === "list" && input.driving);
            onFoot.ariaHidden = String(input.driving);
            atWheel.ariaHidden = String(!input.driving);
            strip.classList.toggle("shown", next === "entry");
            enter.classList.toggle("shown", next === "enter");
            if (next === "enter") {enter.replaceChildren(...enterText);}
            button.ariaExpanded = String(next === "list");
        },
        /** For the checks: what shows now. */
        state: () => shown,
    };
}
