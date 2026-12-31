import { presetNames,presetOption } from "./fx.ts";
import { searchText } from "./query.ts";
import { techniques } from "./techniques.ts";

// The scenes a player can pick, as data. A scene is a place and something to do there: where it
// starts, on foot or at the wheel, its light and its rain. The planting is the player's. Cards, short addresses and
// the menu all follow from `scenes`, so another one is an entry here with a picture beside the
// others; its group makes the row it stands in.
//
// `?scene=rain-drive` stands for the scene's own parameters, written out in `search` as any link
// would. Whatever else the address says wins over them. `fullSearch` spells a short address out for
// the modules that read it, and `shortSearch` takes away again what the scene already says, so what
// the menu and the switchboard write stays short and still brings back the same picture.
// Pure, for the Node tests.

/** The rows of cards, in order. The first has the large ones. */
export const sceneGroups = [
    { id: "driving", title: "In the 4×4" },
    { id: "walking", title: "On foot" },
] as const;

/** A row of cards. */
export interface SceneGroup
{
    id: string;
    title: string;
}

/** What a card shows. */
export interface SceneCard
{
    /** Its name in the address. */
    id: string;
    name: string;
    about: string;
    /** The id of its group. */
    group: string;
    /** The address of its picture, 960 × 540. */
    picture: string;
}

/** A scene to pick. */
export interface Scene extends SceneCard
{
    /** Its settings, as a link without it would give them. */
    search: string;
    /** Whether it starts at the wheel of the 4×4. */
    seated?: boolean;
    /** Whether it is the sled dog race, without the 4×4 and the walk. */
    race?: boolean;
    /** Where the view starts, up or down in radians, if not as its named view looks. */
    pitch?: number;
}

const northRoad = "view=spruces&precipitation=rain:0.8&puddles=on&fx=stretch:dense,spray:on";

/** Every scene, in the order of the cards. The first is chosen until one has been played. */
export const scenes: readonly Scene[] = [
    {
        id: "rain-and-sun", name: "Drive in rain and sun", about: "Puddles and spray, until the sun breaks through", group: "driving",
        picture: new URL("./scenes/rain-and-sun.webp", import.meta.url).href,
        search: `light=changing&${northRoad}`, seated: true,
    },
    {
        id: "mountains", name: "Drive in the mountains", about: "Open tundra under snowy peaks", group: "driving",
        picture: new URL("./scenes/mountains.webp", import.meta.url).href,
        search: "world=highland&start=golden-peaks&light=sunny", seated: true,
    },
    {
        id: "forest", name: "Explore the forest", about: "A quiet walk under grey skies", group: "walking",
        picture: new URL("./scenes/forest.webp", import.meta.url).href,
        search: "",
    },
    {
        id: "misty-morning", name: "Misty morning", about: "Low sun through the trees", group: "walking",
        picture: new URL("./scenes/misty-morning.webp", import.meta.url).href,
        search: "view=bend&light=morning",
    },
    {
        id: "summer-lake", name: "Summer day by the lake", about: "White clouds over calm water", group: "walking",
        picture: new URL("./scenes/summer-lake.webp", import.meta.url).href,
        search: "view=shore&light=sunny&water=wind:0.2", pitch: 0.06,
    },
];

/** Scenes that gave up their card. Their addresses are in links people have, so they keep working. */
export const retired: readonly Scene[] = [
    {
        id: "rain-drive", name: "Drive in the rain", about: "Dark spruces, puddles and spray", group: "driving",
        picture: new URL("./scenes/rain-drive.webp", import.meta.url).href,
        search: `light=rainy&${northRoad}`, seated: true,
    },
    {
        id: "lake", name: "By the lake", about: "Reeds and lilies at the shore", group: "walking",
        picture: new URL("./scenes/lake.webp", import.meta.url).href,
        search: "view=shore", pitch: -0.12,
    },
];

/** Scenes still being made. Their addresses work, but no card shows them. */
export const drafts: readonly Scene[] = [
    {
        id: "haukitie-sprint", name: "Haukitie Sprint", about: "Four sled dogs against the clock", group: "driving",
        // Until it has a picture of its own.
        picture: new URL("./scenes/forest.webp", import.meta.url).href,
        search: "", race: true,
    },
];

/** What a link has to say to leave out something its scene brings. Nothing brings puddles back. */
const without: Readonly<Record<string, string>> = { light: "overcast", precipitation: "off", water: "wind:1" };
/** What belongs to the scene being left, so the next one starts without it. */
const ofScene = ["scene", "world", "start", "view", "route", "vehicle", "drive", "t", "pause", "light", "precipitation", "wetness", "snowcover", "edits"];
/** What other sites add to a link. */
const foreign = /^(utm_\w+|fbclid|gclid)$/;

/** The scene an address names, if any. */
export function readScene(search: string): Scene | undefined
{
    const name = new URLSearchParams(search).get("scene");
    return [...scenes, ...retired, ...drafts].find(({ id }) => id === name);
}

/** Whether an address opens the cards: the plain one, or one that asks for a scene without naming a known one, as `?scene&preset=low` does. Any other link opens directly, as it did before there were scenes. */
export function opensCards(search: string): boolean
{
    const names = [...new URLSearchParams(search).keys()].filter(name => !foreign.test(name));
    return names.length === 0 || names.includes("scene") && !readScene(search);
}

/** Whether an address opens the benchmark instead of the game. */
export function wantsBenchmark(search: string): boolean
{
    return new URLSearchParams(search).has("benchmark");
}

/** An address that opens the game directly: one with nothing left to say would open the cards. */
export function directSearch(search: string): string
{
    return opensCards(search) ? searchText(new URLSearchParams([["seed", "1"], ...new URLSearchParams(search)])) : search;
}

/** The options in a `?fx=` value by technique; the last one given for a technique counts. */
function readOptions(value: string | null): Map<string, string>
{
    return new Map((value ?? "").split(",").filter(Boolean).map(pair =>
    {
        const [name = "", option = ""] = pair.split(":");
        return [name, option];
    }));
}

function writeOptions(query: URLSearchParams, options: ReadonlyMap<string, string>): void
{
    if (options.size > 0) {query.set("fx", [...options].map(pair => pair.join(":")).join(","));}
    else {query.delete("fx");}
}

/** An address with its scene's settings spelled out, under those it gives itself; one without a scene stays as it is. */
export function fullSearch(search: string): string
{
    const scene = readScene(search);
    if (!scene) {return search;}
    const query = new URLSearchParams(search);
    const own = new URLSearchParams(scene.search);
    for (const [name, value] of own)
    {
        if (name !== "fx" && !query.has(name)) {query.set(name, value);}
    }
    writeOptions(query, new Map([...readOptions(own.get("fx")), ...readOptions(query.get("fx"))]));
    return searchText(query);
}

/** A full address without what its scene already says; `fullSearch` brings it back. */
export function shortSearch(search: string): string
{
    const scene = readScene(search);
    if (!scene) {return search;}
    const query = new URLSearchParams(search);
    const own = new URLSearchParams(scene.search);
    for (const [name, value] of own)
    {
        if (name === "fx") {continue;}
        if (query.get(name) === value) {query.delete(name);}
        else if (!query.has(name) && without[name]) {query.set(name, without[name]);}
    }
    const options = readOptions(query.get("fx"));
    const preset = presetNames.find(name => name === query.get("preset"));
    for (const [name, option] of readOptions(own.get("fx")))
    {
        const technique = techniques.find(known => known.name === name);
        // The switchboard leaves out what is drawn anyway.
        const drawn = options.get(name) ?? (technique && presetOption(technique, preset));
        if (drawn === option) {options.delete(name);}
        else if (drawn) {options.set(name, drawn);}
    }
    writeOptions(query, options);
    return searchText(query);
}

/** The short address of a scene for a player coming from another address: their settings stay, and what the scene decides goes. */
export function sceneSearch(search: string, id: string): string
{
    const query = new URLSearchParams(fullSearch(search));
    // A lake the player has changed stays; the one the scene brought goes with it.
    if (query.get("water") === new URLSearchParams(readScene(search)?.search).get("water")) {query.delete("water");}
    for (const name of [...ofScene, ...[...query.keys()].filter(key => foreign.test(key))]) {query.delete(name);}
    const options = readOptions(query.get("fx"));
    const puddles = options.get("puddles");
    // Scenes have puddles with their rain unless the player wants none; quality says how they are drawn.
    if (query.get("puddles") === "on" || puddles) {query.delete("puddles");}
    if (puddles === "off") {query.set("puddles", "off");}
    for (const name of ["puddles", ...[...scenes, ...retired].flatMap(scene => [...readOptions(new URLSearchParams(scene.search).get("fx")).keys()])]) {options.delete(name);}
    writeOptions(query, options);
    // A link that left the 4×4 out would leave nothing to drive.
    const off = (query.get("off") ?? "").split(",").filter(name => name && name !== "vehicle");
    if (off.length > 0) {query.set("off", off.join(","));}
    else {query.delete("off");}
    return searchText(new URLSearchParams([["scene", id], ...query]));
}
