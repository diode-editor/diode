import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type ITaskFixtureOptions, makeTask } from "../../../../../TestUtils/taskFixtures.ts";
import { buildTerminalTaskSystemHarness } from "../../../../../TestUtils/terminalTaskSystemHarness.ts";
import { DisposableTracker, setDisposableTracker } from "../../../../base/common/lifecycle.ts";
import { PROBLEMS_VIEW_ID } from "../../markers/browser/problemsComponent.ts";
import { TERMINAL_VIEW_ID } from "../../terminal/browser/terminalService.ts";
import type { IProblemMatcher } from "../common/problemMatcher.ts";

// A background task (upstream's `isBackground` branch of `_executeInTerminal`): its output is cut into cycles by the
// problem matcher, and the cycles are what makes the task active, busy and its problems come and go.

function matcher(owner = "watch", activeOnStart = false, prefix = ""): IProblemMatcher {
    return {
        owner,
        applyTo: "allDocuments",
        fileLocation: "absolute",
        pattern: { regexp: /^(\S+):(\d+) (error|warning) (.*)$/, file: 1, line: 2, severity: 3, message: 4 },
        watching: {
            activeOnStart,
            beginsPattern: { regexp: new RegExp(`^${prefix}begin$`) },
            endsPattern: { regexp: new RegExp(`^${prefix}end$`) },
        },
    };
}

function watch(options: ITaskFixtureOptions = {}) {
    return makeTask({ label: "watch", isBackground: true, problemMatchers: [matcher()], ...options });
}

describe("TerminalTaskSystem — background tasks", () => {
    let h: ReturnType<typeof buildTerminalTaskSystemHarness>;

    beforeEach(() => {
        vi.useFakeTimers();
        h = buildTerminalTaskSystemHarness();
    });

    afterEach(() => {
        h.dispose();
        vi.useRealTimers();
    });

    async function feed(...lines: string[]): Promise<void> {
        h.sessions[0].emitLines(...lines);
        await vi.advanceTimersByTimeAsync(0);
    }

    const messages = (): string[] => h.markers.read().map((m) => m.message);
    const busy = (): string[] => h.system.getBusyTasks().map((task) => task.name);

    it("whoever waited for the first cycle does not listen to the next ones", async () => {
        const running = h.system.run(watch(), h.context());
        await feed("begin");
        const tracker = new DisposableTracker();
        setDisposableTracker(tracker);
        try {
            const ready = h.system.whenReady(running);
            expect(tracker.computeLeakingDisposables()?.leaks).toHaveLength(1);
            await feed("end");
            await expect(ready).resolves.toStrictEqual({ exitCode: 0 });
            expect(tracker.computeLeakingDisposables()).toBeUndefined();
        } finally {
            setDisposableTracker(null);
        }
    });

    it("active and busy only inside a cycle; the errors of a cycle are gone after a clean one", async () => {
        h.system.run(watch(), h.context());
        expect(h.events).toStrictEqual(["start:watch:1", "processStarted:watch:100", "changed"]);
        expect(busy()).toStrictEqual([]);
        h.events.length = 0;

        await feed("begin");
        expect(h.events).toStrictEqual(["active:watch:1"]);
        expect(busy()).toStrictEqual(["watch"]);
        await feed("/ws/a.ts:1 error one", "/ws/b.ts:1 error two", "end");
        expect(h.events).toStrictEqual(["active:watch:1", "inactive:watch:1"]);
        expect(busy()).toStrictEqual([]);
        expect(messages()).toStrictEqual(["one", "two"]);

        await feed("begin", "/ws/b.ts:1 error two", "end");
        expect(messages()).toStrictEqual(["two"]);
        await feed("begin", "end");
        expect(messages()).toStrictEqual([]);
        expect(h.events).toHaveLength(6);
        expect(h.system.getActiveTasks()).toHaveLength(1);
        expect(h.warnings).toStrictEqual([]);
    });

    it("activeOnStart: the first cycle begins before the task's start, its begin line is not needed", async () => {
        h.system.run(watch({ problemMatchers: [matcher("watch", true)] }), h.context());
        expect(h.events).toStrictEqual(["active:watch:1", "start:watch:1", "processStarted:watch:100", "changed"]);
        expect(busy()).toStrictEqual(["watch"]);
        await feed("/ws/a.ts:1 error one", "end");
        expect(h.events.at(-1)).toBe("inactive:watch:1");
        expect(busy()).toStrictEqual([]);
        expect(messages()).toStrictEqual(["one"]);
    });

    it("the process ends inside a cycle: ProcessEnded, the missing Inactive, End", async () => {
        const result = h.system.run(watch(), h.context());
        await feed("begin", "/ws/a.ts:1 error one", "/ws/b.ts:1 error two");
        expect(messages()).toStrictEqual(["one"]);
        h.events.length = 0;
        h.sessions[0].emitExit(1);
        await expect(result.promise).resolves.toStrictEqual({ exitCode: 1 });
        expect(h.events).toStrictEqual(["changed", "processEnded:watch:1", "inactive:watch:1", "end:watch:1"]);
        // As upstream: delivered markers go with the watcher, those of the resource it stopped at are delivered last.
        expect(messages()).toStrictEqual(["two"]);
        expect(busy()).toStrictEqual([]);
    });

    it("the process ends between cycles: no extra Inactive", async () => {
        const result = h.system.run(watch(), h.context());
        await feed("begin", "end");
        h.events.length = 0;
        h.sessions[0].emitExit(0);
        await result.promise;
        expect(h.events).toStrictEqual(["changed", "processEnded:watch:0", "end:watch:1"]);
    });

    it("two matchers: an Inactive for each cycle still open; busy until the last one closes", async () => {
        const matchers = [matcher("one", false, "1"), matcher("two", false, "2")];
        const result = h.system.run(
            watch({ problemMatchers: matchers, presentation: { revealProblems: "onProblem" } }),
            h.context(),
        );
        await feed("1begin", "2begin", "/ws/a.ts:1 error one", "1end");
        expect(busy()).toStrictEqual(["watch"]);
        // Problems opens when no cycle is left open.
        expect(h.views.service.isViewShown(PROBLEMS_VIEW_ID)).toBe(false);
        await feed("/ws/a.ts:1 error one", "2end");
        expect(busy()).toStrictEqual([]);
        expect(h.views.service.isViewShown(PROBLEMS_VIEW_ID)).toBe(true);

        await feed("1begin", "2begin");
        h.events.length = 0;
        h.sessions[0].emitExit(0);
        await result.promise;
        expect(h.events).toStrictEqual([
            "changed",
            "processEnded:watch:0",
            "inactive:watch:1",
            "inactive:watch:1",
            "end:watch:1",
        ]);
    });

    it("the last resource's markers don't wait for the end of the cycle: 3 quiet seconds are enough", async () => {
        h.system.run(watch(), h.context());
        await feed("begin", "/ws/a.ts:1 error one");
        await vi.advanceTimersByTimeAsync(2000);
        await feed("still working");
        await vi.advanceTimersByTimeAsync(2999);
        expect(messages()).toStrictEqual([]);
        await vi.advanceTimersByTimeAsync(1);
        expect(messages()).toStrictEqual(["one"]);
    });

    it("nothing is left scheduled or listened to after the exit, nor after the window is gone", async () => {
        const result = h.system.run(watch(), h.context());
        await feed("begin", "/ws/a.ts:1 error one", "end");
        h.sessions[0].emitExit(0);
        await result.promise;
        expect(vi.getTimerCount()).toBe(0);
        expect(messages()).toStrictEqual([]);
        await feed("begin", "/ws/a.ts:1 error late", "end");
        expect(messages()).toStrictEqual([]);

        h.system.run(watch(), h.context());
        h.system.run(makeTask({ label: "plain" }), h.context());
        await feed("begin");
        expect(vi.getTimerCount()).toBe(1);
        h.system.dispose();
        expect(vi.getTimerCount()).toBe(0);
    });

    it("a matcher without a background part: upstream's message in the Tasks log, no problems, no activity", async () => {
        const result = h.system.run(watch({ problemMatchers: ["$msCompile"] }), h.context());
        expect(h.warnings).toStrictEqual([
            "Task watch is a background task but uses a problem matcher without a background pattern",
        ]);
        await feed("/ws/a.ts(1,1): error E1: found", "/ws/b.ts(1,1): error E1: found");
        expect(messages()).toStrictEqual([]);
        h.sessions[0].emitExit(0);
        await result.promise;
        expect(h.events).toStrictEqual([
            "start:watch:1",
            "processStarted:watch:100",
            "changed",
            "changed",
            "processEnded:watch:0",
            "end:watch:1",
        ]);
    });

    it("no matcher: the task runs without a message and is never busy", () => {
        h.system.run(watch({ problemMatchers: [] }), h.context());
        expect(h.warnings).toStrictEqual([]);
        expect(h.events).toStrictEqual(["start:watch:1", "processStarted:watch:100", "changed"]);
        expect(busy()).toStrictEqual([]);
    });

    it("a task that is not a background one is busy until its process ends", async () => {
        const result = h.system.run(makeTask({ label: "build" }), h.context());
        expect(busy()).toStrictEqual(["build"]);
        h.sessions[0].emitExit(0);
        await result.promise;
        expect(busy()).toStrictEqual([]);
    });

    describe("revealing", () => {
        const problemsShown = (): boolean => h.views.service.isViewShown(PROBLEMS_VIEW_ID);
        const terminalShown = (): boolean => h.views.service.isViewShown(TERMINAL_VIEW_ID);

        it("revealProblems onProblem: Problems opens at the end of a cycle with errors, not for warnings", async () => {
            h.system.run(watch({ presentation: { reveal: "never", revealProblems: "onProblem" } }), h.context());
            await feed("begin", "/ws/a.ts:1 warning only", "end");
            expect(problemsShown()).toBe(false);
            await feed("begin", "/ws/a.ts:1 error one");
            expect(problemsShown()).toBe(false);
            await feed("end");
            expect(problemsShown()).toBe(true);
            expect(terminalShown()).toBe(false);
        });

        it("revealProblems onProblem: the exit inside a cycle opens nothing", async () => {
            const result = h.system.run(
                watch({ presentation: { reveal: "never", revealProblems: "onProblem" } }),
                h.context(),
            );
            await feed("begin", "/ws/a.ts:1 error one");
            h.sessions[0].emitExit(1);
            await result.promise;
            expect(problemsShown()).toBe(false);
        });

        it("reveal silent: the terminal shows at the end of a cycle with errors, the focus stays", async () => {
            h.system.run(watch({ presentation: { reveal: "silent" } }), h.context());
            await feed("begin", "end");
            expect(terminalShown()).toBe(false);
            await feed("begin", "/ws/a.ts:1 error one", "end");
            expect(terminalShown()).toBe(true);
            expect(problemsShown()).toBe(false);
            expect(h.focus).not.toHaveBeenCalled();
        });

        it("reveal never: a cycle with errors shows nothing", async () => {
            h.system.run(watch({ presentation: { reveal: "never" } }), h.context());
            await feed("begin", "/ws/a.ts:1 error one", "end");
            expect(terminalShown()).toBe(false);
            expect(problemsShown()).toBe(false);
        });

        it("reveal silent: a cycle that ends in the last lines of a closed terminal does not bring it back", async () => {
            const task = watch({ presentation: { reveal: "silent" } });
            h.system.run(task, h.context());
            h.sessions[0].emitLines("begin", "/ws/a.ts:1 error one", "end");
            await h.system.terminate(task);
            expect(h.events.slice(-6)).toStrictEqual([
                "changed",
                "active:watch:1",
                "inactive:watch:1",
                "processEnded:watch:undefined",
                "end:watch:1",
                "terminated:watch:user",
            ]);
            expect(terminalShown()).toBe(false);
        });
    });
});
