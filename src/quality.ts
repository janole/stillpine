import type { Board, Preset, Technique } from "./fx.ts";
import { presetOption } from "./fx.ts";
import type { ViewSettings } from "./settings.ts";

// The player's two settings for how much to draw: Quality, which is the switchboard's preset
// (`?preset=`), and Puddles (`?puddles=`). They sit between the menu and the board (fx.ts) and
// leave alone whatever describes the scene itself: light, rain, and techniques no preset decides,
// such as the plants or the dense north road. So a change of scene sets those and calls `follow`,
// a new address carries `preset` and `puddles` along, and the player's choices hold.
// Pure, for the Node tests.

/** The levels the menu offers, as presets; `ultra` draws the same as `high`. */
export const qualities = ["low", "medium", "high"] as const;
export type Quality = typeof qualities[number];

const puddles = "puddles";

/** Whether the quality picks this technique's option, rather than the scene. */
const byQuality = ({ presets, asked }: Technique): boolean => !!presets || !!asked;

/** Joins the settings to the board, which from here on draws puddles when they are wanted and it rains. */
export function createQuality(board: Board, settings: Pick<ViewSettings, "puddles" | "precipitation">)
{
    const single = (): string | undefined => board.choice().options[puddles];
    const shown = (): boolean =>
    {
        const option = single();
        return option === undefined ? settings.puddles === true : option !== "off";
    };
    const follow = (): void =>
    {
        const raining = settings.precipitation.kind !== "off";
        // Without rain a link has said nothing against puddles, so they come with the next rain.
        if (!raining) {settings.puddles ??= true;}
        board.ask(puddles, raining && settings.puddles === true);
    };
    const choose = (preset: Preset | undefined): void =>
    {
        // A link's own kind of puddles gives way to the level's; whether there are any stays.
        if (single() !== undefined) {settings.puddles = shown();}
        board.setPreset(preset, byQuality);
        follow();
    };
    const available = (): boolean =>
    {
        const technique = board.techniques.find(({ name }) => name === puddles);
        const option = single();
        return option !== undefined && option !== "off" || !technique || presetOption(technique, board.choice().preset, true) !== "off";
    };
    follow();
    return {
        /** Puts the board in step after the rain or the Puddles setting changed. */
        follow,
        /** The level drawn, or none where a link's single options make it another picture. */
        level: (): Quality | undefined =>
        {
            const { preset, options } = board.choice();
            const mixed = board.techniques.filter(byQuality).some(technique =>
            {
                const option = options[technique.name];
                if (option === undefined || technique.asked && option === "off") {return false;}
                return option !== presetOption(technique, preset, !!technique.asked);
            });
            return mixed ? undefined : qualities.find(name => name === preset) ?? "high";
        },
        /** Draws at a level, in place of any single option a link gave for what the levels decide. `high` is the default, so the address leaves it out. */
        choose: (level: Quality): void => { choose(level === "high" ? undefined : level); },
        /** Whether puddles show when it rains, and whether the level draws them at all. */
        puddles: { shown: (): boolean => shown() && available(), available },
        /** Wants puddles or not, over what a link said about them. */
        setPuddles: (on: boolean): void =>
        {
            settings.puddles = on;
            board.clear(puddles);
            follow();
        },
        /** Back to the best level, with puddles whenever it rains. */
        reset: (): void =>
        {
            choose(undefined);
            settings.puddles = true;
            follow();
        },
    };
}
