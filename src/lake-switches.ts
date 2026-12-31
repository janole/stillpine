import type { WaterConditions, WaterTechnique } from "./water.ts";
import { readWater, setWaterTechnique, waterTechniqueNames, waterTechniques } from "./water.ts";

// The lake's techniques on the switchboard behind Tab: comparisons for whoever works on the scene,
// not settings for a walk. They live in `?water=` rather than on the board (fx.ts), and each change
// rebuilds the scene from the new address.

/** The names of each technique and its options; an empty option is the unset state. */
const labels: Record<WaterTechnique, [string, Record<string, string>]> = {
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
    gravel: ["Shore gravel", { off: "off", material: "material only", pebbles: "with pebbles", shores: "gravel, peat and beaches" }],
    reeds: ["Reeds", { off: "off", cards: "near", dense: "near and far" }],
    aquatic: ["Underwater plants", { off: "off", sparse: "sparse", full: "full" }],
    fish: ["Fish", { off: "off", on: "on" }],
    disturbances: ["Rings", { "": "from fish", off: "off", rings: "test drops", wakes: "drops and wake" }],
    foam: ["Foam (in review)", { off: "off", local: "local", history: "carried" }],
};

/** The option in effect: unset techniques draw as their original option, humic for the tint. */
function shownOption(water: WaterConditions, name: WaterTechnique): string
{
    const option = water[name];
    if (option !== undefined) {return option;}
    if (name === "preset") {return "humic";}
    if (name === "disturbances") {return "";}
    return waterTechniques[name][0];
}

/** Adds one select per technique to `root`, closed until opened, and a button back to the recommended lake. */
export function attachLakeSwitches(root: HTMLElement, water: WaterConditions, rebuild: () => void): void
{
    const group = document.createElement("details");
    const title = document.createElement("summary");
    title.textContent = "Lake (reloads)";
    const table = document.createElement("table");
    for (const name of waterTechniqueNames)
    {
        const [text, names] = labels[name];
        const row = table.insertRow();
        const head = document.createElement("th");
        const label = document.createElement("label");
        label.textContent = text;
        label.htmlFor = `lake-${name}`;
        head.append(label);
        const select = document.createElement("select");
        select.id = label.htmlFor;
        select.name = name;
        const options = name === "disturbances" ? ["", ...waterTechniques[name]] : waterTechniques[name];
        for (const option of options) {select.add(new Option(names[option] ?? option, option));}
        select.value = shownOption(water, name);
        select.addEventListener("change", () =>
        {
            setWaterTechnique(water, name, select.value || undefined);
            rebuild();
        });
        row.append(head);
        row.insertCell().append(select);
    }
    const reset = document.createElement("button");
    reset.type = "button";
    reset.textContent = "Recommended lake";
    reset.addEventListener("click", () =>
    {
        const { wind, clarity } = water;
        const recommended = readWater(null, water.sky);
        for (const name of waterTechniqueNames) {setWaterTechnique(water, name, recommended[name]);}
        Object.assign(water, { ...recommended, wind, clarity, original: undefined });
        rebuild();
    });
    group.append(title, table, reset);
    root.append(group);
}
