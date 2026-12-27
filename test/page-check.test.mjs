import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { checkPort, createPageCheck, wrongPlace } from "../src/page-check.ts";

// The check's life around its steps: started, read, ended once, with whatever it opened closed.

/** A check with the given steps, and what the page saw of it. */
function setUp(steps, options = {})
{
    const seen = { held: 0, signal: undefined };
    const check = createPageCheck({
        load: () => Promise.resolve(run =>
        {
            seen.signal = run.signal;
            return steps(run);
        }),
        hold: () => { seen.held += 1; },
        refusal: () => undefined,
        limit: 5,
        alone: run => run(true),
        ...options,
    });
    return { check, seen };
}

test("a check runs its steps and keeps what they measured", async () =>
{
    const { check, seen } = setUp(run =>
    {
        run.step("one");
        run.step("two");
        run.note("colours", 99);
        return Promise.resolve();
    });
    assert.equal(check.status().state, "idle");
    assert.equal(check.start().state, "running");
    await sleep(5);
    const { state, passed, results } = check.status();
    assert.deepEqual({ state, passed, results }, { state: "passed", passed: ["one", "two"], results: { colours: 99 } });
    assert.ok(seen.signal.aborted);
    assert.equal(seen.held, 1);
});

test("a fault fails the check in its step", async () =>
{
    const { check, seen } = setUp(run =>
    {
        run.step("one");
        run.step("two");
        return Promise.reject(new Error("blank"));
    });
    check.start();
    await sleep(5);
    const { state, step, passed, error } = check.status();
    assert.deepEqual({ state, step, passed, error }, { state: "failed", step: "two", passed: ["one"], error: "blank" });
    assert.ok(seen.signal.aborted);
});

test("the time limit and stop() end a check, and its late steps change nothing", async () =>
{
    const slow = async run =>
    {
        run.step("slow");
        await sleep(40);
        run.step("late");
    };
    const late = setUp(slow, { limit: 0.01 });
    late.check.start();
    await sleep(20);
    assert.equal(late.check.status().state, "failed");
    assert.match(late.check.status().error, /Not done after 0\.01 s, during "slow"/);
    assert.ok(late.seen.signal.aborted);

    const stopped = setUp(slow);
    stopped.check.start();
    await sleep(5);
    assert.equal(stopped.check.stop().state, "stopped");
    assert.ok(stopped.seen.signal.aborted);
    await sleep(60);
    assert.equal(late.check.status().step, "slow");
    assert.equal(stopped.check.status().state, "stopped");
    assert.equal(stopped.check.status().step, "slow");
});

test("a refused check never touches the page", async () =>
{
    for (const options of [{ refusal: () => "not here" }, { alone: run => run(false) }])
    {
        const { check, seen } = setUp(() => Promise.resolve(), options);
        check.start();
        await sleep(5);
        assert.equal(check.status().state, "refused");
        assert.equal(seen.held, 0);
    }
});

test("over http only the check's own port will do", () =>
{
    assert.equal(wrongPlace({ protocol: "https:", port: "" }), undefined);
    assert.equal(wrongPlace({ protocol: "http:", port: checkPort }), undefined);
    assert.match(wrongPlace({ protocol: "http:", port: "4173" }), /preview:check/);
});
