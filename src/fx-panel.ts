import type { Board } from "./fx.ts";
import { bandEdges, cheaperOption, presetNames } from "./fx.ts";

// The switchboard's panel in the page's `#fx` element. Tab opens and closes it, also while the
// mouse looks around, since it never takes pointer lock; `[` and `]` pick a technique, and holding
// C draws the picked one with its cheaper option until the key comes up. While open it times the
// GPU with timestamp queries on WebGPU and shows the time per frame, and after a hold how much the
// cheaper option saved. A choice in a select gives the focus back to the page, so the walking keys
// keep walking. Every change goes through the board, whose listeners keep the address in step.

/** What the panel needs from the page. */
export interface FxPanelHooks
{
    /** Frames drawn so far. */
    frames: () => number;
    /** GPU milliseconds since the last call, or undefined while it cannot be read. */
    gpuTime: () => Promise<number | undefined>;
    /** Whether timestamp queries can run, and turning them on while the panel is open. */
    timingAvailable: boolean;
    setTiming: (on: boolean) => void;
    /** Rebuilds the scene from the address, for a technique that cannot change live. */
    reload: () => void;
}

/** The keys the panel takes; the walking controls must leave them alone. */
const panelKeys = new Set(["Tab", "BracketLeft", "BracketRight", "KeyC"]);

/** Samples of GPU time per frame, tagged with the technique held while they were taken. */
interface Sample
{
    at: number;
    ms: number;
    held: string | undefined;
}

/** Builds the panel into `root` and listens for its keys; call before the walking controls attach. */
export function attachFxPanel(root: HTMLElement, board: Board, hooks: FxPanelHooks): void
{
    const { techniques } = board;
    let picked = 0;
    let open = false;
    let samples: Sample[] = [];
    let holdStart = 0;
    // GPU time over the second before a hold, to set against the time during it.
    let baseline: number | undefined;
    const savings = new Map<string, number>();

    const preset = document.createElement("select");
    preset.add(new Option("defaults", ""));
    for (const name of presetNames) {preset.add(new Option(name, name));}
    const gpu = document.createElement("p");
    gpu.className = "gpu";
    const rows = techniques.map(technique =>
    {
        const row = document.createElement("tr");
        const name = document.createElement("th");
        name.textContent = technique.label;
        name.title = technique.name;
        const select = document.createElement("select");
        select.name = technique.name;
        for (const option of technique.options) {select.add(new Option(technique.labels?.[option] ?? option, option));}
        const band = document.createElement("td");
        const edges = bandEdges.filter(edge => technique.band?.[edge] !== undefined).map(edge =>
        {
            const input = document.createElement("input");
            input.type = "number";
            input.min = "0";
            input.step = "1";
            input.name = `${technique.name}-${edge}`;
            const label = document.createElement("label");
            label.append(`${edge} `, input, " m");
            band.append(label);
            return { edge, input };
        });
        const note = document.createElement("td");
        note.className = "note";
        row.append(name, cell(select), band, note);
        row.addEventListener("click", () => { picked = techniques.indexOf(technique); show(); });
        return { technique, row, select, edges, note };
    });
    const table = document.createElement("table");
    table.append(...rows.map(({ row }) => row));
    const head = document.createElement("p");
    head.className = "keys";
    head.textContent = "Tab closes · [ ] pick · hold C to compare";
    const presetLabel = document.createElement("label");
    presetLabel.append("Preset ", preset);
    root.prepend(head, presetLabel, gpu, table);

    const show = (): void =>
    {
        const state = board.state();
        preset.value = state.preset ?? "";
        rows.forEach(({ technique, row, select, edges, note }, index) =>
        {
            const entry = state.techniques[technique.name];
            if (!entry) {return;}
            row.classList.toggle("picked", index === picked);
            row.classList.toggle("held", state.held === technique.name);
            if (document.activeElement !== select) {select.value = entry.chosen;}
            for (const { edge, input } of edges)
            {
                if (document.activeElement !== input) {input.value = String(entry.band[edge] ?? "");}
            }
            const notes: string[] = [];
            if (entry.fallback) {notes.push(`WebGL 2 draws ${technique.labels?.[entry.fallback] ?? entry.fallback}`);}
            if (entry.waitsFor) {notes.push(`needs ${entry.waitsFor}: ${technique.needs?.options.join(" or ") ?? ""}`);}
            if (!technique.live) {notes.push("reloads");}
            else if (cheaperOption(technique, entry.chosen) === entry.chosen) {notes.push("cheapest");}
            const saving = savings.get(technique.name);
            if (state.held === technique.name) {notes.push(`comparing: ${technique.labels?.[entry.option] ?? entry.option}`);}
            else if (saving !== undefined) {notes.push(`cheaper saves ${saving.toFixed(2)} ms`);}
            note.textContent = notes.join(" · ");
        });
    };

    const toggle = (): void =>
    {
        open = !open;
        root.classList.toggle("hidden", !open);
        hooks.setTiming(open);
        samples = [];
        if (!open) {board.release();}
        show();
    };

    // Each read gives the last frame drawn since the one before, if any; keep the last few seconds.
    let lastFrames = hooks.frames();
    const poll = async (): Promise<void> =>
    {
        if (!open) {return;}
        const ms = await hooks.gpuTime();
        const frames = hooks.frames();
        const drawn = frames - lastFrames;
        lastFrames = frames;
        const now = performance.now();
        const held = board.state().held;
        // Drop the read that straddles the start of a hold.
        if (ms !== undefined && drawn > 0 && (held === undefined || now - holdStart > 300)) {samples.push({ at: now, ms, held });}
        samples = samples.filter(sample => now - sample.at < 4000);
        const recent = median(samples.filter(sample => now - sample.at < 1000 && sample.held === held).map(sample => sample.ms));
        if (!hooks.timingAvailable) {gpu.textContent = "GPU time needs WebGPU with timestamp queries";}
        else {gpu.textContent = recent === undefined ? "GPU time …" : `GPU ${recent.toFixed(2)} ms per frame${held ? " (comparing)" : ""}`;}
    };
    setInterval(() => { void poll(); }, 250);

    const release = (): void =>
    {
        const held = board.state().held;
        if (!held) {return;}
        const during = median(samples.filter(sample => sample.held === held).map(sample => sample.ms));
        if (baseline !== undefined && during !== undefined) {savings.set(held, baseline - during);}
        board.release();
    };

    // Capture first, so the walking controls see these keys as taken and a scripted walk keeps going.
    window.addEventListener("keydown", event =>
    {
        if (!panelKeys.has(event.code) || event.metaKey || event.ctrlKey || event.altKey) {return;}
        if (inFormControl(event.target)) {return;}
        if (event.code === "Tab")
        {
            event.preventDefault();
            if (!event.repeat) {toggle();}
            return;
        }
        if (!open) {return;}
        event.preventDefault();
        if (event.repeat) {return;}
        if (event.code === "KeyC")
        {
            const name = techniques[picked]?.name;
            const now = performance.now();
            const before = median(samples.filter(sample => sample.held === undefined && now - sample.at < 1000).map(sample => sample.ms));
            if (name && board.hold(name))
            {
                holdStart = now;
                baseline = before;
            }
            return;
        }
        picked = (picked + (event.code === "BracketRight" ? 1 : techniques.length - 1)) % techniques.length;
        show();
    }, { capture: true });
    window.addEventListener("keyup", event => { if (event.code === "KeyC") {release();} });
    window.addEventListener("blur", release);

    root.addEventListener("change", event =>
    {
        const target = event.target;
        if (target === preset)
        {
            if (board.setPreset(presetNames.find(name => name === preset.value))) {hooks.reload();}
        }
        for (const { technique, select, edges } of rows)
        {
            if (target === select && board.set(technique.name, select.value)) {hooks.reload();}
            for (const { edge, input } of edges)
            {
                if (target === input) {board.setBand(technique.name, edge, input.valueAsNumber);}
            }
        }
        // Give the keys back to walking.
        if (target instanceof HTMLSelectElement) {target.blur();}
        show();
    });
    board.onChange(show);
    root.classList.add("hidden");
    show();
}

function cell(child: HTMLElement): HTMLTableCellElement
{
    const td = document.createElement("td");
    td.append(child);
    return td;
}

function median(values: number[]): number | undefined
{
    if (values.length === 0) {return undefined;}
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}

/** Whether a key event belongs to a control that takes typing, or to an open dialog. */
function inFormControl(target: EventTarget | null): boolean
{
    return target instanceof HTMLElement && target.closest("input, select, textarea, dialog") !== null;
}
