import type { Abilities } from "./key-prompts.ts";
import { keyList, keyRows, raceKeys } from "./key-prompts.ts";
import { element } from "./menu-rows.ts";

// The menu's reading pages: every key, and who made what. The full licence texts are at the top of
// index.html and in the files linked here.

/** The keys for driving, walking and anytime, or for the race, from the same table as the prompts. */
export function controlsPanel(abilities: Abilities): HTMLElement
{
    const { walking, driving, anytime } = keyRows(abilities);
    const lists = abilities.race ? [keyList("Racing", raceKeys), keyList("Anytime", anytime)] : [...abilities.vehicle ? [keyList("Driving", driving)] : [], keyList("Walking", walking), keyList("Anytime", anytime)];
    const keys = element("div", "lists", lists);
    // Long enough to scroll in a low window.
    keys.tabIndex = 0;
    keys.role = "region";
    keys.ariaLabel = "All keys";
    return element("div", "controls", [element("h2", "", ["Controls"]), keys]);
}

function link(text: string, href: string): HTMLAnchorElement
{
    const made = element("a", "", [text]);
    made.href = href;
    made.target = "_blank";
    made.rel = "noopener";
    return made;
}

/** Who made Stillpine and what it is built from. */
export function creditsPanel(): HTMLElement
{
    return element("div", "credits", [
        element("h2", "", ["Credits"]),
        element("p", "", [link("Stillpine", "https://github.com/janole/stillpine"), " is made by janole."]),
        element("p", "", ["Drawn with ", link("three.js", "https://threejs.org"), ", driven by ", link("Jolt Physics", "https://github.com/jrouwe/JoltPhysics.js"), "."]),
        element("p", "", ["Bark, gravel, moss and litter come from ", link("ambientCG", "https://ambientcg.com"), " and ", link("Poly Haven", "https://polyhaven.com"), ". The colour of the lake's water follows ", link("Sierra Water", "https://patch.gg/rehan/sierra-water"), " by rehan."]),
        element("p", "", ["The typefaces are ", link("Barlow", "barlow-license.txt"), ", ", link("Overpass", "overpass-license.txt"), " and ", link("Saira", "saira-license.txt"), ", under the SIL Open Font License."]),
    ]);
}
