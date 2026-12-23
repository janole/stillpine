// How much of the HUD shows. One key steps through the modes, as in Farfall. Pure.

export const hudModes = ["full", "minimal", "off"] as const;

/** Everything, only what is read at a glance, or nothing. */
export type HudMode = typeof hudModes[number];

/** The mode the key changes to. */
export function nextMode(mode: HudMode): HudMode
{
    return hudModes[(hudModes.indexOf(mode) + 1) % hudModes.length] ?? "full";
}

/** A mode by name, or the full HUD. */
export function readMode(name: string | null): HudMode
{
    return hudModes.find(mode => mode === name) ?? "full";
}
