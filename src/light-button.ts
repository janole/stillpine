import type { DaylightName } from "./daylight.ts";
import { daylights } from "./daylight.ts";

// The button beside the settings that changes the light. It offers the next condition by name, so
// another entry in `daylights` joins the round.

const names = Object.keys(daylights) as DaylightName[];
const labels: Record<DaylightName, string> = { overcast: "Overcast", morning: "Misty morning" };

/** Wires the button to `choose`. `show` puts the condition after the current one on it. */
export function attachLightButton(button: HTMLButtonElement, choose: (name: DaylightName) => void): { show: (current: DaylightName) => void }
{
    let next: DaylightName = "overcast";
    button.addEventListener("click", () =>
    {
        // The keys go back to walking and driving, and Space to the handbrake.
        button.blur();
        choose(next);
    });
    return {
        show: current =>
        {
            next = names[(names.indexOf(current) + 1) % names.length] ?? "overcast";
            button.textContent = labels[next];
            button.title = `Change the light to: ${labels[next].toLowerCase()}`;
        },
    };
}
