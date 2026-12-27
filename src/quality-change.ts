import type { Plan, QualitySettings } from "./quality.ts";

// Changes the quality while the game goes on. A new level needs shaders nobody has compiled yet,
// and drawing it at once would hold the page until they are ready. So the player's choice is
// drafted first, and each view of the scene is dressed in it for a moment, between two frames, to
// see what to compile. The old picture stays until all of that is ready. Pure, for the Node tests.

/** What a change needs from the page. */
export interface ChangeSteps
{
    /** The views of the scene. Each prepares what it would draw now, a step at a time, and resolves to whether there is another step. */
    views: readonly ((first: boolean) => Promise<boolean>)[];
    /** Resolves after a frame or so. */
    pause: () => Promise<unknown>;
    /** Called when the draft changes, is drawn or is dropped. */
    changed: () => void;
}

/** Prepares changes of the quality settings, one after the other, and draws them when they are ready. */
export function createQualityChange(quality: QualitySettings, { views, pause, changed }: ChangeSteps)
{
    let draft: QualitySettings | undefined;
    // What the draft started from. Whoever changes that meanwhile has the last word.
    let origin = "";
    let version = 0;
    let working: Promise<void> | undefined;
    const drawn = (): string =>
    {
        const { preset, options } = quality.plan().choice;
        return JSON.stringify([preset, Object.entries(options).sort()]);
    };
    const drop = (): void =>
    {
        version++;
        if (!draft) {return;}
        draft = undefined;
        changed();
    };
    const prepareViews = async (plan: Plan, known: number): Promise<void> =>
    {
        // What is drawn for the first time is built in the first rehearsal, with no time left to
        // compile. It can bring a mirror with a view of its own.
        quality.rehearse(plan, () => undefined);
        await pause();
        for (const view of views)
        {
            let first = true;
            let more = true;
            while (more && known === version && drawn() === origin)
            {
                const start = first;
                // A shader that fails here fails again when it is drawn, and is reported there.
                more = await quality.rehearse(plan, () => view(start)).catch(() => false);
                first = false;
            }
        }
    };
    const prepare = async (): Promise<void> =>
    {
        while (draft)
        {
            const known = version;
            const plan = draft.plan();
            await prepareViews(plan, known);
            if (known !== version) {continue;}
            if (drawn() !== origin)
            {
                drop();
                return;
            }
            draft = undefined;
            quality.adopt(plan);
            changed();
        }
    };
    return {
        /** The settings as chosen, whether or not they are drawn yet. */
        chosen: (): QualitySettings => draft ?? quality,
        /** Whether a choice is waiting for its shaders. */
        waiting: (): boolean => draft !== undefined,
        /** Changes the settings; resolves once the change is drawn or dropped. */
        change: (apply: (settings: QualitySettings) => void): Promise<void> =>
        {
            if (!draft)
            {
                draft = quality.draft();
                origin = drawn();
            }
            apply(draft);
            version++;
            changed();
            working ??= prepare().catch((error: unknown) =>
            {
                drop();
                throw error;
            }).finally(() => { working = undefined; });
            return working;
        },
        /** Puts the settings in step with the rain, also those still waiting, which start over. To be called when the light changes too. */
        follow: (): void =>
        {
            quality.follow();
            if (!draft) {return;}
            draft.follow();
            version++;
        },
        /** Forgets a choice that is not drawn yet, because something else set the quality. */
        drop,
    };
}
