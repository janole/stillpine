import type { PenStyle } from "./hud-pen.ts";

// The HUD's three looks, as data. The parts share their layout and differ in these values; only the
// rev display, the next bend and the map's surround are drawn differently per look, chosen by `revs`,
// `bend` and `map`. `?look=` picks one and the settings change it live.
//
// The typefaces are Latin subsets made with fontTools from the google/fonts repository (ba5b6e5):
// Barlow Semi Condensed, Overpass and Saira, each under the SIL Open Font License 1.1 without a
// reserved font name. The licences ship as barlow-, overpass- and saira-license.txt. A look's
// typeface loads the first time it is chosen.

/** What sets a look's round map apart, beyond the colours and the tilt. */
export interface MapLook
{
    /** The dark ground under the lines. */
    ground: string;
    /** Whether the map ends in a lit rim with the road's name glowing below, or just fades out above a road sign. */
    rim: boolean;
    /** Whether distance rings surround the vehicle. */
    rings: boolean;
    /** Whether names on it take the strong weight, where the plain one is too thin at their size. */
    strongNames: boolean;
    /** Line widths of the roads and of the one being driven. */
    roadWidth: number;
    hereWidth: number;
}

/** One look of the HUD. */
export interface Look extends PenStyle
{
    /** What the settings call it. */
    title: string;
    /** How the revs are drawn: a broad segmented arc, a fine arc with a needle, or a ruled scale. */
    revs: "segments" | "fine" | "ruled";
    map: MapLook;
    /** How the next bend is shown: a bright arrow and number, or a road sign. */
    bend: "light" | "sign";
    /** The share of its height that a round map keeps, lying back in this look. */
    tilt: number;
    /** How far instruments shear towards the middle of the screen. */
    lean: number;
    /** The typeface's files by weight. */
    faces: Record<number, string>;
}

/** Every look by its name in the address; the first is the default. */
export const looks = {
    blend: {
        title: "Blend",
        colours: { ink: "#f8f5e8", main: "#ffbc42", water: "#9fdcec", warn: "#ff5a3c", plate: "#17150f" },
        glow: "rgb(255 170 40)",
        family: "Barlow Semi Condensed",
        strong: 600,
        plain: 500,
        revs: "segments",
        map: { ground: "rgb(12 20 16 / 58%)", rim: true, rings: false, strongNames: false, roadWidth: 3.2, hereWidth: 5 },
        bend: "light",
        tilt: 0.74,
        lean: 0.045,
        faces: {
            500: new URL("./fonts/barlow-semi-condensed-500.woff2", import.meta.url).href,
            600: new URL("./fonts/barlow-semi-condensed-600.woff2", import.meta.url).href,
        },
    },
    rally: {
        title: "Rally sign",
        colours: { ink: "#f5efdc", main: "#f4b52c", water: "#8cc4d8", warn: "#e8442c", plate: "#17150f" },
        family: "Overpass",
        strong: 800,
        plain: 600,
        revs: "ruled",
        map: { ground: "rgb(12 20 16 / 58%)", rim: false, rings: false, strongNames: false, roadWidth: 6, hereWidth: 7 },
        bend: "sign",
        tilt: 1,
        lean: 0,
        faces: {
            600: new URL("./fonts/overpass-600.woff2", import.meta.url).href,
            800: new URL("./fonts/overpass-800.woff2", import.meta.url).href,
        },
    },
    hologram: {
        title: "Hologram",
        colours: { ink: "#e9fbff", main: "#74e8ff", water: "#74e8ff", warn: "#ff8a4c", plate: "#04222a" },
        glow: "rgb(60 210 255)",
        family: "Saira",
        strong: 500,
        plain: 300,
        revs: "fine",
        map: { ground: "rgb(5 40 52 / 58%)", rim: true, rings: true, strongNames: true, roadWidth: 3.2, hereWidth: 5 },
        bend: "light",
        tilt: 0.56,
        lean: 0.1,
        faces: {
            300: new URL("./fonts/saira-300.woff2", import.meta.url).href,
            500: new URL("./fonts/saira-500.woff2", import.meta.url).href,
        },
    },
} as const satisfies Record<string, Look>;

/** A look's name in the address and the settings. */
export type LookName = keyof typeof looks;

export const lookNames = Object.keys(looks) as LookName[];
export const defaultLook: LookName = "blend";

/** A look by name, or the default. */
export function readLook(name: string | null | undefined): LookName
{
    return lookNames.find(look => look === name) ?? defaultLook;
}

/**
 * Dresses the HTML inside `root` in a look: custom properties for its colours and typeface, and its
 * name in `data-look`. Resolves once the typeface is in, or could not be loaded.
 */
export async function wearLook(root: HTMLElement, name: LookName): Promise<void>
{
    const look: Look = looks[name];
    const { colours, glow, family, strong, plain } = look;
    const values = { ...colours, glow: glow ?? "transparent", face: `"${family}"`, strong: String(strong), plain: String(plain) };
    for (const [key, value] of Object.entries(values)) {root.style.setProperty(`--${key}`, value);}
    root.dataset.look = name;
    await loadFace(look).catch((error: unknown) => { console.warn(`Showing the page without ${family}`, error); });
}

/** Typefaces asked for so far, by family. */
const loading = new Map<string, Promise<unknown>>();

/** Loads the look's typeface into the page once, for the HUD and any HTML that names its family. */
export async function loadFace({ family, faces }: Look): Promise<void>
{
    const face = loading.get(family) ?? Promise.all(Object.entries(faces).map(async ([weight, url]) =>
    {
        const face = new FontFace(family, `url("${url}")`, { weight });
        await face.load();
        document.fonts.add(face);
    }));
    loading.set(family, face);
    await face;
}
