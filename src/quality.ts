import type { Board, FxChoice, Preset, Technique } from "./fx.ts";
import { createBoard, presetOption } from "./fx.ts";
import type { ViewSettings } from "./settings.ts";

// The player's settings for how much to draw: Quality, which is the switchboard's preset
// (`?preset=`), Puddles (`?puddles=`), Undergrowth, three choices made of the techniques
// `undergrowth`, `plants` and `verge` (`?fx=`), and the forest floor, which is `palette`. They sit between the menu and the board (fx.ts) and
// leave alone whatever describes the scene itself: light, rain, and techniques no preset decides,
// such as the dense north road. So a change of scene sets those and calls `follow`,
// a new address carries them all along, and the player's choices hold.
// A change can be drafted and rehearsed first, for quality-change.ts to compile what it needs.
// Pure, for the Node tests.

/** The levels the menu offers, as presets; `ultra` draws the same as `high`. */
export const qualities = ["low", "medium", "high"] as const;
export type Quality = typeof qualities[number];

/** How much grows on the forest floor: nothing, grass and bilberry, or ferns, heather and more as well. */
export const undergrowths = ["off", "simple", "full"] as const;
export type Undergrowth = typeof undergrowths[number];

/** What the forest floor is made of, as the options of the technique `palette`: brown needle soil with some moss, or moss nearly everywhere. */
export const forestFloors = ["duff", "001"] as const;
export type ForestFloor = typeof forestFloors[number];

const puddles = "puddles";
const undergrowth = "undergrowth";

/** What the player chose, to be drawn later. */
export interface Plan
{
    choice: FxChoice;
    puddles: boolean | undefined;
}

/** The player's settings as the menu shows and changes them. */
export interface QualitySettings
{
    /** Puts the board in step after the rain or the Puddles setting changed. */
    follow: () => void;
    /** The level drawn, or none where a link's single options make it another picture. */
    level: () => Quality | undefined;
    /** Draws at a level, in place of any single option a link gave for what the levels decide. `high` is the default, so the address leaves it out. */
    choose: (level: Quality) => void;
    /** Whether puddles show when it rains, and whether the level draws them at all. */
    puddles: { shown: () => boolean; available: () => boolean };
    /** Wants puddles or not, over what a link said about them. */
    setPuddles: (on: boolean) => void;
    /** How much undergrowth shows, or none of these where a link mixes its own, and whether the level draws any. */
    undergrowth: { shown: () => Undergrowth | undefined; available: () => boolean };
    setUndergrowth: (amount: Undergrowth) => void;
    forestFloor: () => ForestFloor;
    setForestFloor: (floor: ForestFloor) => void;
    /** Back to the best level, with all undergrowth on needle soil, and puddles whenever it rains. */
    reset: () => void;
    /** The same settings on a board nobody draws from, to try a change on. */
    draft: () => QualitySettings;
    plan: () => Plan;
    /** Draws what a draft has come to. */
    adopt: (plan: Plan) => void;
    /** Draws it only while `run` works. */
    rehearse: <T>(plan: Plan, run: () => T) => T;
}

/** Whether the quality picks this technique's option, rather than the scene. */
const byQuality = ({ presets, asked }: Technique): boolean => !!presets || !!asked;

/** Joins the settings to the board, which from here on draws puddles when they are wanted and it rains. */
export function createQuality(board: Board, settings: Pick<ViewSettings, "puddles" | "precipitation">): QualitySettings
{
    const single = (): string | undefined => board.choice().options[puddles];
    const shown = (): boolean =>
    {
        const option = single();
        return option === undefined ? settings.puddles === true : option !== "off";
    };
    const follow = (): void =>
    {
        const raining = settings.precipitation.kind === "rain";
        // Without rain a link has said nothing against puddles, so they come with the next rain.
        if (!raining) {settings.puddles ??= true;}
        board.ask(puddles, raining && settings.puddles === true);
    };
    /** Undergrowth switched off by itself is the player's setting, which levels neither count nor clear. */
    const bare = (technique: Technique): boolean => technique.name === undergrowth && board.choice().options[undergrowth] === "off";
    const choose = (preset: Preset | undefined): void =>
    {
        // A link's own kind of puddles gives way to the level's; whether there are any stays.
        if (single() !== undefined) {settings.puddles = shown();}
        const cleared = board.techniques.filter(technique => byQuality(technique) && !bare(technique));
        board.setPreset(preset, technique => cleared.includes(technique));
        follow();
    };
    const available = (): boolean =>
    {
        const technique = board.techniques.find(({ name }) => name === puddles);
        const option = single();
        return option !== undefined && option !== "off" || !technique || presetOption(technique, board.choice().preset, true) !== "off";
    };
    const grows = (): boolean =>
    {
        const { preset, options } = board.choice();
        const technique = board.techniques.find(({ name }) => name === undergrowth);
        const option = options[undergrowth];
        return option !== undefined && option !== "off" || !!technique && presetOption(technique, preset) !== "off";
    };
    const setUndergrowth = (amount: Undergrowth): void =>
    {
        if (amount === "off")
        {
            board.set(undergrowth, "off");
            return;
        }
        if (board.choice().options[undergrowth] === "off") {board.clear(undergrowth);}
        board.clear("verge");
        if (amount === "simple") {board.set("plants", "001");}
        else {board.clear("plants");}
    };
    const setForestFloor = (floor: ForestFloor): void =>
    {
        if (floor === "duff") {board.clear("palette");}
        else {board.set("palette", floor);}
    };
    const adopt = (plan: Plan): void =>
    {
        settings.puddles = plan.puddles;
        board.load(plan.choice);
        follow();
    };
    follow();
    return {
        follow,
        level: () =>
        {
            const { preset, options } = board.choice();
            const mixed = board.techniques.filter(byQuality).some(technique =>
            {
                const option = options[technique.name];
                if (option === undefined || bare(technique) || technique.asked && option === "off") {return false;}
                return option !== presetOption(technique, preset, !!technique.asked);
            });
            return mixed ? undefined : qualities.find(name => name === preset) ?? "high";
        },
        choose: level => { choose(level === "high" ? undefined : level); },
        puddles: { shown: () => shown() && available(), available },
        setPuddles: on =>
        {
            settings.puddles = on;
            board.clear(puddles);
            follow();
        },
        undergrowth: {
            shown: () =>
            {
                if (board.option(undergrowth) === "off") {return "off";}
                if (board.option("plants") === "001") {return "simple";}
                return board.option("verge") === "bands" ? "full" : undefined;
            },
            available: grows,
        },
        setUndergrowth,
        forestFloor: () => forestFloors.find(name => name === board.option("palette")) ?? "duff",
        setForestFloor,
        reset: () =>
        {
            setUndergrowth("full");
            setForestFloor("duff");
            choose(undefined);
            settings.puddles = true;
            follow();
        },
        draft: () => createQuality(createBoard(board.techniques, board.choice(), "webgpu"), {
            puddles: settings.puddles,
            get precipitation() { return settings.precipitation; },
        }),
        plan: () => ({ choice: board.choice(), puddles: settings.puddles }),
        adopt,
        rehearse: (plan, run) =>
        {
            const before = settings.puddles;
            try
            {
                return board.rehearse(() =>
                {
                    adopt(plan);
                    return run();
                });
            }
            finally {settings.puddles = before;}
        },
    };
}
