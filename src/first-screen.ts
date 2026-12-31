import { createBoard, fxSearch, readFx } from "./fx.ts";
import { readLook, wearLook } from "./looks.ts";
import { createMenu } from "./menu.ts";
import { controlsPanel, creditsPanel } from "./menu-pages.ts";
import { button, element } from "./menu-rows.ts";
import { createSettingsPanel } from "./menu-settings.ts";
import { keepMuted, readMuted } from "./mute.ts";
import { createQuality } from "./quality.ts";
import { searchText } from "./query.ts";
import { createSceneCards } from "./scene-cards.ts";
import { growCover } from "./scene-cover.ts";
import type { SceneCard } from "./scenes.ts";
import { sceneGroups, scenes, sceneSearch } from "./scenes.ts";
import { readSettings, viewSearch } from "./settings.ts";
import { techniques } from "./techniques.ts";

// The first screen: the scenes as cards over a soft picture of the chosen one. The game's code
// loads meanwhile and waits for the choice, so starting needs no second page load. Its Settings are
// the game's own, written to the address before anything is drawn, so a slow machine can lower the
// quality first; light and rain are missing there, since every scene brings its own.

/** The settings, controls and credits in the pause menu's shell. */
function createFirstMenu(page: HTMLElement)
{
    const settings = readSettings(location.search);
    const board = createBoard(techniques, readFx(techniques, location.search), "webgpu");
    const quality = createQuality(board, settings);
    const apply = (): void =>
    {
        const query = new URLSearchParams(fxSearch(techniques, viewSearch(location.search, settings), board.choice()));
        // Without it a link with settings opens the plain walk, as it always did.
        query.delete("scene");
        history.replaceState(history.state, "", location.pathname + searchText(new URLSearchParams([["scene", ""], ...query])) + location.hash);
        void wearLook(page, settings.look);
    };
    const { panel, refresh } = createSettingsPanel(settings, {
        offroad: true, hud: true, map: true,
        lens: () => "fov",
        hudInView: () => false,
        apply,
        quality: quality.level,
        setQuality: level =>
        {
            quality.choose(level);
            apply();
            return Promise.resolve();
        },
        puddles: quality.puddles,
        setPuddles: on =>
        {
            quality.setPuddles(on);
            apply();
        },
        undergrowth: quality.undergrowth,
        setUndergrowth: amount =>
        {
            quality.setUndergrowth(amount);
            apply();
            return Promise.resolve();
        },
        forestFloor: {
            shown: quality.forestFloor,
            set: floor =>
            {
                quality.setForestFloor(floor);
                apply();
                return Promise.resolve();
            },
        },
        resetQuality: quality.reset,
        muted: readMuted,
        setMuted: keepMuted,
    });
    // There is no picture behind the menu to make way for.
    panel.addEventListener("picture", event => { event.stopPropagation(); });
    const dialog = element("dialog", "menu");
    dialog.ariaLabel = "Settings";
    dialog.tabIndex = -1;
    page.append(dialog);
    const menu = createMenu(dialog, [
        { id: "scenes", title: "Scenes", act: () => { menu.close(); } },
        { id: "settings", title: "Settings", panel, show: refresh },
        { id: "controls", title: "Controls", panel: controlsPanel({ vehicle: "4×4", offroad: true, map: true, hud: true, axe: true }) },
        { id: "credits", title: "Credits", panel: creditsPanel() },
    ], "settings", { opened: () => undefined, closed: () => undefined }, "back to the scenes");
    return { open: menu.open, remove: (): void => { dialog.remove(); } };
}

/** Shows the cards, `last` chosen, until one is started. Its address is then in place and its picture over the page. */
export function showFirstScreen(page: HTMLElement, last: string | undefined): Promise<void>
{
    let started: () => void = () => undefined;
    const promise = new Promise<void>(resolve => { started = resolve; });
    void wearLook(page, readLook(new URLSearchParams(location.search).get("look")));
    const menu = createFirstMenu(page);
    const settings = button("Settings", menu.open);
    settings.className = "link";
    const behind = new Map(scenes.map(scene =>
    {
        const picture = element("img");
        Object.assign(picture, { src: scene.picture, alt: "" });
        return [scene.id, picture];
    }));
    const start = async (scene: SceneCard, from: HTMLElement): Promise<void> =>
    {
        screen.inert = true;
        await growCover(scene, from);
        history.pushState(null, "", location.pathname + sceneSearch(location.search, scene.id));
        screen.remove();
        menu.remove();
        document.removeEventListener("keydown", wake);
        started();
    };
    const cards = createSceneCards(sceneGroups, scenes, {
        chosen: ({ id }) => { for (const [name, picture] of behind) {picture.classList.toggle("on", name === id);} },
        start: (scene, from) => { void start(scene, from); },
    });
    const keys = (...caps: string[]): HTMLElement[] => caps.map(cap => element("kbd", "", [cap]));
    const backdrop = element("div", "backdrop", [...behind.values()]);
    const screen = element("section", "first-screen", [
        backdrop,
        element("header", "", [element("h1", "", ["Stillpine"]), element("p", "", ["Choose a scene"]), settings]),
        cards.element,
        element("p", "hint", [...keys("←", "→", "↑", "↓"), " choose ", ...keys("Enter"), " or click to start"]),
    ]);
    screen.ariaLabel = "Choose a scene";
    screen.addEventListener("keydown", event =>
    {
        if (event.metaKey || event.ctrlKey || event.altKey) {return;}
        if (event.target === settings && (event.key === "ArrowDown" || event.key === "ArrowLeft")) {cards.focus();}
        else if (event.target !== settings && event.key === "ArrowUp")
        {
            settings.focus();
            screen.scrollTo({ top: 0 });
        }
        else {return;}
        event.preventDefault();
    });
    // The keys work from the start, and after a click beside the cards.
    const wake = (event: KeyboardEvent): void =>
    {
        if (event.target !== document.body || !event.key.startsWith("Arrow") || document.querySelector("dialog[open]")) {return;}
        event.preventDefault();
        cards.focus();
    };
    document.addEventListener("keydown", wake);
    cards.choose(last);
    page.append(screen);
    cards.focus();
    return promise;
}
