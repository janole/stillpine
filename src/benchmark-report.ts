import { backendName } from "./backend.ts";
import type { CaseId, Journal, Measured, Row, Viewport } from "./benchmark-suite.ts";
import { caseRequest, cases, comparisons } from "./benchmark-suite.ts";

// The benchmark's results as text to copy, one block per row so it reads well in a chat on a phone.
// Rounds only here. Pure, for the Node tests.

/** What the page knows about itself when the report is written. */
export interface ReportPlace
{
    build: string;
    userAgent: string;
    /** More precise words about the system than the user agent has, where the browser gives them. */
    system?: string;
}

const dimensions = ({ width, height }: { width: number; height: number }): string => `${String(width)} × ${String(height)}`;
const milliseconds = (ms: number): string => `${ms.toFixed(1)} ms`;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const percent = (share: number): string => `${(share * 100).toFixed(1)} %`;

/** How a page is held. */
export function orientation({ width, height }: Pick<Viewport, "width" | "height">): "portrait" | "landscape"
{
    return height > width ? "portrait" : "landscape";
}

/** Below this many frames a second, the browser itself holds the page back. */
const slowRefresh = 40;

function measuredLines(id: CaseId, { backend, buffer, viewport, frames, startMs, shaderMs, refreshRate, notes }: Measured): string[]
{
    return [
        `Backend: ${backendName(backend)}${caseRequest(id).backend === "webgl" ? " (forced)" : ""}`,
        `Drawing buffer: ${dimensions(buffer)} (CSS ${dimensions(viewport)} ${orientation(viewport)}, DPR ${String(caseRequest(id).ratio)} asked, screen has ${String(viewport.ratio)})`,
        `Average ${frames.averageFps.toFixed(1)} fps, ${String(frames.frames)} frames in ${seconds(frames.elapsedMs)}`,
        `Intervals: median ${milliseconds(frames.medianMs)}, p95 ${milliseconds(frames.p95Ms)}, worst ${milliseconds(frames.worstMs)}`,
        `Over 33.3 ms: ${percent(frames.over33)}, over 50 ms: ${percent(frames.over50)}`,
        `First frame after ${seconds(startMs)}, shaders ready ${seconds(shaderMs)} later`,
        `Refresh before loading: ${refreshRate.toFixed(0)} per second`,
        ...notes.map(note => `Note: ${note}`),
        ...refreshRate < slowRefresh ? ["Note: The browser gave few frames even before the game loaded. Check Low Power Mode."] : [],
    ];
}

/** What stands in the way of comparing the latest rows of cases that belong together. */
export function comparisonNotes(rows: readonly Row[]): string[]
{
    const latest = (id: CaseId): Measured | undefined => rows.filter(row => row.id === id && row.measured).at(-1)?.measured;
    return comparisons.flatMap(([a, b]) =>
    {
        const first = latest(a);
        const second = latest(b);
        if (!first || !second) {return [];}
        const notes: string[] = [];
        const forced = caseRequest(b).backend === "webgl";
        if (forced && first.backend === second.backend) {notes.push(`${a} and ${b} both drew with ${backendName(first.backend)}, so they say nothing about WebGPU.`);}
        if (!forced && first.backend !== second.backend) {notes.push(`${a} drew with ${backendName(first.backend)} and ${b} with ${backendName(second.backend)}, so more than their settings differs.`);}
        if (dimensions(first.viewport) !== dimensions(second.viewport)) {notes.push(`${a} and ${b} ran at different page sizes.`);}
        return notes;
    });
}

/** The whole report. */
export function reportText({ model, browser, rows }: Journal, { build, userAgent, system }: ReportPlace): string
{
    const blocks = rows.map((row, index) =>
    {
        const title = `${String(index + 1)}. Case ${row.id}: ${cases[row.id].name}`;
        const about = [row.at, row.build !== build && `build ${row.build}`, row.attempts > 1 && `attempt ${String(row.attempts)}`].filter(Boolean).join(", ");
        const lines = row.measured ? measuredLines(row.id, row.measured) : [`FAILED: ${row.failure ?? "no reason given"}`];
        return [title, about, ...lines].join("\n");
    });
    const notes = comparisonNotes(rows);
    return [
        ["Stillpine benchmark", `Build: ${build}`, `Device: ${model || "not given"}`, `Browser: ${browser || "not given"}`, ...system ? [`System: ${system}`] : [], `User agent: ${userAgent}`].join("\n"),
        ...blocks,
        ...notes.length > 0 ? [["Comparing", ...notes].join("\n")] : [],
        "Intervals are the time between delivered frames, limited by the refresh rate. They are not GPU times.",
    ].join("\n\n");
}
