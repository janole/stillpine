import type { Backend } from "./backend.ts";
import { searchText } from "./query.ts";

// The technique switchboard. Every technique the scene can draw more than one way registers here
// with its options, cheapest first, a default, the option each preset picks, and optionally the
// edges of the distance band it works in. The address chooses them: `?preset=low|medium|high|ultra`
// sets many at once, `?fx=trunks:simple,undergrowth:off` overrides single ones and
// `?band=undergrowth:far30` moves a band's edge in metres. Layers read their technique through
// the board in the layer context; a live technique also watches it, so the panel and the
// "hold to compare" key can swap it without rebuilding the scene, while any other change reloads
// the page from the new address. An option a backend cannot draw falls back to the one the
// technique names for it, and the panel says so. Pure, for the Node tests.

/** The named sets of options, cheapest first. */
export const presetNames = ["low", "medium", "high", "ultra"] as const;
export type Preset = typeof presetNames[number];

/** Where a technique's near, middle and far treatments end, in metres from the eye. */
export type BandEdge = "near" | "mid" | "far";
export const bandEdges: readonly BandEdge[] = ["near", "mid", "far"];
export type Band = Partial<Record<BandEdge, number>>;

/** One switchable technique. */
export interface Technique
{
    /** The name the address and the checks use. */
    name: string;
    /** The panel's name for it. */
    label: string;
    /** Its options, cheapest first. */
    options: readonly string[];
    /** The panel's names for the options, where they differ. */
    labels?: Readonly<Record<string, string>>;
    /** The option without a preset. */
    default: string;
    /** The option each preset picks, where it is not the default. */
    presets?: Readonly<Partial<Record<Preset, string>>>;
    /** What it draws instead while a player's setting asks for it (`Board.ask`). The address then spells out any single option, even the default. */
    asked?: { default: string; presets?: Readonly<Partial<Record<Preset, string>>> };
    /** The band edges it declares; the address and the panel can move them. */
    band?: Readonly<Band>;
    /** Another technique's options this one builds on; with any other it draws nothing of its own. */
    needs?: { technique: string; options: readonly string[] };
    /** Whether a change applies at once; otherwise the page reloads from the address. */
    live: boolean;
    /** The option drawn instead on WebGL 2, for options that need WebGPU. */
    webgl?: Readonly<Record<string, string>>;
    /** An older address parameter that sets it, such as `?shadows=single`. */
    alias?: string;
}

/** What the address asks for. */
export interface FxChoice
{
    preset: Preset | undefined;
    /** Options set one by one, over the preset's. */
    options: Record<string, string>;
    /** Band edges moved from the declared ones. */
    bands: Record<string, Band>;
}

/** Reads `?preset=`, `?fx=`, `?band=` and the aliases, ignoring unknown names and options. */
export function readFx(techniques: readonly Technique[], search: string): FxChoice
{
    const query = new URLSearchParams(search);
    const preset = presetNames.find(name => name === query.get("preset"));
    const options: Record<string, string> = {};
    for (const technique of techniques)
    {
        const old = technique.alias ? query.get(technique.alias) : null;
        if (old !== null && technique.options.includes(old)) {options[technique.name] = old;}
    }
    for (const [name = "", option = ""] of pairs(query.get("fx")))
    {
        if (techniques.find(technique => technique.name === name)?.options.includes(option)) {options[name] = option;}
    }
    return { preset, options, bands: readBands(techniques, query.get("band")) };
}

/** `name:near6mid25` pairs, comma-separated; only edges the technique declares, in metres from zero up. */
function readBands(techniques: readonly Technique[], value: string | null): Record<string, Band>
{
    const bands: Record<string, Band> = {};
    for (const [name = "", edges = ""] of pairs(value))
    {
        const declared = techniques.find(technique => technique.name === name)?.band ?? {};
        for (const text of edges.split(/(?=near|mid|far)/))
        {
            const edge = bandEdges.find(known => text.startsWith(known) && declared[known] !== undefined);
            const metres = Number(text.slice(edge?.length ?? 0));
            if (edge && metres >= 0 && Number.isFinite(metres)) {(bands[name] ??= {})[edge] = metres;}
        }
    }
    return bands;
}

/** The query string with the choice written in place of any given, the preset's own options and the declared bands left out. */
export function fxSearch(techniques: readonly Technique[], search: string, choice: FxChoice): string
{
    const query = new URLSearchParams(search);
    for (const name of ["preset", "fx", "band", ...techniques.flatMap(technique => technique.alias ?? [])]) {query.delete(name);}
    if (choice.preset) {query.set("preset", choice.preset);}
    const options: string[] = [];
    const bands: string[] = [];
    for (const technique of techniques)
    {
        const option = choice.options[technique.name];
        if (option !== undefined && (technique.asked || option !== presetOption(technique, choice.preset))) {options.push(`${technique.name}:${option}`);}
        const moved = bandEdges.filter(edge =>
        {
            const metres = choice.bands[technique.name]?.[edge];
            return metres !== undefined && metres !== technique.band?.[edge];
        });
        if (moved.length > 0) {bands.push(`${technique.name}:${moved.map(edge => `${edge}${String(choice.bands[technique.name]?.[edge])}`).join("")}`);}
    }
    if (options.length > 0) {query.set("fx", options.join(","));}
    if (bands.length > 0) {query.set("band", bands.join(","));}
    return searchText(query);
}

/** The option a preset picks, or the default without one; `asked` while a player's setting asks for the technique. */
export function presetOption(technique: Technique, preset: Preset | undefined, asked = false): string
{
    const picks = asked && technique.asked ? technique.asked : technique;
    return (preset && picks.presets?.[preset]) ?? picks.default;
}

/** The option a backend draws for the one chosen. */
export function drawnOption(technique: Technique, option: string, backend: Backend): string
{
    return backend === "webgl" ? technique.webgl?.[option] ?? option : option;
}

/** The next cheaper option, or the cheapest itself. */
export function cheaperOption(technique: Technique, option: string): string
{
    const index = technique.options.indexOf(option);
    return technique.options[Math.max(0, index - 1)] ?? option;
}

/** How one technique stands, as the panel and the checks see it. */
export interface FxEntry
{
    /** The option drawn, after any hold and backend fallback. */
    option: string;
    /** The option chosen by the address or the panel. */
    chosen: string;
    /** Set when the backend draws another option than the one chosen. */
    fallback?: string;
    /** The label of the technique to change first, while this one has nothing to build on. */
    waitsFor?: string;
    band: Band;
    live: boolean;
}

/** The whole board, for `stillpine.fx()`. */
export interface FxState
{
    preset: Preset | undefined;
    backend: Backend;
    /** The live technique swapped to its cheaper option while the compare key is held. */
    held: string | undefined;
    techniques: Record<string, FxEntry>;
}

/** The running switchboard every layer reads its techniques from. */
export interface Board
{
    techniques: readonly Technique[];
    /** The option drawn for a technique now. */
    option: (name: string) => string;
    /** Its band edges now. */
    band: (name: string) => Band;
    /** Calls `apply` after the technique's option or band changes live. */
    watch: (name: string, apply: () => void) => void;
    /** Calls `listener` after anything on the board changes. */
    onChange: (listener: () => void) => void;
    /** Chooses an option; returns whether the page must reload to show it. */
    set: (name: string, option: string) => boolean;
    /** Moves a band edge in metres. */
    setBand: (name: string, edge: BandEdge, metres: number) => void;
    /** Drops a single option, back to what the preset picks; returns whether the page must reload. */
    clear: (name: string) => boolean;
    /** Turns on what a technique draws when a player's setting asks for it, or off again. Single options win over it. Returns whether the page must reload. */
    ask: (name: string, on: boolean) => boolean;
    /** Chooses a preset, clearing single options, or only those of the techniques `clears` names; returns whether the page must reload. */
    setPreset: (preset: Preset | undefined, clears?: (technique: Technique) => boolean) => boolean;
    /** Swaps a live technique to its cheaper option until `release`; false if it cannot. */
    hold: (name: string) => boolean;
    release: () => void;
    /** Takes over another board's preset and single options. */
    load: (choice: Pick<FxChoice, "preset" | "options">) => void;
    /** Shows another preset and other single options while `run` works, then puts everything back. Only the watchers hear of it. */
    rehearse: <T>(run: () => T) => T;
    /** What the address must say to reproduce the board. */
    choice: () => FxChoice;
    state: () => FxState;
}

/** Starts the board from the address's choice on a backend. Unknown names throw, so a layer cannot read a technique nobody registered. */
export function createBoard(techniques: readonly Technique[], start: FxChoice, backend: Backend): Board
{
    const choice: FxChoice = { preset: start.preset, options: { ...start.options }, bands: structuredClone(start.bands) };
    const watchers = new Map<string, (() => void)[]>();
    const listeners: (() => void)[] = [];
    const asked = new Set<string>();
    let held: string | undefined;
    let rehearsing = false;
    const find = (name: string): Technique =>
    {
        const technique = techniques.find(known => known.name === name);
        if (!technique) {throw new Error(`No technique called "${name}" is registered.`);}
        return technique;
    };
    const chosen = (technique: Technique): string => choice.options[technique.name] ?? presetOption(technique, choice.preset, asked.has(technique.name));
    const option = (name: string): string =>
    {
        const technique = find(name);
        const picked = held === name ? cheaperOption(technique, chosen(technique)) : chosen(technique);
        return drawnOption(technique, picked, backend);
    };
    const band = (name: string): Band => ({ ...find(name).band, ...choice.bands[name] });
    const notify = (name: string): void => { for (const apply of watchers.get(name) ?? []) {apply();} };
    const change = (names: readonly string[], update: () => void): boolean =>
    {
        const before = names.map(option);
        update();
        const changed = names.filter((name, index) => option(name) !== before[index]);
        for (const name of changed) {if (find(name).live) {notify(name);}}
        if (!rehearsing) {for (const listener of listeners) {listener();}}
        return changed.some(name => !find(name).live);
    };
    const all = techniques.map(technique => technique.name);
    return {
        techniques,
        option,
        band,
        watch: (name, apply) =>
        {
            find(name);
            watchers.set(name, [...watchers.get(name) ?? [], apply]);
        },
        onChange: listener => { listeners.push(listener); },
        set: (name, value) => change([name], () =>
        {
            if (!find(name).options.includes(value)) {throw new Error(`"${name}" has no option "${value}".`);}
            choice.options = { ...choice.options, [name]: value };
        }),
        setBand: (name, edge, metres) =>
        {
            if (find(name).band?.[edge] === undefined || !(metres >= 0)) {return;}
            (choice.bands[name] ??= {})[edge] = metres;
            notify(name);
            for (const listener of listeners) {listener();}
        },
        clear: name => change([name], () => { choice.options = without(choice.options, known => known === name); }),
        ask: (name, on) =>
        {
            if (asked.has(name) === on) {return false;}
            return change([name], () =>
            {
                if (on) {asked.add(name);}
                else {asked.delete(name);}
            });
        },
        setPreset: (preset, clears = () => true) => change(all, () =>
        {
            choice.preset = preset;
            choice.options = without(choice.options, name => clears(find(name)));
        }),
        hold: name =>
        {
            if (held === name) {return true;}
            const technique = find(name);
            if (!technique.live || cheaperOption(technique, chosen(technique)) === chosen(technique)) {return false;}
            change(all, () => { held = name; });
            return true;
        },
        release: () => { change(all, () => { held = undefined; }); },
        load: ({ preset, options }) =>
        {
            change(all, () =>
            {
                choice.preset = preset;
                choice.options = { ...options };
            });
        },
        rehearse: run =>
        {
            const before = { ...choice, asked: [...asked] };
            rehearsing = true;
            try {return run();}
            finally
            {
                try
                {
                    change(all, () =>
                    {
                        choice.preset = before.preset;
                        choice.options = before.options;
                        asked.clear();
                        for (const name of before.asked) {asked.add(name);}
                    });
                }
                finally {rehearsing = false;}
            }
        },
        choice: () => ({ preset: choice.preset, options: { ...choice.options }, bands: structuredClone(choice.bands) }),
        state: () => ({
            preset: choice.preset,
            backend,
            held,
            techniques: Object.fromEntries(techniques.map(technique =>
            {
                const picked = chosen(technique);
                const drawn = drawnOption(technique, picked, backend);
                const entry: FxEntry = { option: option(technique.name), chosen: picked, band: band(technique.name), live: technique.live };
                if (drawn !== picked) {entry.fallback = drawn;}
                const { needs } = technique;
                if (needs && !needs.options.includes(option(needs.technique))) {entry.waitsFor = find(needs.technique).label;}
                return [technique.name, entry];
            })),
        }),
    };
}

function without(options: Record<string, string>, drops: (name: string) => boolean): Record<string, string>
{
    return Object.fromEntries(Object.entries(options).filter(([name]) => !drops(name)));
}

/** `name:option` pairs, comma-separated. */
function pairs(value: string | null): string[][]
{
    return (value ?? "").split(",").filter(Boolean).map(pair => pair.split(":"));
}
