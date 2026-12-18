import { defaultFeel, feelScales, feelSwitches } from "./gait.ts";
import type { ViewSettings } from "./settings.ts";
import { defaultFov, limitedFps, limitedPixels } from "./settings.ts";
import { eyeHeight } from "./walker.ts";
import { overcast, waterControls } from "./water.ts";

// The settings panel in the page's `#settings` <details>, collapsed until opened: field of view,
// eye height, lake wind and clarity, a slider for each part of the head's motion, feel and sound switches and three ways to draw less, applied while
// walking. It changes the settings object in place, so the walkers holding its `walk` see the
// change on their next step, and calls `onChange` for what lives elsewhere (the projection, the
// address).

/** Wires the panel's inputs to `settings`, starting from their current values. */
export function attachPanel(root: HTMLElement, settings: ViewSettings, onChange: () => void): void
{
    const input = (name: string): HTMLInputElement =>
    {
        const found = root.querySelector(`input[name="${name}"]`);
        if (!(found instanceof HTMLInputElement)) {throw new Error(`The settings panel needs an input called "${name}".`);}
        return found;
    };
    const fov = input("fov");
    const eye = input("eye");
    const scales = feelScales.map(name => ({ name, slider: input(name) }));
    const switches = feelSwitches.map(name => ({ name, box: input(name) }));
    const water = waterControls.map(name => ({ name, slider: input(name) }));
    const fps = input("fps");
    const rest = input("rest");
    const pixels = input("pixels");

    const show = (): void =>
    {
        fov.value = String(settings.fov);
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
        fps.checked = settings.fps !== undefined;
        rest.checked = settings.rest;
        pixels.checked = settings.pixels !== undefined;
        label(fov, `${settings.fov.toFixed(0)}°`);
        label(eye, `${settings.eye.toFixed(2)} m`);
    };
    const read = (event: Event): void =>
    {
        settings.fov = fov.valueAsNumber;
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
        settings.fov = defaultFov;
        settings.eye = eyeHeight;
        Object.assign(settings.walk, defaultFeel());
        for (const name of waterControls) {settings.water[name] = overcast[name];}
        settings.fps = undefined;
        settings.rest = false;
        settings.pixels = undefined;
        show();
        onChange();
    });
    show();
}

/** Writes the value into the <output> next to an input. */
function label(input: HTMLInputElement, text: string): void
{
    const output = input.parentElement?.querySelector("output");
    if (output) {output.textContent = text;}
}
