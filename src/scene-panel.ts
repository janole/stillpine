import { element } from "./menu-rows.ts";
import { createSceneCards } from "./scene-cards.ts";
import { growCover, uncoverPage } from "./scene-cover.ts";
import { sceneGroups, scenes, sceneSearch } from "./scenes.ts";

// The menu's Scenes: the same cards as on the first screen. The dense north road is part of the
// trees and their colliders, so another scene is another page load; the picture that grows from the
// card stays until the new page shows it too.

/** Milliseconds after which a page that is still here takes choices again: loading the next one was stopped or failed. */
const givenUp = 10_000;

/** Builds the panel; `playing` is the scene that is on, if the page is one. */
export function createScenePanel(playing: string | undefined)
{
    const about = element("p", "about");
    const cards = createSceneCards(sceneGroups, scenes, {
        chosen: scene => { about.textContent = `${scene.about}. ${scene.id === playing ? "Starts again from the beginning." : "Ends the current scene."}`; },
        start: (scene, from) =>
        {
            const dialog = from.closest("dialog");
            // A second click must not start another scene.
            if (dialog) {dialog.inert = true;}
            void growCover(scene, from).then(() =>
            {
                location.assign(location.pathname + sceneSearch(location.search, scene.id));
                setTimeout(() =>
                {
                    if (dialog) {dialog.inert = false;}
                    uncoverPage(true);
                }, givenUp);
            });
        },
    }, playing);
    // The browser may bring this page back as it was left, mid-change and with the old mute.
    window.addEventListener("pageshow", ({ persisted }) => { if (persisted && cards.element.closest("dialog")?.inert) {location.reload();} });
    const panel = element("div", "scene-panel", [element("h2", "", ["Scenes"]), cards.element, about, element("p", "note", ["A scene brings its own light and rain. Your other settings stay."])]);
    return { panel, show: (): void => { cards.choose(playing); } };
}
