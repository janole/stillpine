import { defaultFeel, feelScales, feelSwitches } from "./gait.ts";
import { defaultLook, lookNames, looks, readLook } from "./looks.ts";
import type { ForestColour, Lens, ViewSettings } from "./settings.ts";
import { defaultFov, forestColour, limitedFps, limitedPixels, seasons } from "./settings.ts";
import { eyeHeight } from "./walker.ts";
import type { WaterTechnique } from "./water.ts";
import { readWater, setWaterTechnique, waterControls, waterTechniqueNames, waterTechniques } from "./water.ts";

/** The panel's names for each lake technique and its options; an empty option is the unset state. */
const lakeLabels: Record<WaterTechnique, [string, Record<string, string>]> = {
    waves: ["Waves", { "001": "three fixed", spectrum: "wind spectrum" }],
    displacement: ["Surface", { off: "flat", mesh: "moving mesh" }],
    ripples: ["Ripples", { off: "off", wind: "uniform", gusts: "gusts" }],
    shore: ["Near the bank", { fade: "fade", fetch: "shelter", shoal: "shelter and shoaling" }],
    reflection: ["Reflection", { sky: "sky and bank", planar: "scene mirror" }],
    shallows: ["Shallows", { opaque: "opaque", alpha: "see-through" }],
    refraction: ["Refraction", { off: "off", screen: "bent bed" }],
    preset: ["Water colour", { humic: "brown forest lake", clear: "clear" }],
    bed: ["Lakebed", { "001": "ramp", shelf: "shelf and stones" }],
    stones: ["Stones", { "001": "original", normals: "normals only", worn: "worn shapes", granite: "granite" }],
    gravel: ["Shore gravel", { off: "off", material: "material only", pebbles: "with pebbles" }],
    reeds: ["Reeds", { off: "off", cards: "near", dense: "near and far" }],
    aquatic: ["Underwater plants", { off: "off", sparse: "sparse", full: "full" }],
    fish: ["Fish", { off: "off", on: "on" }],
    disturbances: ["Rings", { "": "from fish", off: "off", rings: "test drops", wakes: "drops and wake" }],
    foam: ["Foam (in review)", { off: "off", local: "local", history: "carried" }],
};


// The settings panel in the page's `#settings` <details>, collapsed until opened: field of view,
// eye height, lake wind and clarity, the lake's techniques (each change rebuilds the scene), the HUD's look, a slider for each part of the head's motion, feel and sound switches and three ways to draw less, applied while
// walking. It changes the settings object in place, so the walkers holding its `walk` see the
// change on their next step, and calls `onChange` for what lives elsewhere (the projection, the
// address).

/** Wires the panel to settings, following camera switches and live forest colour checks. */
export function attachPanel(root: HTMLElement, settings: ViewSettings, onChange: () => void, onRebuild: () => void)
{
    const techniques = lakeSelects(root);
    const input = (name: string): HTMLInputElement =>
    {
        const found = root.querySelector(`input[name="${name}"]`);
        if (!(found instanceof HTMLInputElement)) {throw new Error(`The settings panel needs an input called "${name}".`);}
        return found;
    };
    const fov = input("fov");
    let lens: Lens = "fov";
    const showLens = () =>
    {
        fov.value = String(settings[lens]);
        label(fov, `${settings[lens].toFixed(0)}°`);
    };
    const setLens = (next: Lens) =>
    {
        if (lens === next) {return;}
        lens = next;
        showLens();
    };
    const eye = input("eye");
    const season = root.querySelector<HTMLSelectElement>("select[name=season]");
    if (!season) {throw new Error("The settings panel needs a season selector.");}
    for (const name of seasons) {season.add(new Option(name.charAt(0).toUpperCase() + name.slice(1), name));}
    const look = root.querySelector<HTMLSelectElement>("select[name=look]");
    if (!look) {throw new Error("The settings panel needs a HUD look selector.");}
    for (const name of lookNames) {look.add(new Option(looks[name].title, name));}
    const warmth = input("warmth");
    const greens = input("greens");
    const compare = root.querySelector<HTMLButtonElement>("button[name=compare]");
    if (!compare) {throw new Error("The settings panel needs a forest comparison button.");}
    let saved: ForestColour | undefined;
    const scales = feelScales.map(name => ({ name, slider: input(name) }));
    const switches = feelSwitches.map(name => ({ name, box: input(name) }));
    const water = waterControls.map(name => ({ name, slider: input(name) }));
    const fps = input("fps");
    const rest = input("rest");
    const pixels = input("pixels");

    const show = (): void =>
    {
        look.value = settings.look;
        season.value = settings.forest.season ?? "";
        warmth.value = String(settings.forest.warmth);
        greens.value = String(settings.forest.greens);
        label(warmth, warmth.value);
        label(greens, greens.value);
        compare.textContent = saved ? "Restore" : "Compare";
        compare.disabled = !saved && !settings.forest.season && !settings.forest.warmth && !settings.forest.greens;
        showLens();
        eye.value = String(settings.eye);
        for (const { name, slider } of scales)
        {
            slider.value = String(settings.walk[name]);
            label(slider, settings.walk[name] === 0 ? "off" : `${settings.walk[name].toFixed(1)}×`);
        }
        for (const { name, box } of switches) {box.checked = settings.walk[name];}
        for (const { name, slider } of water)
        {
            slider.value = String(settings.water[name]);
            label(slider, `${settings.water[name].toFixed(2)}×`);
        }
        for (const { name, select } of techniques) {select.value = shownOption(settings, name);}
        fps.checked = settings.fps !== undefined;
        rest.checked = settings.rest;
        pixels.checked = settings.pixels !== undefined;
        label(eye, `${settings.eye.toFixed(2)} m`);
    };
    const applyForest = (next: ForestColour, restore?: ForestColour): void =>
    {
        saved = restore;
        settings.forest = next;
        show();
        onChange();
    };
    root.querySelector("button[name=lively]")?.addEventListener("click", () => { applyForest(forestColour(60, 65, settings.forest.season)); });
    root.querySelector("button[name=resetForest]")?.addEventListener("click", () => { applyForest(forestColour(0, 0)); });
    compare.addEventListener("click", () =>
    {
        if (saved) {applyForest(saved);}
        else {applyForest(forestColour(0, 0), settings.forest);}
    });
    const read = (event: Event): void =>
    {
        if (event.target === season || event.target === warmth || event.target === greens)
        {
            applyForest(forestColour(warmth.valueAsNumber, greens.valueAsNumber, season.value));
            return;
        }
        const technique = techniques.find(({ select }) => select === event.target);
        if (technique)
        {
            setWaterTechnique(settings.water, technique.name, technique.select.value || undefined);
            onRebuild();
            return;
        }
        settings.look = readLook(look.value);
        if (event.target === fov) {settings[lens] = fov.valueAsNumber;}
        settings.eye = eye.valueAsNumber;
        for (const { name, slider } of scales) {settings.walk[name] = slider.valueAsNumber;}
        for (const { name, box } of switches) {settings.walk[name] = box.checked;}
        for (const { name, slider } of water)
        {
            if (event.target === slider) {settings.water[name] = slider.valueAsNumber;}
        }
        // Switching the limit on picks 60; a rate from the address stays while the switch is on.
        settings.fps = fps.checked ? settings.fps ?? limitedFps : undefined;
        settings.rest = rest.checked;
        settings.pixels = pixels.checked ? settings.pixels ?? limitedPixels : undefined;
        show();
        onChange();
    };

    root.addEventListener("input", read);
    root.querySelector("button[name=defaults]")?.addEventListener("click", () =>
    {
        saved = undefined;
        settings.forest = forestColour(0, 0);
        settings.look = defaultLook;
        Object.assign(settings, defaultFov);
        settings.eye = eyeHeight;
        Object.assign(settings.walk, defaultFeel());
        const lake = readWater(null);
        const rebuild = waterTechniqueNames.some(name => settings.water[name] !== lake[name]) || settings.water.original;
        if (rebuild) {settings.water = lake;}
        else {for (const name of waterControls) {settings.water[name] = lake[name];}}
        settings.fps = undefined;
        settings.rest = false;
        settings.pixels = undefined;
        show();
        if (rebuild) {onRebuild();}
        else {onChange();}
    });
    show();
    const setForestColour = (changes: Partial<ForestColour>) =>
    {
        const { season, warmth, greens } = { ...settings.forest, ...changes };
        applyForest(forestColour(warmth, greens, season));
    };
    return { setForestColour, setLens };
}

/** One select per lake technique, built into the panel's `.lake` group. Changing one rebuilds the scene. */
function lakeSelects(root: HTMLElement): { name: WaterTechnique; select: HTMLSelectElement }[]
{
    const group = root.querySelector(".lake");
    if (!group) {throw new Error("The settings panel needs a .lake group for the water techniques.");}
    return waterTechniqueNames.map(name =>
    {
        const [title, names] = lakeLabels[name];
        const label = document.createElement("label");
        label.className = "choice";
        const select = document.createElement("select");
        select.name = name;
        const options = name === "disturbances" ? ["", ...waterTechniques[name]] : waterTechniques[name];
        for (const option of options) {select.add(new Option(names[option] ?? option, option));}
        label.append(title, select);
        group.append(label);
        return { name, select };
    });
}

/** The option in effect: unset techniques draw as their original option, humic for the tint. */
function shownOption(settings: ViewSettings, name: WaterTechnique): string
{
    const option = settings.water[name];
    if (option !== undefined) {return option;}
    if (name === "preset") {return "humic";}
    if (name === "disturbances") {return "";}
    return waterTechniques[name][0];
}

/** Writes the value into the <output> next to an input. */
function label(input: HTMLInputElement, text: string): void
{
    const output = input.parentElement?.querySelector("output");
    if (output) {output.textContent = text;}
}
