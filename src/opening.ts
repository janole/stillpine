import { showFirstScreen } from "./first-screen.ts";
import { readLook, wearLook } from "./looks.ts";
import { coverPage } from "./scene-cover.ts";
import { opensCards, readScene, scenes } from "./scenes.ts";

// What stands between opening the page and starting the game: the cards, or at once the picture of
// the scene the address names. Any other address goes straight on.

const slot = "stillpine.scene";

/** The scene last played in this browser, where it may remember that. */
function lastScene(): string | undefined
{
    try {return localStorage.getItem(slot) ?? undefined;}
    catch {return undefined;}
}

function remember(id: string): void
{
    try {localStorage.setItem(slot, id);}
    catch {/* The first card is chosen next time. */}
}

async function open(): Promise<void>
{
    const page = document.querySelector("main");
    if (!page) {return;}
    // A scene picked from the cards shares their page load, also after a reload or a visit elsewhere:
    // Back leads to the cards again, and Forward into the scene.
    window.addEventListener("popstate", () => { location.reload(); });
    if (opensCards(location.search)) {await showFirstScreen(page, lastScene());}
    else
    {
        const scene = readScene(location.search);
        if (!scene) {return;}
        void wearLook(page, readLook(new URLSearchParams(location.search).get("look")));
        coverPage(scene);
    }
    const scene = readScene(location.search);
    // A scene without a card can't be the chosen one next time.
    if (scene && scenes.includes(scene)) {remember(scene.id);}
}

/** Resolves once the address says what to open; the game (main.ts) waits for it. */
export const opened: Promise<void> = open();
