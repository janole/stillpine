import { button, element } from "./menu-rows.ts";
import type { SceneCard, SceneGroup } from "./scenes.ts";

// The scenes as cards, on the first screen and in the pause menu. Each group is one row of cards of
// a fixed size, which scrolls sideways once it is full; more groups add rows, and whatever holds
// them scrolls down. One card is chosen: pointing at it or the arrow keys choose, a click or Enter
// starts. The styles are in scenes.css. Knows nothing about what a scene is made of.

/** What the page does with a card. */
export interface CardHooks
{
    chosen?: (card: SceneCard) => void;
    /** `from` is the card, so its picture can grow from there. */
    start: (card: SceneCard, from: HTMLElement) => void;
}

/** Milliseconds without a wheel event after which the next one is a new turn. */
const wheelPause = 200;
/** Pixels in a line, for wheels that count in lines. */
const lineHeight = 32;

/** Turns the wheel along a row while it has cards left that way; otherwise the page has it. A turn stays with whatever it began on. */
function wheelAlong(root: HTMLElement): void
{
    let last = -Infinity;
    let row: Element | null = null;
    root.addEventListener("wheel", event =>
    {
        // A trackpad's sideways swipe scrolls the row by itself.
        if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {return;}
        if (event.timeStamp - last > wheelPause)
        {
            const under = event.target instanceof Element ? event.target.closest(".cards") : null;
            const left = !under ? 0 : event.deltaY < 0 ? under.scrollLeft : under.scrollWidth - under.clientWidth - under.scrollLeft;
            row = left > 1 ? under : null;
        }
        last = event.timeStamp;
        if (!row) {return;}
        event.preventDefault();
        row.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? lineHeight : 1);
    }, { passive: false });
}

/** Builds the rows, leaving out groups without cards. `playing` marks the scene that is on. */
export function createSceneCards(groups: readonly SceneGroup[], scenes: readonly SceneCard[], hooks: CardHooks, playing?: string)
{
    const cards = new Map<HTMLButtonElement, SceneCard>();
    const rows = groups.map(({ id, title }) =>
    {
        const row = scenes.filter(({ group }) => group === id).map(scene =>
        {
            const picture = element("img");
            Object.assign(picture, { src: scene.picture, alt: "", draggable: false });
            const made = button("");
            made.className = "card";
            made.dataset.scene = scene.id;
            made.append(picture, element("span", "words", [element("b", "", [scene.name]), element("small", "", [scene.about])]));
            if (scene.id === playing) {made.append(element("span", "here", ["Playing now"]));}
            cards.set(made, scene);
            return made;
        });
        return { title, row };
    }).filter(({ row }) => row.length > 0);
    const root = element("div", "scenes", rows.map(({ title, row }) =>
    {
        const group = element("section", "group", [element("h3", "", [title]), element("div", "cards", row)]);
        group.ariaLabel = title;
        return group;
    }));
    let current: HTMLButtonElement | undefined;

    const choose = (next: HTMLButtonElement | undefined): void =>
    {
        const scene = next && cards.get(next);
        if (!scene || next === current) {return;}
        current = next;
        for (const made of cards.keys())
        {
            made.classList.toggle("chosen", made === next);
            // One stop for Tab; the arrow keys go from card to card.
            made.tabIndex = made === next ? 0 : -1;
        }
        hooks.chosen?.(scene);
    };
    const reveal = (): void => { current?.scrollIntoView({ block: "nearest", inline: "nearest" }); };
    /** Brings the chosen card into view and gives it the keys. */
    const focus = (): void =>
    {
        current?.focus({ preventScroll: true });
        reveal();
    };
    const middle = (made: Element): number =>
    {
        const { left, width } = made.getBoundingClientRect();
        return left + width / 2;
    };
    /** The card an arrow key leads to: along the row, or the nearest one in the next row. */
    const neighbour = (from: HTMLButtonElement, key: string): HTMLButtonElement | undefined =>
    {
        const at = rows.findIndex(({ row }) => row.includes(from));
        const row = rows[at]?.row ?? [];
        const by = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
        if (key === "ArrowLeft" || key === "ArrowRight") {return row[row.indexOf(from) + by];}
        const here = middle(from);
        return [...rows[at + by]?.row ?? []].sort((a, b) => Math.abs(middle(a) - here) - Math.abs(middle(b) - here))[0];
    };
    const under = (event: Event): HTMLButtonElement | undefined => [...cards.keys()].find(made => event.target instanceof Node && made.contains(event.target));

    root.addEventListener("keydown", event =>
    {
        const from = under(event);
        if (!from || !event.key.startsWith("Arrow") || event.metaKey || event.ctrlKey || event.altKey) {return;}
        const next = neighbour(from, event.key);
        // At an edge the key is left to whatever is around the cards.
        if (!next) {return;}
        event.preventDefault();
        event.stopPropagation();
        choose(next);
        focus();
    });
    root.addEventListener("focusin", event => { choose(under(event)); });
    root.addEventListener("pointermove", event =>
    {
        const made = under(event);
        // Cards that scroll under a resting pointer do not take the choice.
        if (!made || !event.movementX && !event.movementY || made === document.activeElement) {return;}
        choose(made);
        made.focus({ preventScroll: true });
    });
    root.addEventListener("click", event =>
    {
        const made = under(event);
        const scene = made && cards.get(made);
        if (!scene) {return;}
        choose(made);
        hooks.start(scene, made);
    });
    wheelAlong(root);

    return {
        element: root,
        /** Chooses a scene by its id, or the first card if there is none, and brings it into view without taking the keys. */
        choose: (id: string | undefined): void =>
        {
            const all = [...cards.keys()];
            choose(all.find(made => made.dataset.scene === id) ?? all[0]);
            reveal();
        },
        focus,
    };
}
