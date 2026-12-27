import { element } from "./menu-rows.ts";
import type { SceneCard } from "./scenes.ts";

// A scene's picture over the whole page while the scene loads. It grows out of the chosen card, or
// is there at once on a page opened at a scene, and fades once the game has drawn.

const growSeconds = 0.42;
const fadeSeconds = 0.6;

let cover: HTMLElement | undefined;

function lay(scene: SceneCard): HTMLImageElement
{
    cover?.remove();
    const picture = element("img");
    Object.assign(picture, { src: scene.picture, alt: "" });
    const words = element("p", "words", [element("b", "", [scene.name]), "Starting…", element("i")]);
    words.role = "status";
    cover = element("div", "scene-cover", [picture, words]);
    return picture;
}

/** Covers the page with a scene's picture. */
export function coverPage(scene: SceneCard): void
{
    lay(scene);
    if (cover) {document.querySelector("main")?.append(cover);}
}

/** Grows a card's picture until it covers the page. Resolves when it does. */
export async function growCover(scene: SceneCard, card: HTMLElement): Promise<void>
{
    const { left, top, width, height } = card.getBoundingClientRect();
    const picture = lay(scene);
    // An open dialog lies above everything outside it.
    if (cover) {(card.closest("dialog") ?? document.querySelector("main"))?.append(cover);}
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) {return;}
    cover?.classList.add("growing");
    const growing = picture.animate([
        { left: `${String(left)}px`, top: `${String(top)}px`, width: `${String(width)}px`, height: `${String(height)}px` },
        { left: "0", top: "0", width: "100%", height: "100%" },
    ], { duration: growSeconds * 1000, easing: "cubic-bezier(.3, .7, .2, 1)" });
    // A cut-short animation must not keep the scene from starting.
    await growing.finished.catch(() => undefined);
    cover?.classList.remove("growing");
}

/** Takes the picture away, at once or fading. */
export function uncoverPage(atOnce = false): void
{
    const gone = cover;
    cover = undefined;
    if (!gone) {return;}
    if (atOnce || matchMedia("(prefers-reduced-motion: reduce)").matches)
    {
        gone.remove();
        return;
    }
    gone.style.pointerEvents = "none";
    void gone.animate({ opacity: [1, 0] }, { duration: fadeSeconds * 1000, easing: "ease-in-out", fill: "forwards" }).finished.then(() => { gone.remove(); });
}

/** The picture that covers the page now, to tell it from a later one. */
export function pageCover(): HTMLElement | undefined
{
    return cover;
}
