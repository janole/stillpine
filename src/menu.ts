import { button, element } from "./menu-rows.ts";

// The pause menu's shell: a modal <dialog> over the softened picture with a list of entries, each
// with a panel beside it. The dialog makes the page behind it inert and gives the focus back on
// closing; this adds the arrow keys, a Tab that stays inside, and Escape. A "picture" event from a
// row (menu-rows.ts) clears everything but that row for a moment, so its effect can be seen.
// The styles are in menu.css. Knows nothing about this game.

/** An entry of the menu. */
export interface MenuEntry
{
    id: string;
    title: string;
    /** What stands beside the list while the entry is chosen. */
    panel?: HTMLElement;
    /** Called when the panel comes up, and again whenever something may have changed. */
    show?: () => void;
    /** For an entry without a panel: what pressing it does. */
    act?: () => void;
}

/** What the page does as the menu comes and goes. */
export interface MenuHooks
{
    opened: () => void;
    closed: () => void;
}

/** Milliseconds the picture stays clear after a change, and after letting go of a slider. */
const clearFor = 1400;
const clearAfterDrag = 600;
/** The Escape that released the mouse may still arrive as a key press for this long. */
const sameEscape = 250;
/** The entries hang on an arc of this radius, this far apart, in CSS pixels. */
const arc = { radius: 430, spacing: 58, reach: 230 };

const plate = "<svg class=\"plate\" width=\"46\" height=\"38\" viewBox=\"0 0 46 38\" aria-hidden=\"true\"><rect width=\"46\" height=\"38\" rx=\"3\"/><path d=\"M6 5h9l9 14-9 14H6l9-14zM22 5h9l9 14-9 14h-9l9-14z\"/></svg>";

/** The ruled arc behind the entries, with a needle that turns to the chosen one. */
function ruledArc(): { svg: Element; point: (offset: number) => void }
{
    const { radius, reach } = arc;
    const span = Math.asin(reach / radius);
    const at = (angle: number, r: number): string => `${(r * Math.cos(angle)).toFixed(2)} ${(r * Math.sin(angle)).toFixed(2)}`;
    const marks = Array.from({ length: 41 }, (_, i) =>
    {
        const angle = -span + 2 * span * i / 40;
        return `M${at(angle, radius)}L${at(angle, radius - (i % 4 ? 8 : 17))}`;
    }).join("");
    const sweep = (from: number, to: number): string => `M${at(from, radius)}A${String(radius)} ${String(radius)} 0 0 1 ${at(to, radius)}`;
    const holder = document.createElement("div");
    holder.innerHTML = `<svg class="arc" width="110" height="${String(2 * reach)}" viewBox="${String(radius - 84)} ${String(-reach)} 110 ${String(2 * reach)}" aria-hidden="true">`
        + `<path class="scale" d="${marks}${sweep(-span, span)}"/><g><path class="mark" d="${sweep(-0.055, 0.055)}"/><path class="needle" d="M${String(radius - 40)} 0H${String(radius + 9)}"/></g></svg>`;
    const svg = holder.firstElementChild;
    const needle = holder.querySelector("g");
    if (!svg || !needle) {throw new Error("Cannot draw the menu's arc.");}
    return { svg, point: offset => { needle.style.transform = `rotate(${String(Math.asin(offset / radius))}rad)`; } };
}

/** Where the keys can go inside `root`, in order. */
function stops(root: HTMLElement): HTMLElement[]
{
    return [...root.querySelectorAll<HTMLElement>("button, input, a[href], [tabindex='0']")].filter(found =>
        found.tabIndex >= 0 && found.checkVisibility() && !(found instanceof HTMLInputElement && found.type === "radio" && !found.checked));
}

/** The control a row takes the focus with. */
const rowControl = (row: Element): HTMLElement | null => row.querySelector<HTMLElement>("input:checked, input[type=range], button") ?? row.querySelector("input");

/** Builds the menu into `dialog`; `chosen` names the entry it first opens at and `back` what Escape does. */
export function createMenu(dialog: HTMLDialogElement, entries: readonly MenuEntry[], chosen: string, hooks: MenuHooks, back = "back to the game")
{
    const { svg, point } = ruledArc();
    const middle = (entries.length - 1) / 2;
    const buttons = entries.map(({ id, title }, i) =>
    {
        const made = button(title);
        made.dataset.entry = id;
        made.insertAdjacentHTML("afterbegin", plate);
        const y = (i - middle) * arc.spacing;
        made.style.setProperty("--x", `${(Math.sqrt(arc.radius ** 2 - y ** 2) - arc.radius).toFixed(1)}px`);
        return made;
    });
    const list = element("nav", "entries", buttons);
    list.ariaLabel = "Menu";
    list.prepend(svg);
    const panel = element("section", "panel");
    const hint = element("p", "hint", [element("kbd", "", ["↑"]), " ", element("kbd", "", ["↓"]), " choose ", element("kbd", "", ["Enter"]), " open ", element("kbd", "", ["Esc"]), ` ${back}`]);
    dialog.append(list, panel, hint);

    let current = entries.find(({ id }) => id === chosen);
    let openedAt = 0;
    let live: HTMLElement | undefined;
    let dragging = false;
    let timer: number | undefined;

    const choose = (entry: MenuEntry): void =>
    {
        current = entry;
        entries.forEach((each, i) =>
        {
            const made = buttons[i];
            if (!made) {return;}
            made.ariaCurrent = String(each === entry);
            // One stop for Tab, so it goes on to the panel; the arrow keys move along the list.
            made.tabIndex = each === entry ? 0 : -1;
        });
        point((entries.indexOf(entry) - middle) * arc.spacing);
        panel.hidden = !entry.panel;
        panel.ariaLabel = entry.title;
        panel.replaceChildren(...entry.panel ? [entry.panel] : []);
        entry.show?.();
    };
    const cover = (): void =>
    {
        window.clearTimeout(timer);
        live?.classList.remove("live");
        live = undefined;
        dialog.classList.remove("clear");
    };
    const uncover = (row: HTMLElement): void =>
    {
        window.clearTimeout(timer);
        if (row !== live) {cover();}
        live = row;
        row.classList.add("live");
        dialog.classList.add("clear");
        if (!dragging) {timer = window.setTimeout(cover, clearFor);}
    };
    const close = (): void => { dialog.close(); };
    const open = (): void =>
    {
        if (dialog.open) {return;}
        openedAt = performance.now();
        hooks.opened();
        dialog.showModal();
        const entry = current ?? entries[0];
        if (entry) {choose(entry);}
        buttons.find(made => made.ariaCurrent === "true")?.focus();
    };
    const intoPanel = (): void =>
    {
        const target = panel.querySelector<HTMLElement>("[role=tab][aria-selected=true]") ?? stops(panel)[0];
        target?.focus();
    };
    const backToList = (): void => { buttons.find(made => made.ariaCurrent === "true")?.focus(); };

    list.addEventListener("click", event =>
    {
        const entry = entries[buttons.findIndex(made => event.target instanceof Node && made.contains(event.target))];
        if (!entry) {return;}
        choose(entry);
        if (entry.act) {entry.act();}
        // Pressed with the keyboard rather than the mouse.
        else if (event.detail === 0) {intoPanel();}
    });
    dialog.addEventListener("picture", event => { if (event.target instanceof HTMLElement) {uncover(event.target);} });
    dialog.addEventListener("pointerdown", event => { dragging = event.target instanceof HTMLInputElement && event.target.type === "range"; });
    for (const type of ["pointerup", "pointercancel"])
    {
        window.addEventListener(type, () =>
        {
            if (!dragging) {return;}
            dragging = false;
            if (live) {timer = window.setTimeout(cover, clearAfterDrag);}
        });
    }
    // Reaching for something else brings the menu back.
    const elsewhere = (event: Event): void =>
    {
        const row = event.target instanceof Element ? event.target.closest(".row, button") : null;
        if (live && !dragging && row && !live.contains(row)) {cover();}
    };
    dialog.addEventListener("pointerover", elsewhere);
    dialog.addEventListener("focusin", elsewhere);

    /** Steps along a list of controls; past an end it stays, or goes round. */
    const step = (controls: readonly (HTMLElement | null | undefined)[], from: Element | null, by: number, round = false): void =>
    {
        const index = controls.findIndex(control => control === from) + by;
        const next = round ? (index + controls.length) % controls.length : Math.max(0, Math.min(controls.length - 1, index));
        controls[next]?.focus();
    };
    /** Moves the focus with an arrow key; false leaves the key to the browser. */
    const move = (key: string): boolean =>
    {
        const here = document.activeElement;
        const vertical = key === "ArrowUp" || key === "ArrowDown";
        const by = key === "ArrowDown" || key === "ArrowRight" ? 1 : -1;
        if (!here || here === dialog)
        {
            backToList();
            return true;
        }
        if (list.contains(here))
        {
            if (vertical)
            {
                step(buttons, here, by, true);
                const entry = entries[buttons.findIndex(made => made === document.activeElement)];
                if (entry) {choose(entry);}
            }
            else if (by > 0) {intoPanel();}
            return true;
        }
        const tabs = [...panel.querySelectorAll<HTMLElement>("[role=tab]")];
        if (here.role === "tab" && !vertical)
        {
            if (by < 0 && here === tabs[0]) {backToList();}
            else
            {
                step(tabs, here, by);
                if (document.activeElement !== here && document.activeElement instanceof HTMLElement) {document.activeElement.click();}
            }
            return true;
        }
        const row = here.closest(".row");
        if (vertical && (row || here.role === "tab"))
        {
            const rows = [...panel.querySelectorAll(".row")].filter(each => each.checkVisibility());
            const controls = [tabs.find(tab => tab.ariaSelected === "true"), ...rows.map(rowControl)];
            step(controls, row ? controls[rows.indexOf(row) + 1] ?? null : here, by);
            return true;
        }
        if (!vertical && row && here instanceof HTMLButtonElement)
        {
            step([...row.querySelectorAll("button")], here, by);
            return true;
        }
        if (key === "ArrowLeft" && !row)
        {
            backToList();
            return true;
        }
        return false;
    };
    const onKey = (event: KeyboardEvent): void =>
    {
        if (event.metaKey || event.ctrlKey || event.altKey) {return;}
        if (event.key === "Escape")
        {
            event.preventDefault();
            if (!event.repeat && performance.now() - openedAt > sameEscape) {close();}
            return;
        }
        if (event.key === "Tab")
        {
            // Without this the browser's own toolbar is part of the round.
            const all = stops(dialog);
            const here = document.activeElement ?? dialog;
            const further = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
            if (here !== dialog && all.some(stop => here.compareDocumentPosition(stop) & further)) {return;}
            event.preventDefault();
            (event.shiftKey ? all.at(-1) : all[0])?.focus();
            return;
        }
        if (event.key.startsWith("Arrow") && move(event.key)) {event.preventDefault();}
    };
    dialog.addEventListener("keydown", onKey);
    // A focused control that goes away leaves the focus on the page, where the game would take the keys.
    document.addEventListener("keydown", event =>
    {
        if (event.target !== document.body || [...document.querySelectorAll("dialog[open]")].at(-1) !== dialog) {return;}
        event.stopPropagation();
        dialog.focus();
        onKey(event);
    });
    dialog.addEventListener("close", () =>
    {
        cover();
        dragging = false;
        // Pressing Continue is no reason to open there next time.
        if (current?.act) {current = entries.find(({ id }) => id === chosen);}
        hooks.closed();
    });

    return {
        open,
        close,
        isOpen: () => dialog.open,
        /** Shows the open panel's values again. */
        refresh: (): void => { if (dialog.open) {current?.show?.();} },
        /** For the checks: whether it is open, at which entry, and whether it has made way for the picture. */
        state: () => ({ open: dialog.open, entry: current?.id, clear: dialog.classList.contains("clear") }),
    };
}

/** Keeps the button that opens the menu out of pictures: it shows only for a while after the mouse moves. */
export function showOnMove(opener: HTMLElement): void
{
    let timer: number | undefined;
    const away = (): void => { opener.classList.add("away"); };
    window.addEventListener("pointermove", () =>
    {
        opener.classList.remove("away");
        window.clearTimeout(timer);
        timer = window.setTimeout(away, 3000);
    });
    away();
}
