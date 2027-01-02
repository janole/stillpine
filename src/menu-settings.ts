import type { DaylightName } from "./daylight.ts";
import type { FeelScale } from "./gait.ts";
import { defaultFeel, feelScales } from "./gait.ts";
import { hudModes, readMode } from "./hud-modes.ts";
import { defaultLook, lookNames, looks, readLook } from "./looks.ts";
import type { Row, SliderSpec } from "./menu-rows.ts";
import { actionRow, button, choiceRow, element, sliderRow, switchRow } from "./menu-rows.ts";
import type { Precipitation, PrecipitationKind } from "./precipitation.ts";
import { intensityRange, toIntensity } from "./precipitation.ts";
import type { ForestFloor, Quality, Undergrowth } from "./quality.ts";
import { forestFloors, qualities, undergrowths } from "./quality.ts";
import type { ForestColour, Lens, Pixels, ViewSettings } from "./settings.ts";
import { defaultFov, defaultHudSize, eyeRange, forestColour, fovRange, hudSizeRange, limitedFps, seasons } from "./settings.ts";
import { eyeHeight } from "./walker.ts";
import { waterControls, waterLimits } from "./water.ts";

// The menu's Settings: every player setting in tabs, applied while the game waits. It changes the
// settings object in place, so the walkers holding its `walk` see the change on their next step,
// and calls `apply` for what lives elsewhere (the projection, the address). The lake's techniques,
// which rebuild the scene, are on the switchboard behind Tab (lake-switches.ts).

/** What the page offers, which decides the settings worth showing. */
export interface SettingsPage
{
    /** Whether a vehicle with its own lenses, the 4×4 or the quad, is in the scene. */
    offroad: boolean;
    hud: boolean;
    map: boolean;
    /** The lens in use, so the field of view changes the picture on screen. */
    lens: () => Lens;
    /** Whether the HUD would show now if it is on. */
    hudInView: () => boolean;
    apply: () => void;
    /** Light and rain, on a page that has any. */
    weather?: {
        /** What Defaults goes back to. */
        own: Pick<ViewSettings, "light" | "precipitation">;
        /** Changes the light; resolves once a frame shows it. */
        setLight: (name: DaylightName) => Promise<void>;
    };
    /** How finely the scene is drawn, if it is one of the levels. */
    quality: () => Quality | undefined;
    /** Changes it; resolves once a frame shows it. */
    setQuality: (level: Quality) => Promise<void>;
    /** Whether puddles come with the rain, and whether the quality draws any. */
    puddles: { shown: () => boolean; available: () => boolean };
    setPuddles: (on: boolean) => void;
    /** How much grows on the forest floor, and whether the quality draws any. */
    undergrowth: { shown: () => Undergrowth | undefined; available: () => boolean };
    /** Changes it; resolves once a frame shows it. */
    setUndergrowth: (amount: Undergrowth) => Promise<void>;
    /** What the forest floor is made of, on a page with a forest. */
    forestFloor?: { shown: () => ForestFloor; set: (floor: ForestFloor) => Promise<void> };
    /** Puts quality, undergrowth, forest floor and puddles back. */
    resetQuality: () => void;
    muted: () => boolean;
    setMuted: (muted: boolean) => void;
}

const feelTitles: Record<FeelScale, string> = {
    bob: "Step travel", anchor: "Gaze held ahead", nod: "Nod", roll: "Roll and lean", spring: "Head spring", surge: "Speed change in a step",
};
/** The resolutions offered, by the option's name; the numbers are device pixels per CSS pixel. */
const resolutions = { auto: "auto", full: "full", medium: 1.5, low: 1 } as const satisfies Record<string, Pixels>;
type ResolutionName = keyof typeof resolutions;
const resolutionNames = Object.keys(resolutions) as ResolutionName[];
const floorTitles: Record<ForestFloor, string> = { duff: "Needles", "001": "Mossy" };
const waterTitles = { wind: "Lake wind", clarity: "Lake darkness" };

/** Builds the panel. `refresh` shows the settings again after something else changed them. */
export function createSettingsPanel(settings: ViewSettings, page: SettingsPage)
{
    /** The forest's colour while Compare shows the plain one. */
    let saved: ForestColour | undefined;
    const always = (): boolean => true;
    const { weather, forestFloor } = page;
    const setForest = (next: ForestColour, restore?: ForestColour): void =>
    {
        saved = restore;
        settings.forest = next;
        page.apply();
    };
    const tinted = (): boolean => !!settings.forest.season || !!settings.forest.warmth || !!settings.forest.greens;
    const lensRow = (name: string, title: string, lens: () => Lens): Row => sliderRow({
        name, title, ...fovRange, step: 1,
        text: value => `${value.toFixed(0)}°`,
        get: () => settings[lens()],
        set: value =>
        {
            settings[lens()] = value;
            page.apply();
        },
        picture: () => lens() === page.lens(),
    });
    const forestRow = (name: "warmth" | "greens", title: string): Row => sliderRow({
        name, title, min: -100, max: 100, step: 1, text: String,
        get: () => settings.forest[name],
        set: value => { setForest({ ...settings.forest, [name]: value }); },
        picture: always,
    });
    const waterRow = (name: typeof waterControls[number]): Row => sliderRow({
        name, title: waterTitles[name], min: 0, max: waterLimits[name], step: 0.01,
        text: value => `${value.toFixed(2)}×`,
        get: () => settings.water[name],
        set: value =>
        {
            settings.water[name] = value;
            page.apply();
        },
        picture: always,
    });
    /** A row for a value that lives directly in the settings. */
    const slider = (name: "eye" | "hudSize", spec: Pick<SliderSpec, "title" | "min" | "max" | "step" | "text" | "picture">): Row => sliderRow({
        ...spec, name,
        get: () => settings[name],
        set: value =>
        {
            settings[name] = value;
            page.apply();
        },
    });
    const feelSwitch = (name: "momentum" | "ease" | "footsteps" | "ambience", title: string): Row => switchRow({
        name, title,
        get: () => settings.walk[name],
        set: value =>
        {
            settings.walk[name] = value;
            page.apply();
        },
    });

    const setPrecipitation = (changes: Partial<Precipitation>): void =>
    {
        settings.precipitation = { ...settings.precipitation, ...changes };
        page.apply();
    };

    const pages: Record<string, (Row | string)[]> = {
        Picture: [
            choiceRow({
                name: "quality", title: "Quality", options: qualities.map(name => [name, name.charAt(0).toUpperCase() + name.slice(1)] as const),
                get: () => page.quality() ?? "",
                set: value => page.setQuality(value as Quality),
                picture: always,
            }),
            choiceRow({
                name: "undergrowth", title: "Undergrowth", options: undergrowths.map(name => [name, name.charAt(0).toUpperCase() + name.slice(1)] as const),
                get: () => page.undergrowth.shown() ?? "",
                set: value => page.setUndergrowth(value as Undergrowth),
                picture: always,
                unavailable: () => page.undergrowth.available() ? undefined : "Not drawn at Low quality",
            }),
            ...weather ? [choiceRow({ name: "light", title: "Light", options: [["sunny", "Sunny"], ["morning", "Misty morning"], ["overcast", "Overcast"], ["rainy", "Rainy"], ["changing", "Changing"]], get: () => settings.light, set: value => weather.setLight(value as DaylightName), picture: always }),
                choiceRow({
                    name: "precipitation", title: "Precipitation", options: [["off", "Off"], ["rain", "Rain"], ["snow", "Snow"]],
                    get: () => settings.precipitation.kind,
                    set: value => { setPrecipitation({ kind: value as PrecipitationKind }); },
                    picture: always,
                }),
                sliderRow({
                    name: "intensity", title: "Intensity", ...intensityRange, step: 0.01,
                    text: value => `${String(Math.round(100 * value))} %`,
                    get: () => settings.precipitation.intensity,
                    set: value => { setPrecipitation({ intensity: toIntensity(value) }); },
                    picture: () => settings.precipitation.kind !== "off",
                })] : [],
            switchRow({
                name: "puddles", title: "Puddles in rain",
                get: page.puddles.shown,
                set: page.setPuddles,
                picture: () => settings.precipitation.kind === "rain",
                unavailable: () => page.puddles.available() ? undefined : "Not drawn at Low quality",
            }),
            lensRow("fov", "Field of view", page.lens),
            "Forest",
            ...forestFloor ? [choiceRow({
                name: "forestFloor", title: "Forest floor", options: forestFloors.map(name => [name, floorTitles[name]] as const),
                get: forestFloor.shown,
                set: value => forestFloor.set(value as ForestFloor),
                picture: always,
            })] : [],
            choiceRow({
                name: "season", title: "Season", options: [["", "Current"], ...seasons.map(name => [name, name.charAt(0).toUpperCase() + name.slice(1)] as const)],
                get: () => settings.forest.season ?? "",
                set: value => { setForest(forestColour(settings.forest.warmth, settings.forest.greens, value)); },
                picture: always,
            }),
            forestRow("warmth", "Forest warmth"),
            forestRow("greens", "Green intensity"),
            actionRow("Forest colour", [
                { name: "lively", label: () => "Warm & lively", act: () => { setForest(forestColour(60, 65, settings.forest.season)); }, picture: true },
                {
                    name: "compare", label: () => saved ? "Restore" : "Compare", enabled: () => !!saved || tinted(), picture: true,
                    act: () =>
                    {
                        if (saved) {setForest(saved);}
                        else if (tinted()) {setForest(forestColour(0, 0), settings.forest);}
                    },
                },
                { name: "resetForest", label: () => "Reset", act: () => { setForest(forestColour(0, 0)); }, picture: true },
            ]),
            "Lake",
            ...waterControls.map(waterRow),
            "Drawing",
            choiceRow({
                name: "pixels", title: "Resolution", options: resolutionNames.map(name => [name, name.charAt(0).toUpperCase() + name.slice(1)] as const),
                get: () => resolutionNames.find(name => resolutions[name] === settings.pixels) ?? "",
                set: value =>
                {
                    settings.pixels = resolutions[value as ResolutionName];
                    page.apply();
                },
                picture: always,
            }),
            switchRow({
                name: "fps", title: "Limit to 60 fps",
                get: () => settings.fps !== undefined,
                set: value =>
                {
                    // A limit from the address stays while it is on.
                    settings.fps = value ? settings.fps ?? limitedFps : undefined;
                    page.apply();
                },
            }),
            switchRow({
                name: "rest", title: "30 fps standing still",
                get: () => settings.rest,
                set: value =>
                {
                    settings.rest = value;
                    page.apply();
                },
            }),
        ],
        Walking: [
            slider("eye", { title: "Eye height", ...eyeRange, step: 0.01, text: value => `${value.toFixed(2)} m`, picture: () => page.lens() === "fov" }),
            ...feelScales.map(name => sliderRow({
                name, title: feelTitles[name], min: 0, max: 2, step: 0.1,
                text: value => value === 0 ? "off" : `${value.toFixed(1)}×`,
                get: () => settings.walk[name],
                set: value =>
                {
                    settings.walk[name] = value;
                    page.apply();
                },
            })),
            feelSwitch("momentum", "Momentum"),
            feelSwitch("ease", "Ease the eye over steps"),
        ],
        ...page.offroad && {
            Driving: [
                lensRow("chaseFov", "Field of view, chase", () => "chaseFov"),
                lensRow("cockpitFov", "Field of view, cockpit", () => "cockpitFov"),
            ],
        },
        Sound: [
            switchRow({ name: "sound", title: "Sound", get: () => !page.muted(), set: value => { page.setMuted(!value); } }),
            feelSwitch("footsteps", "Footsteps"),
            feelSwitch("ambience", "Forest ambience"),
        ],
        HUD: [
            choiceRow({
                name: "look", title: "Look", options: lookNames.map(name => [name, looks[name].title] as const),
                get: () => settings.look,
                set: value =>
                {
                    settings.look = readLook(value);
                    page.apply();
                },
                picture: page.hudInView,
            }),
            ...page.hud ? [
                choiceRow({
                    name: "hud", title: "While driving", options: hudModes.map(name => [name, name.charAt(0).toUpperCase() + name.slice(1)] as const),
                    get: () => settings.hud,
                    set: value =>
                    {
                        settings.hud = readMode(value);
                        page.apply();
                    },
                    picture: page.hudInView,
                }),
                ...page.map ? [switchRow({
                    name: "hudMap", title: "Map",
                    get: () => settings.hudMap,
                    set: value =>
                    {
                        settings.hudMap = value;
                        page.apply();
                    },
                    picture: page.hudInView,
                })] : [],
                slider("hudSize", { title: "Size", ...hudSizeRange, step: 5, text: value => `${String(value)} %`, picture: page.hudInView }),
            ] : [],
        ],
    };

    const status = element("p", "status");
    status.role = "status";
    const rows: Row[] = [];
    const sheets = Object.entries(pages).map(([title, content], i) =>
    {
        const tab = button(title);
        tab.id = `menu-tab-${String(i)}`;
        tab.role = "tab";
        const sheet = element("div", "sheet", content.map(item =>
        {
            if (typeof item === "string") {return element("h3", "", [item]);}
            rows.push(item);
            return item.element;
        }));
        sheet.id = `menu-sheet-${String(i)}`;
        sheet.role = "tabpanel";
        sheet.setAttribute("aria-labelledby", tab.id);
        tab.setAttribute("aria-controls", sheet.id);
        return { title, tab, sheet };
    });
    const pick = (chosen: HTMLElement): void =>
    {
        for (const { tab, sheet } of sheets)
        {
            const here = tab === chosen;
            tab.ariaSelected = String(here);
            tab.tabIndex = here ? 0 : -1;
            sheet.hidden = !here;
        }
    };
    const tabs = element("div", "tabs", sheets.map(({ tab }) => tab));
    tabs.role = "tablist";
    for (const { tab } of sheets) {tab.addEventListener("click", () => { pick(tab); });}
    if (sheets[0]) {pick(sheets[0].tab);}
    // Shown only where the rows above it have nothing to change on screen.
    const note = element("p", "note", ["The HUD shows while driving."]);
    if (page.hud) {sheets.at(-1)?.sheet.append(note);}

    const refresh = (): void =>
    {
        for (const row of rows) {row.refresh();}
        note.hidden = page.hudInView();
    };
    const defaults = (): void =>
    {
        settings.look = defaultLook;
        settings.hud = "full";
        settings.hudMap = true;
        settings.hudSize = defaultHudSize;
        Object.assign(settings, defaultFov);
        settings.eye = eyeHeight;
        settings.precipitation = { ...weather?.own.precipitation ?? settings.precipitation };
        page.resetQuality();
        Object.assign(settings.walk, defaultFeel());
        for (const name of waterControls) {settings.water[name] = 1;}
        settings.fps = undefined;
        settings.rest = false;
        settings.pixels = "auto";
        page.setMuted(false);
        setForest(forestColour(0, 0));
        if (weather && settings.light !== weather.own.light) {void weather.setLight(weather.own.light);}
        refresh();
    };
    const reset = button("Defaults", defaults);
    reset.name = "defaults";
    reset.title = "Put every setting in all tabs back";
    const panel = element("div", "settings", [element("header", "", [element("h2", "", ["Settings"]), status, reset]), tabs, ...sheets.map(({ sheet }) => sheet)]);
    // After the control's own listener: one setting may show in several rows.
    panel.addEventListener("input", refresh);
    // A radio button's click comes before its input, when the setting still has the old value.
    panel.addEventListener("click", event => { if (event.target instanceof HTMLButtonElement) {refresh();} });
    refresh();
    return {
        panel,
        refresh,
        /** Says what the page is busy with, or nothing. */
        say: (text: string): void => { status.textContent = text; },
        setForestColour: (changes: Partial<ForestColour>): void =>
        {
            const { season, warmth, greens } = { ...settings.forest, ...changes };
            setForest(forestColour(warmth, greens, season));
            refresh();
        },
    };
}
