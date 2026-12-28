import assert from "node:assert/strict";
import { test } from "node:test";

import { comparisonNotes, reportText } from "../src/benchmark-report.ts";
import { Interruption, runCase } from "../src/benchmark-run.ts";
import { caseIds, caseSearch, currentCase, emptyJournal, failCase, interruptSuite, openCase, passCase, readJournal, resumeSuite, startSuite, stopSuite, suites, wantsBenchmark } from "../src/benchmark-suite.ts";
import { frameStats } from "../src/frame-stats.ts";
import { readFx } from "../src/fx.ts";
import { opensCards } from "../src/scenes.ts";
import { readSettings } from "../src/settings.ts";
import { techniques } from "../src/techniques.ts";

// The benchmark without a browser: its cases, its progress across page loads, its statistics, and
// what it refuses to measure.

const at = "2026-01-01T10:00:00.000Z";
const phone = { width: 390, height: 844, ratio: 3 };
const measuredOn = (backend, viewport = phone) => ({
    backend, viewport, buffer: { width: viewport.width, height: viewport.height },
    frames: frameStats([16, 17, 34, 51]), startMs: 3000, shaderMs: 500, refreshRate: 60, notes: [],
});
const open = (journal, asked = currentCase(journal)) => openCase(journal, asked, at, "b1");
const suiteOf = name => suites.find(suite => suite.name === name).cases;

test("frame statistics use every interval unrounded", () =>
{
    const stats = frameStats([50.01, 10, 33.3, 33.31, 20]);
    assert.equal(stats.frames, 5);
    assert.ok(Math.abs(stats.elapsedMs - 146.62) < 1e-9);
    assert.ok(Math.abs(stats.averageFps - 5000 / 146.62) < 1e-9);
    assert.equal(stats.medianMs, 33.3);
    assert.equal(stats.p95Ms, 50.01);
    assert.equal(stats.worstMs, 50.01);
    assert.equal(stats.over33, 0.4);
    assert.equal(stats.over50, 0.2);
    assert.equal(frameStats([]).frames, 0);
    assert.ok(Number.isNaN(frameStats([]).medianMs));
});

test("the runs hold the cases they name", () =>
{
    assert.deepEqual(suiteOf("Quick"), ["C", "F"]);
    assert.deepEqual(suiteOf("Resolution"), ["A", "B"]);
    assert.deepEqual(suiteOf("Full"), ["A", "B", "C", "D", "E", "F"]);
});

test("every case walks the same seeded route at a fixed resolution", () =>
{
    const wanted = {
        A: ["medium", 2], B: ["medium", 1], C: ["low", 1],
        D: ["low", 1], E: ["low", 1], F: ["low", 1],
    };
    for (const id of caseIds)
    {
        const search = caseSearch(id);
        const settings = readSettings(search);
        const { preset } = readFx(techniques, search);
        assert.deepEqual([preset, settings.pixelRatio], wanted[id], id);
        assert.deepEqual([settings.seed, settings.route, settings.idle, settings.fps, settings.rest], [1, "down", false, undefined, false], id);
    }
    assert.equal(readSettings(caseSearch("D")).shadowMapSize, 512);
    assert.equal(readFx(techniques, caseSearch("E")).options.shadows, "off");
    assert.equal(new URLSearchParams(caseSearch("F")).get("renderer"), "webgl");
});

test("only ?benchmark opens the benchmark", () =>
{
    for (const search of ["", "?seed=1", "?seed=1&route&preset=low&dpr=1&idle=off", "?scene=lake", "?renderer=webgl"]) {assert.equal(wantsBenchmark(search), false, search);}
    assert.ok(wantsBenchmark("?benchmark"));
    assert.ok(!opensCards("?benchmark"));
});

test("a run carries its rows from page to page", () =>
{
    let { action, journal } = open(startSuite(emptyJournal(), ["C", "F"]));
    assert.equal(action, "run");
    journal = readJournal(JSON.stringify(passCase(journal, measuredOn("webgpu"), at, "b1")));
    assert.equal(currentCase(journal), "F");
    assert.deepEqual(journal.suite.viewport, phone);
    ({ action, journal } = open(journal));
    assert.equal(action, "run");
    journal = passCase(journal, measuredOn("webgl"), at, "b1");
    assert.equal(journal.suite, undefined);
    assert.deepEqual(journal.rows.map(({ id, measured }) => [id, measured.backend]), [["C", "webgpu"], ["F", "webgl"]]);
    assert.deepEqual(startSuite(journal, journal.latest).rows, journal.rows);
});

test("an address alone never starts or repeats a case", () =>
{
    assert.equal(open(emptyJournal(), "C").action, "menu");
    const { action, journal } = open(startSuite(emptyJournal(), ["C", "F"]), "F");
    assert.equal(action, "menu");
    assert.match(journal.suite.interrupted, /case C/);
    assert.equal(open(journal).action, "menu");
});

test("a failing case is tried twice, then listed, and the run goes on", () =>
{
    let { journal } = open(startSuite(emptyJournal(), ["C", "F"]));
    journal = failCase(journal, "no frames", at, "b1");
    assert.deepEqual([currentCase(journal), journal.suite.attempt, journal.rows.length], ["C", 2, 0]);
    journal = failCase(open(journal).journal, "no frames", at, "b1");
    assert.deepEqual([currentCase(journal), journal.suite.attempt], ["F", 1]);
    assert.deepEqual([journal.rows[0].failure, journal.rows[0].attempts], ["no frames", 2]);
});

test("a page the browser killed counts as a failed try, so a crash cannot repeat for ever", () =>
{
    let journal = startSuite(emptyJournal(), ["C"]);
    const actions = [];
    for (let load = 0; load < 5; load++)
    {
        const opening = open(journal, "C");
        actions.push(opening.action);
        ({ journal } = opening);
    }
    assert.deepEqual(actions, ["run", "next", "run", "next", "menu"]);
    assert.match(journal.rows[0].failure, /closed or reloaded/);
    assert.equal(journal.suite, undefined);
});

test("an interrupted run waits, resumes at its case and keeps the size it began with", () =>
{
    let { journal } = open(startSuite(emptyJournal(), ["C", "F"]));
    journal = open(passCase(journal, measuredOn("webgpu"), at, "b1")).journal;
    journal = interruptSuite(interruptSuite(journal, "background"), "left");
    assert.equal(journal.suite.interrupted, "background");
    assert.equal(open(journal).action, "menu");
    journal = resumeSuite(journal);
    assert.deepEqual([currentCase(journal), open(journal).action], ["F", "run"]);
    assert.deepEqual(journal.suite.viewport, phone);
});

test("stopping ends the run and keeps its rows", () =>
{
    const { journal } = open(startSuite(emptyJournal(), ["C", "F"]));
    const stopped = stopSuite(passCase(journal, measuredOn("webgpu"), at, "b1"));
    assert.equal(stopped.suite, undefined);
    assert.equal(stopped.rows.length, 1);
    assert.equal(open(stopped, "F").action, "menu");
});

test("an unreadable journal is an empty one", () =>
{
    for (const text of [null, "", "{", "null", "{\"version\":2,\"rows\":[]}", "{\"version\":1}"]) {assert.deepEqual(readJournal(text), emptyJournal());}
});

/** A game and page on a clock of their own. `change` runs at every poll with the milliseconds so far and the parts to spoil. */
function setUp({ backend = "webgpu", ratio = 1, change = () => undefined } = {})
{
    let time = 0;
    const phases = [];
    const state = { viewport: { ...phone }, drawing: true, calls: 200, mode: "route", failure: undefined, waiting: 0 };
    const canvas = { width: 390 * ratio, height: 844 * ratio };
    const game = {
        canvas, backend, frames: 0, loadMs: 2000,
        drawCalls: () => state.calls,
        pose: () => ({ mode: state.mode }),
        menu: () => ({ open: false }),
        route: () => undefined,
        caughtUp: () => Promise.resolve(),
        stream: () => ({ waiting: state.waiting }),
        measure: seconds => new Promise(resolve =>
        {
            const end = time + seconds * 1000;
            const covered = [];
            game.onPoll = () =>
            {
                if (state.drawing) {covered.push(250);}
                if (time >= end) {resolve(frameStats(covered));}
            };
        }),
    };
    const host = {
        game: () => time >= 1000 ? game : undefined,
        failure: () => state.failure,
        viewport: () => ({ ...state.viewport }),
        now: () => time,
        sleep: async ms =>
        {
            time += ms;
            if (state.drawing) {game.frames += 1;}
            change(time, state, canvas, phases.at(-1));
            game.onPoll?.();
            await Promise.resolve();
        },
        phase: text => { phases.push(text); },
    };
    return { host, phases };
}

test("a case measures after its start and warm-up", async () =>
{
    const { host, phases } = setUp();
    const { frames, buffer, backend, startMs, notes } = await runCase("C", phone, 500, host);
    assert.deepEqual(phases, ["Starting", "Warming up", "Measuring"]);
    assert.deepEqual([backend, buffer, startMs, notes], ["webgpu", { width: 390, height: 844 }, 1500, []]);
    assert.ok(frames.elapsedMs >= 29_500 && frames.elapsedMs <= 30_500);
});

test("a fallback is kept under its own name, and a wrong backend is not", async () =>
{
    const { backend, notes } = await runCase("C", undefined, 0, setUp({ backend: "webgl" }).host);
    assert.equal(backend, "webgl");
    assert.match(notes[0], /fell back/);
    await assert.rejects(runCase("F", undefined, 0, setUp({ backend: "webgpu" }).host), /asks for WebGL 2/);
});

test("a changed page interrupts a case", async () =>
{
    const turn = (_time, state, _canvas, phase) => { if (phase === "Measuring") {state.viewport = { width: 844, height: 390, ratio: 3 };} };
    await assert.rejects(runCase("C", undefined, 0, setUp({ change: turn }).host), Interruption);
    await assert.rejects(runCase("C", { ...phone, height: 700 }, 0, setUp().host), Interruption);
    const leave = (_time, state, _canvas, phase) => { if (phase === "Measuring") {state.mode = "free";} };
    await assert.rejects(runCase("C", undefined, 0, setUp({ change: leave }).host), Interruption);
});

test("a case fails without frames, a graphics device or its drawing buffer", async () =>
{
    const spoiled = change => runCase("C", undefined, 0, setUp({ change: (time, state, canvas, phase) => { if (phase === "Measuring") {change(state, canvas, time);} } }).host);
    await assert.rejects(spoiled(state => { state.drawing = false; }), /No frame/);
    await assert.rejects(spoiled(state => { state.calls = 0; }), /graphics device/);
    await assert.rejects(spoiled((_state, canvas) => { canvas.width = 200; }), /drawing buffer changed/);
    await assert.rejects(spoiled((state, _canvas, time) => { state.drawing = time < 33_000; }), /cover only/);
    await assert.rejects(runCase("A", undefined, 0, setUp().host), /not 780 × 1688/);
});

test("a game that cannot start fails its case", async () =>
{
    const change = (_time, state) => { state.failure = "no WebGPU"; };
    await assert.rejects(runCase("C", undefined, 0, setUp({ change }).host), /no WebGPU/);
    const { host } = setUp();
    await assert.rejects(runCase("C", undefined, 0, { ...host, game: () => undefined }), /not ready within 120 s/);
});

test("the report names the backend, the sizes and what cannot be compared", () =>
{
    const row = (id, measured) => ({ id, at, build: "b1", attempts: 1, measured });
    const rows = [row("C", measuredOn("webgpu")), row("F", measuredOn("webgl"))];
    const place = { build: "b1", userAgent: "Test/1" };
    const text = reportText({ ...emptyJournal(), model: "Phone", browser: "Safari", rows }, place);
    for (const part of ["Build: b1", "Device: Phone", "Browser: Safari", "User agent: Test/1", "Case C: Low, DPR 1\n", "Backend: WebGPU\n", "Backend: WebGL 2 (forced)", "390 × 844 (CSS 390 × 844 portrait, DPR 1 asked, screen has 3)", "4 frames", "p95 51.0 ms", "Over 33.3 ms: 50.0 %", "not GPU times"]) {assert.ok(text.includes(part), part);}
    assert.deepEqual(comparisonNotes(rows), []);
    assert.match(comparisonNotes([row("C", measuredOn("webgl")), rows[1]])[0], /both drew with WebGL 2/);
    assert.match(comparisonNotes([rows[0], row("E", measuredOn("webgl"))])[0], /more than their settings/);
    assert.match(comparisonNotes([rows[0], row("F", measuredOn("webgl", { width: 844, height: 390, ratio: 3 }))])[0], /page sizes/);
    const slow = reportText({ ...emptyJournal(), rows: [row("C", { ...measuredOn("webgpu"), refreshRate: 30 }), { id: "F", at, build: "b1", attempts: 2, failure: "no frames" }] }, place);
    assert.match(slow, /Low Power Mode/);
    assert.match(slow, /attempt 2\nFAILED: no frames/);
});
