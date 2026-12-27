// Runs a check of the built page inside the page, on the real GPU: `start()` begins it, `status()`
// reads its progress and result, `stop()` ends it. Nothing has to wait for the whole run in one
// call. The steps load only when asked for. A run ends by itself at a time limit, and its signal
// aborts with every ending, so whatever the steps opened closes before the result shows.
// Only one runs at a time: over plain http the check starts on one port alone, which one server on
// the machine can hold (`pnpm run preview:check`), and a lock covers two tabs of the same site.
// Knows nothing about the game, so the Node tests can drive it.

/** The port `preview:check` serves on. Sister games use the same one, so their checks wait for each other too. */
export const checkPort = "4180";

/** How far a check is, or how it ended. `refused` means it never ran, which says nothing about the page. */
export interface CheckStatus
{
    state: "idle" | "running" | "passed" | "failed" | "stopped" | "refused";
    /** What it is doing, or was doing when it ended. */
    step: string;
    /** The steps that passed. */
    passed: string[];
    seconds: number;
    /** What the steps measured. */
    results: Record<string, unknown>;
    /** Why it failed or was refused. */
    error?: string;
}

/** What the steps of a check get. */
export interface CheckRun
{
    /** Aborts when the run ends, however it does. */
    signal: AbortSignal;
    /** Names the step that begins; the one before it has passed. */
    step: (name: string) => void;
    /** Keeps a measurement for the result. */
    note: (name: string, value: unknown) => void;
}

/** The steps of a check. They throw at the first fault. */
export type CheckSteps = (run: CheckRun) => Promise<void>;

/** The parts of a check that belong to the page. */
export interface CheckHost
{
    load: () => Promise<CheckSteps>;
    /** Stops the page's own drawing for good. */
    hold: () => void;
    /** Why the check cannot run here, if it cannot. */
    refusal: () => string | undefined;
    /** Seconds until the check gives up. */
    limit: number;
    /** Calls `run` with the machine's or browser's lock held, or with false if another check has it. */
    alone: (run: (free: boolean) => Promise<void>) => Promise<unknown>;
}

/** Why a check cannot start at this address: over http only the check's own port keeps a second one out. */
export function wrongPlace({ protocol, port }: Pick<Location, "protocol" | "port">): string | undefined
{
    return protocol === "https:" || port === checkPort ? undefined : `The check runs only on port ${checkPort}, so that there is one at a time: pnpm run build && pnpm run preview:check.`;
}

/** What it is doing before its first step. */
const loading = "loading";

/** Runs `run` under a browser-wide lock for this site. */
export const lockTab: CheckHost["alone"] = run => navigator.locks.request("page-check", { ifAvailable: true }, lock => run(lock !== null));

/** A check that can be started, read and stopped. */
export function createPageCheck(host: CheckHost)
{
    let status: CheckStatus = { state: "idle", step: "", passed: [], seconds: 0, results: {} };
    let began = 0;
    let ending: AbortController | undefined;

    const seconds = (): number => Math.round((performance.now() - began) / 100) / 10;
    const read = (): CheckStatus => structuredClone(status.state === "running" ? { ...status, seconds: seconds() } : status);
    const finish = (state: CheckStatus["state"], error?: string): void =>
    {
        // The first ending counts: a step cut off by it fails too.
        if (status.state !== "running") {return;}
        ending?.abort();
        status = { ...status, state, seconds: seconds(), ...error === undefined ? {} : { error } };
    };

    const work = async (signal: AbortSignal): Promise<void> =>
    {
        const over = (): boolean => signal.aborted;
        const steps = await host.load();
        if (over()) {return;}
        await steps({
            signal,
            step: name =>
            {
                if (over()) {throw new Error("The check is over.");}
                if (status.step !== loading) {status.passed.push(status.step);}
                status.step = name;
            },
            note: (name, value) => { if (!over()) {status.results[name] = value;} },
        });
        if (over()) {return;}
        status.passed.push(status.step);
        finish("passed");
    };

    const start = (): CheckStatus =>
    {
        if (status.state === "running") {return read();}
        began = performance.now();
        status = { state: "running", step: loading, passed: [], seconds: 0, results: {} };
        const refusal = host.refusal();
        if (refusal)
        {
            finish("refused", refusal);
            return read();
        }
        const own = new AbortController();
        ending = own;
        const limit = setTimeout(() => { finish("failed", `Not done after ${String(host.limit)} s, during "${status.step}".`); }, host.limit * 1000);
        own.signal.addEventListener("abort", () => { clearTimeout(limit); });
        const fail = (error: unknown): void => { if (!own.signal.aborted) {finish("failed", error instanceof Error ? error.message : String(error));} };
        host.alone(async free =>
        {
            if (own.signal.aborted) {return;}
            if (!free)
            {
                finish("refused", "Another tab is running the check.");
                return;
            }
            host.hold();
            await work(own.signal).catch(fail);
        }).catch(fail);
        return read();
    };

    return {
        /** Starts the check, unless it is running, and returns at once. The page's own scene stands still from then on, until it is reloaded. */
        start,
        /** The progress, or the result once it has ended. */
        status: read,
        /** Ends the check without a result. */
        stop: (): CheckStatus =>
        {
            finish("stopped");
            return read();
        },
    };
}
