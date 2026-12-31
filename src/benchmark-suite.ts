import type { Backend, BackendRequest } from "./backend.ts";
import { requestedBackend } from "./backend.ts";
import type { FrameTimes } from "./frame-stats.ts";

// What the benchmark runs and how far it is. Every case is a fresh page load, so the progress lives
// in a journal that the page (benchmark.ts) keeps in the tab's storage and reads back after each.
// The functions here take a journal and return the next one. A case that fails is tried once more
// and then listed as failed; one that is interrupted from outside waits until the player resumes.
// Pure, for the Node tests.

/** One configuration of the seeded walk. */
export interface BenchmarkCase
{
    name: string;
    /** Its settings, as any link gives them. */
    search: string;
}

/** The cases by letter, which other notes and reports refer to. */
export const cases = {
    A: { name: "Medium, DPR 2", search: "preset=medium&dpr=2" },
    B: { name: "Medium, DPR 1", search: "preset=medium&dpr=1" },
    C: { name: "Low, DPR 1", search: "preset=low&dpr=1" },
    D: { name: "Low, DPR 1, 512 shadow map", search: "preset=low&dpr=1&shadowmap=512" },
    E: { name: "Low, DPR 1, shadows off", search: "preset=low&dpr=1&shadows=off" },
    F: { name: "Low, DPR 1, forced WebGL 2", search: "preset=low&dpr=1&renderer=webgl" },
} as const satisfies Record<string, BenchmarkCase>;

/** A case's letter. */
export type CaseId = keyof typeof cases;

/** All letters, in order. */
export const caseIds = Object.keys(cases) as CaseId[];

/** The runs on offer besides a single case. */
export const suites = [
    { name: "Quick", about: "WebGPU against WebGL 2", cases: ["C", "F"] },
    { name: "Resolution", about: "DPR 2 against DPR 1", cases: ["A", "B"] },
    { name: "Full", about: "All six cases", cases: caseIds },
] as const satisfies readonly { name: string; about: string; cases: readonly CaseId[] }[];

/** The pairs of cases that differ in one thing. */
export const comparisons: readonly (readonly [CaseId, CaseId])[] = [["A", "B"], ["B", "C"], ["C", "D"], ["C", "E"], ["C", "F"]];

/** Seconds of walking before the timing starts, and of the timed walk. */
export const warmUpSeconds = 5;
export const timedSeconds = 30;
/** Loading a case takes some more seconds, longer on a phone. */
const loadingSeconds = 15;

/** Roughly how many minutes `count` cases take. */
export function estimateMinutes(count: number): number
{
    return Math.ceil(count * (loadingSeconds + warmUpSeconds + timedSeconds) / 60);
}

// The plain planting, ground and bank, so results stay comparable with those from before the fuller one was the default.
const planting = "plants:001,verge:001,ground:001,feet:off";
const bank = "gravel:off";

/** The address of a case. */
export function caseSearch(id: CaseId): string
{
    return `?benchmark=${id}&seed=1&route&${cases[id].search}&fx=${planting}&water=${bank}&idle=off`;
}

/** What a case asks for: its backend, and device pixels per CSS pixel. */
export function caseRequest(id: CaseId): { backend: BackendRequest; ratio: number }
{
    const search = caseSearch(id);
    return { backend: requestedBackend(search), ratio: Number(new URLSearchParams(search).get("dpr")) };
}

/** The page's size in CSS pixels and the screen's device pixels per CSS pixel. */
export interface Viewport
{
    width: number;
    height: number;
    ratio: number;
}

/** What one case measured. */
export interface Measured
{
    /** The backend that drew, whatever was asked for. */
    backend: Backend;
    /** The drawing buffer in device pixels. */
    buffer: { width: number; height: number };
    viewport: Viewport;
    frames: FrameTimes;
    /** From loading the game to its first frame, and from there until its shaders were ready. */
    startMs: number;
    shaderMs: number;
    /** Frames a second the browser gave the page before the game was loaded. */
    refreshRate: number;
    /** What to know when reading the numbers. */
    notes: string[];
}

/** A finished case: measured, or failed for good. */
export interface Row
{
    id: CaseId;
    /** When it ended, as an ISO time. */
    at: string;
    build: string;
    attempts: number;
    measured?: Measured;
    failure?: string;
}

/** A run under way. */
export interface Suite
{
    cases: CaseId[];
    /** The index of the current case. */
    at: number;
    attempt: number;
    /** Whether the current attempt's page has opened. */
    begun: boolean;
    /** The size of the first measured case, which the others must share. */
    viewport?: Viewport;
    /** Why it waits for the player to resume. */
    interrupted?: string;
}

/** Everything the benchmark remembers in this tab. */
export interface Journal
{
    version: 1;
    /** The player's words for the device and the browser. */
    model: string;
    browser: string;
    rows: Row[];
    suite?: Suite;
    /** The cases of the latest run, for running it again. */
    latest?: CaseId[];
    /** How the latest run ended. */
    ended?: string;
}

const attemptsAllowed = 2;
/** Older rows make way, so the journal never outgrows the storage. */
const rowsKept = 60;

/** A journal without any runs. */
export function emptyJournal(): Journal
{
    return { version: 1, model: "", browser: "", rows: [] };
}

/** Reads a stored journal; anything unreadable is an empty one. */
export function readJournal(text: string | null): Journal
{
    try
    {
        const stored = JSON.parse(text ?? "") as Partial<Journal> | null;
        if (stored?.version !== 1 || !Array.isArray(stored.rows)) {return emptyJournal();}
        const journal: Journal = { ...emptyJournal(), ...stored };
        return currentCase(journal) ? journal : { ...journal, suite: undefined };
    }
    catch {return emptyJournal();}
}

/** The case a run is at, if there is a run. */
export function currentCase({ suite }: Journal): CaseId | undefined
{
    return suite?.cases[suite.at];
}

/** Starts a run of the given cases; earlier rows stay. */
export function startSuite(journal: Journal, ids: readonly CaseId[]): Journal
{
    return { ...journal, latest: [...ids], ended: undefined, suite: { cases: [...ids], at: 0, attempt: 1, begun: false } };
}

/** Ends the current case with a row and moves on to the next. */
function finishCase(journal: Journal, suite: Suite, row: Omit<Row, "id" | "attempts">): Journal
{
    const id = suite.cases[suite.at];
    if (!id) {return { ...journal, suite: undefined };}
    const rows = [...journal.rows, { id, attempts: suite.attempt, ...row }].slice(-rowsKept);
    const next: Suite = { ...suite, at: suite.at + 1, attempt: 1, begun: false, viewport: suite.viewport ?? row.measured?.viewport };
    const over = next.at >= suite.cases.length;
    return { ...journal, rows, suite: over ? undefined : next, ended: over ? "Finished." : undefined };
}

/** Keeps the current case's measurement. */
export function passCase(journal: Journal, measured: Measured, at: string, build: string): Journal
{
    return journal.suite ? finishCase(journal, journal.suite, { at, build, measured }) : journal;
}

/** Has the current case tried again, or lists it as failed after the last attempt. */
export function failCase(journal: Journal, failure: string, at: string, build: string): Journal
{
    const { suite } = journal;
    if (!suite) {return journal;}
    if (suite.attempt < attemptsAllowed) {return { ...journal, suite: { ...suite, attempt: suite.attempt + 1, begun: false } };}
    return finishCase(journal, suite, { at, build, failure });
}

/** Has the run wait at its current case. The first reason counts. */
export function interruptSuite(journal: Journal, reason: string): Journal
{
    const { suite } = journal;
    return suite ? { ...journal, suite: { ...suite, begun: false, interrupted: suite.interrupted ?? reason } } : journal;
}

/** Goes on with the case that was interrupted, from its start. */
export function resumeSuite(journal: Journal): Journal
{
    const { suite } = journal;
    return suite ? { ...journal, suite: { ...suite, attempt: 1, begun: false, interrupted: undefined } } : journal;
}

/** Ends the run; its finished rows stay. */
export function stopSuite(journal: Journal): Journal
{
    const id = currentCase(journal);
    return id ? { ...journal, suite: undefined, ended: `Stopped at case ${id}.` } : journal;
}

/** What a page opened at a case does: `run` it, go to the `next` page because this load is a reload after a crash, or show the `menu`. */
export type Opening = { action: "run" | "next" | "menu"; journal: Journal };

/** Opens a case's address. Only the page that a run itself went to measures anything, so a copied link never does. */
export function openCase(journal: Journal, asked: string | null, at: string, build: string): Opening
{
    const { suite } = journal;
    const id = currentCase(journal);
    if (!suite || !id) {return { action: "menu", journal };}
    if (suite.interrupted !== undefined) {return { action: "menu", journal };}
    if (asked !== id) {return { action: "menu", journal: interruptSuite(journal, `The page was left at case ${id}.`) };}
    // Leaving a page in the usual way interrupts the run, so this one ended without a word.
    if (suite.begun) {return { action: "next", journal: failCase(journal, "The browser closed or reloaded the page during the case, perhaps for lack of memory.", at, build) };}
    return { action: "run", journal: { ...journal, suite: { ...suite, begun: true } } };
}
