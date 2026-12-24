import type { Edit } from "./edits.ts";
import { decodeEdits, encodeEdits } from "./edits.ts";

// Keeps the change log (edits.ts) with the address. A short log is written out in `?edits=`, so a
// copied link brings its stumps along. A longer one goes into this browser's storage, one per seed,
// and the address only says `?edits=local`. Pure apart from the storage it is given.

/** The longest log written into the address, in characters: some 70 cut trees. */
export const longestCode = 1500;
const local = "local";

/** Where the log is kept. */
export type EditsPlace = "address" | "browser" | "nowhere";
/** The page's storage. Asking for it throws where the browser forbids it. */
export type Slot = () => Pick<Storage, "getItem" | "setItem" | "removeItem">;

function slotName(seed: number): string
{
    return "stillpine.edits." + seed;
}

/** The log the address asks for, or why it cannot be replayed. */
export function readEdits(search: string, seed: number, slot: Slot): { edits: Edit[]; refused?: string }
{
    const asked = new URLSearchParams(search).get("edits") ?? "";
    if (asked !== local) {return decodeEdits(asked, seed);}
    let saved: string | null = null;
    try {saved = slot().getItem(slotName(seed));}
    catch {/* Told below. */}
    return saved ? decodeEdits(saved, seed) : { edits: [], refused: "they were saved in another browser" };
}

/** Saves the log and returns the query string that brings it back, everything else in it kept. */
export function writeEdits(search: string, seed: number, edits: readonly Edit[], slot: Slot): { search: string; place: EditsPlace }
{
    const query = new URLSearchParams(search);
    const code = encodeEdits(seed, edits);
    const wasLocal = query.get("edits") === local;
    query.delete("edits");
    let place: EditsPlace = "address";
    if (code.length > longestCode)
    {
        try
        {
            slot().setItem(slotName(seed), code);
            query.set("edits", local);
            place = "browser";
        }
        catch {place = "nowhere";}
    }
    else
    {
        if (code) {query.set("edits", code);}
        if (wasLocal)
        {
            try {slot().removeItem(slotName(seed));}
            catch {/* Nothing is kept there then. */}
        }
    }
    const text = query.toString().replaceAll("=&", "&").replace(/=$/, "").replaceAll("%2C", ",").replaceAll("%3A", ":");
    return { search: text ? `?${text}` : "", place };
}
