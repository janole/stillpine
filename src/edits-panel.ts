import type { EditsPlace } from "./edits-address.ts";

// The change log in the panel behind Tab: how much was changed, where it is kept, and Reset.

/** Adds the log to `root` and returns what shows its state. */
export function attachEditsPanel(root: HTMLElement, reset: () => void): (changes: number, place: EditsPlace, refused?: string) => void
{
    const line = document.createElement("p");
    line.className = "edits";
    const text = document.createElement("span");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Reset the forest";
    button.addEventListener("click", () =>
    {
        // Give the keys back to walking.
        button.blur();
        reset();
    });
    line.append(text, " ", button);
    root.append(line);
    const places: Record<EditsPlace, string> = { address: "in the address", browser: "saved in this browser", nowhere: "not saved: too many for the address, and this browser keeps none" };
    return (changes, place, refused) =>
    {
        button.disabled = changes === 0 && !refused;
        if (refused) {text.textContent = `Changes not replayed: ${refused}`;}
        else if (changes) {text.textContent = `${String(changes)} ${changes === 1 ? "change" : "changes"}, ${places[place]}`;}
        else {text.textContent = "Nothing changed";}
    };
}
