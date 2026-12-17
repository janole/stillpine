import type { ViewSettings } from "./settings.ts";
import { defaultFov } from "./settings.ts";
import { eyeHeight } from "./walker.ts";

// The settings panel in the page's `#settings` <details>, collapsed until opened: field of view,
// eye height, head bob and two feel switches, applied while walking. It changes the settings
// object in place, so the walkers holding its `walk` see the change on their next step, and calls
// `onChange` for what lives elsewhere (the projection, the address).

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
    const bob = input("bob");
    const momentum = input("momentum");
    const ease = input("ease");

    const show = (): void =>
    {
        fov.value = String(settings.fov);
        eye.value = String(settings.eye);
        bob.value = String(settings.walk.bob);
        momentum.checked = settings.walk.momentum;
        ease.checked = settings.walk.ease;
        label(fov, `${settings.fov.toFixed(0)}°`);
        label(eye, `${settings.eye.toFixed(2)} m`);
        label(bob, settings.walk.bob === 0 ? "off" : `${settings.walk.bob.toFixed(1)}×`);
    };
    const read = (): void =>
    {
        settings.fov = fov.valueAsNumber;
        settings.eye = eye.valueAsNumber;
        settings.walk.bob = bob.valueAsNumber;
        settings.walk.momentum = momentum.checked;
        settings.walk.ease = ease.checked;
        show();
        onChange();
    };

    root.addEventListener("input", read);
    root.querySelector("button[name=defaults]")?.addEventListener("click", () =>
    {
        settings.fov = defaultFov;
        settings.eye = eyeHeight;
        settings.walk.bob = 1;
        settings.walk.momentum = true;
        settings.walk.ease = true;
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
