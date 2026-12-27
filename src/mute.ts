// Whether the player has muted the game. It lasts for the visit: another scene may reload the page,
// so it is kept with the tab rather than in the address, which is for others too.

const slot = "stillpine.muted";

/** Whether the sound was muted earlier in this visit. */
export function readMuted(): boolean
{
    try {return sessionStorage.getItem(slot) !== null;}
    catch {return false;}
}

/** Keeps the choice for the rest of the visit, where the browser allows it. */
export function keepMuted(muted: boolean): void
{
    try
    {
        if (muted) {sessionStorage.setItem(slot, "1");}
        else {sessionStorage.removeItem(slot);}
    }
    catch {/* It holds until the page is left. */}
}
