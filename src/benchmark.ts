import "./benchmark.css";

import { backendName } from "./backend.ts";
import { orientation, reportText } from "./benchmark-report.ts";
import type { BenchmarkHost } from "./benchmark-run.ts";
import { Interruption, runCase } from "./benchmark-run.ts";
import type { CaseId, Journal, Row, Viewport } from "./benchmark-suite.ts";
import { caseIds, cases, caseSearch, currentCase, emptyJournal, estimateMinutes, failCase, interruptSuite, openCase, passCase, readJournal, resumeSuite, startSuite, stopSuite, suites } from "./benchmark-suite.ts";
import { button, element } from "./menu-rows.ts";

// The benchmark's page behind `?benchmark`: choosing a run, its results as text to copy, and the
// line over a running case. Every case is a page load of its own, `?benchmark=C&…`, so each starts
// fresh and may use another backend. The journal (benchmark-suite.ts) goes along in the storage of
// this tab alone, so another tab never joins a run. Nothing is sent anywhere.

const slot = "stillpine.benchmark";
/** Display refreshes to time before the game loads. */
const refreshes = 40;

const here = (): Viewport => ({ width: innerWidth, height: innerHeight, ratio: devicePixelRatio });
const now = (): string => new Date().toISOString();
const store = (journal: Journal): void => { sessionStorage.setItem(slot, JSON.stringify(journal)); };
const paragraph = (text: string, className = ""): HTMLElement => element("p", className, [text]);

/** Loads the page of the current case, or the results once there is none. */
function go(journal: Journal): void
{
    const id = journal.suite?.interrupted === undefined ? currentCase(journal) : undefined;
    location.replace(location.pathname + (id ? caseSearch(id) : "?benchmark"));
}

/** What Chromium tells about the system beyond the user agent. */
async function readSystem(): Promise<string | undefined>
{
    const { userAgentData } = navigator as { userAgentData?: { getHighEntropyValues: (names: string[]) => Promise<{ platform?: string; platformVersion?: string; model?: string }> } };
    const known = await userAgentData?.getHighEntropyValues(["platformVersion", "model"]).catch(() => undefined);
    return [known?.platform, known?.platformVersion, known?.model].filter(Boolean).join(" ") || undefined;
}

/** Frames a second the browser gives a page that draws nothing. */
async function timeRefresh(): Promise<number>
{
    const times: number[] = [];
    while (times.length <= refreshes) {times.push(await new Promise<number>(resolve => { requestAnimationFrame(resolve); }));}
    const gaps = times.slice(1).map((time, i) => time - (times[i] ?? time)).sort((a, b) => a - b);
    // Clocks in whole milliseconds make the median jump, so take the mean without the outliers.
    const usual = gaps.slice(Math.floor(refreshes / 10), -Math.ceil(refreshes / 10));
    return 1000 * usual.length / usual.reduce((sum, gap) => sum + gap, 0);
}

function resultTable(rows: readonly Row[]): HTMLElement
{
    const line = (tag: "td" | "th", cells: readonly string[]): HTMLElement => element("tr", "", cells.map(cell => element(tag, "", [cell])));
    return element("table", "", [
        element("thead", "", [line("th", ["Case", "Backend", "Pixels", "fps", "p95 ms"])]),
        element("tbody", "", rows.map(({ id, measured, failure }) =>
        {
            if (measured)
            {
                const { backend, buffer, frames } = measured;
                return line("td", [id, backendName(backend), `${String(buffer.width)} × ${String(buffer.height)}`, frames.averageFps.toFixed(1), frames.p95Ms.toFixed(1)]);
            }
            const why = element("td", "failure", [`Failed: ${failure ?? ""}`]);
            why.colSpan = 4;
            return element("tr", "", [element("td", "", [id]), why]);
        })),
    ]);
}

/** Shows the choice of runs and the results so far. */
function showPage(start: Journal, system: string | undefined): void
{
    let journal = start;
    const update = (next: Journal): void =>
    {
        journal = next;
        store(journal);
    };
    const main = document.querySelector("main");
    if (main) {main.hidden = true;}
    const report = element("textarea");
    report.readOnly = true;
    report.ariaLabel = "Results as text";
    const write = (): void => { report.value = reportText(journal, { build: __BUILD__, userAgent: navigator.userAgent, system }); };
    const said = paragraph("", "quiet");
    said.role = "status";
    const copy = async (): Promise<void> =>
    {
        try
        {
            await navigator.clipboard.writeText(report.value);
            said.textContent = "Copied.";
        }
        catch
        {
            report.focus();
            report.setSelectionRange(0, report.value.length);
            said.textContent = "This browser did not allow copying. The text is selected: copy it by hand.";
        }
    };
    const run = (ids: readonly CaseId[]): void =>
    {
        update(startSuite(journal, ids));
        go(journal);
    };
    const act = (label: string, action: () => void, className = ""): HTMLButtonElement =>
    {
        const made = button(label, action);
        made.className = className;
        return made;
    };

    const notice = (): HTMLElement[] =>
    {
        const { suite, ended } = journal;
        if (suite)
        {
            const place = `Case ${currentCase(journal) ?? ""}, ${String(suite.at + 1)} of ${String(suite.cases.length)}, is waiting.`;
            return [element("div", "notice", [
                paragraph(`${suite.interrupted ?? "The run was interrupted."} ${place}`),
                element("div", "row", [
                    act("Resume", () => { update(resumeSuite(journal)); go(journal); }, "main"),
                    act("Stop", () => { update(stopSuite(journal)); show(); }),
                ]),
            ])];
        }
        return ended ? [element("div", "notice", [paragraph(ended)])] : [];
    };
    const results = (): HTMLElement[] =>
    {
        const { rows, latest, suite } = journal;
        if (rows.length === 0) {return [];}
        write();
        return [
            element("h2", "", ["Results"]),
            resultTable(rows),
            element("div", "row", [
                act("Copy results", () => { void copy(); }, "main"),
                ...latest && !suite ? [act(`Run again (${latest.join(", ")})`, () => { run(latest); })] : [],
                act("Clear results", () => { update({ ...journal, rows: [], ended: undefined }); show(); }),
            ]),
            said,
            report,
        ];
    };

    const model = element("input");
    Object.assign(model, { type: "text", value: journal.model, placeholder: "iPhone 16 Pro, iOS 26.2", autocomplete: "off" });
    model.addEventListener("input", () => { update({ ...journal, model: model.value.trim() }); write(); });
    const browser = element("select", "", ["", "Safari", "Boba in-app", "Chrome", "Other"].map(name =>
    {
        const option = element("option", "", [name || "Not given"]);
        option.value = name;
        return option;
    }));
    browser.value = journal.browser;
    browser.addEventListener("change", () => { update({ ...journal, browser: browser.value }); write(); });

    const reversed = element("input");
    reversed.type = "checkbox";
    const choice = (title: string, about: string, ids: readonly CaseId[]): HTMLElement =>
    {
        const minutes = estimateMinutes(ids.length);
        const made = act(title, () => { run(reversed.checked ? [...ids].reverse() : ids); });
        made.append(element("small", "", [`${about}, about ${String(minutes)} min`]));
        return made;
    };
    const size = paragraph("", "quiet");
    const showSize = (): void =>
    {
        const { width, height, ratio } = here();
        size.textContent = `This page is ${String(width)} × ${String(height)} in ${orientation(here())}, on a screen with DPR ${String(ratio)}. Turn the phone before you start, then leave it and the browser alone.`;
    };
    window.addEventListener("resize", showSize);
    showSize();
    const choices = [
        element("h2", "", ["Run"]),
        size,
        element("div", "choices", suites.map(({ name, about, cases: ids }) => choice(name, `${ids.length < caseIds.length ? `${ids.join(" and ")}: ` : ""}${about}`, ids))),
        element("label", "check", [reversed, "In reverse order"]),
        element("h2", "", ["Run one case"]),
        element("div", "choices", caseIds.map(id => choice(id, cases[id].name, [id]))),
        element("h2", "", ["For the report"]),
        element("label", "", ["Device and system (optional)", model]),
        element("label", "", ["Browser (optional)", browser]),
        paragraph(`Build ${__BUILD__}`, "quiet"),
    ];
    const sheet = element("section", "benchmark");
    sheet.ariaLabel = "Benchmark";
    const show = (): void =>
    {
        said.textContent = "";
        sheet.replaceChildren(
            element("h1", "", ["Stillpine benchmark"]),
            paragraph("Walks the same stretch of forest road in different settings and times the frames. The results stay in this tab until you copy them.", "quiet"),
            ...notice(), ...results(), ...choices,
        );
    };
    show();
    document.body.append(sheet);
}

/** Keeps keys, taps and the mouse from the game, which would leave the walk. */
function shieldGame(bar: HTMLElement): void
{
    for (const type of ["keydown", "keyup", "pointerdown", "pointermove", "pointerup", "mousedown", "mousemove", "mouseup", "touchstart", "touchmove", "touchend", "wheel", "click"])
    {
        window.addEventListener(type, event => { if (!(event.target instanceof Node && bar.contains(event.target))) {event.stopImmediatePropagation();} }, { capture: true, passive: true });
    }
    document.documentElement.classList.add("benchmarking");
}

/** Runs the case this page was opened for, then goes on to the next page. */
async function showCase(journal: Journal, id: CaseId, loadGame: () => void): Promise<void>
{
    const { suite } = journal;
    if (!suite) {return;}
    let over = false;
    /** The first ending counts, and goes to the next page unless this one is going away by itself. */
    const finish = (next: Journal, leaving = false): void =>
    {
        if (over) {return;}
        over = true;
        store(next);
        if (!leaving) {go(next);}
    };
    const words = element("span");
    words.role = "status";
    const bar = element("aside", "benchmark-bar", [words, button("Stop", () => { finish(stopSuite(journal)); })]);
    bar.ariaLabel = "Benchmark";
    // Only between the phases, so that nothing but the game changes on the page while it is timed.
    const phase = (text: string): void => { words.textContent = `Case ${id}, ${String(suite.at + 1)} of ${String(suite.cases.length)}. ${text}…`; };
    shieldGame(bar);
    document.body.append(bar);
    phase("Starting");

    const hidden = "The page was in the background.";
    window.addEventListener("pagehide", () => { finish(interruptSuite(journal, "The page was left or reloaded."), true); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) {finish(interruptSuite(journal, hidden));} });
    if (document.hidden)
    {
        finish(interruptSuite(journal, hidden));
        return;
    }
    // Going back can bring this page to life again after its run has ended or moved on.
    window.addEventListener("pageshow", event => { if (event.persisted) {go(readJournal(sessionStorage.getItem(slot)));} });
    let unfocused = !document.hasFocus();
    window.addEventListener("blur", () => { unfocused = true; });
    // Without touches a phone locks its screen in the middle of a run. Where this is refused, the run is interrupted then.
    void (navigator as { wakeLock?: WakeLock }).wakeLock?.request("screen").catch(() => undefined);

    const host: BenchmarkHost = {
        game: () => window.stillpine,
        failure: () => document.querySelector("#status.failure")?.textContent ?? undefined,
        viewport: here,
        now: () => performance.now(),
        sleep: ms => new Promise(resolve => { setTimeout(resolve, ms); }),
        phase,
    };
    try
    {
        const refreshRate = await timeRefresh();
        const loadedAt = performance.now();
        loadGame();
        const measured = await runCase(id, suite.viewport, loadedAt, host);
        const notes = [...measured.notes, ...unfocused ? ["The window was visible but did not have the focus all the time."] : []];
        finish(passCase(journal, { ...measured, notes, refreshRate }, now(), __BUILD__));
    }
    catch (error)
    {
        const reason = error instanceof Error ? error.message : String(error);
        finish(error instanceof Interruption ? interruptSuite(journal, reason) : failCase(journal, reason, now(), __BUILD__));
    }
}

/** Opens the page, or runs a case if a run of this tab came here for it. */
export async function openBenchmark(loadGame: () => void): Promise<void>
{
    const asked = new URLSearchParams(location.search).get("benchmark");
    let journal: Journal;
    try
    {
        journal = readJournal(sessionStorage.getItem(slot));
        store(journal);
    }
    catch
    {
        showPage(emptyJournal(), undefined);
        document.querySelector(".benchmark")?.replaceChildren(paragraph("The benchmark needs this site's storage to carry its results from one case to the next. Allow it in the browser's settings and reload."));
        return;
    }
    const opening = openCase(journal, asked, now(), __BUILD__);
    store(opening.journal);
    const id = currentCase(opening.journal);
    if (opening.action === "next") {go(opening.journal);}
    else if (opening.action === "run" && id) {await showCase(opening.journal, id, loadGame);}
    else {showPage(opening.journal, await readSystem());}
}
