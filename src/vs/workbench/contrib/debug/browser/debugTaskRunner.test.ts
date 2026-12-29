// The tasks of a debug configuration: finding and running them, `debug.onTaskErrors`, the dialogs and their
// remembered choices, cancelling, background tasks and the slow-task warning.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type MockStateService, mockStateService } from "../../../../../TestUtils/mockDebug.ts";
import { makeTask, TASK_FOLDER } from "../../../../../TestUtils/taskFixtures.ts";
import { settle, settled } from "../../../../../TestUtils/timing.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { IMarker } from "../../../../platform/markers/common/iMarker.ts";
import { MarkerSeverity } from "../../../../platform/markers/common/iMarker.ts";
import type { INotificationMessage } from "../../../services/notification/browser/notificationService.ts";
import type { ITaskEvent, ITaskSummary } from "../../tasks/browser/taskService.ts";
import { type ITask, taskMatches, workspaceFileTaskSource } from "../../tasks/common/tasks.ts";

import {
    BACKGROUND_TASK_START_TIMEOUT_MS,
    DebugTaskRunner,
    type IDebugTaskRunnerPorts,
    SLOW_TASK_WARNING_DELAY_MS,
    TASK_START_TIMEOUT_MS,
    TaskRunResult,
} from "./debugTaskRunner.ts";

const OTHER_FOLDER = { uri: Uri.file("/other"), name: "other", index: 1 };
const WORKSPACE_FILE = Uri.file("/w.code-workspace");
const WORKSPACE_SOURCE = workspaceFileTaskSource(WORKSPACE_FILE);

const ERROR_MARKER = { severity: MarkerSeverity.Error } as IMarker;

describe("DebugTaskRunner", () => {
    let tasks: ITask[];
    let active: ITask[];
    let busy: ITask[];
    let ran: string[];
    let terminated: string[];
    let runs: Map<string, PromiseWithResolvers<ITaskSummary | undefined>>;
    let events: Emitter<ITaskEvent>;
    let markers: IMarker[];
    let settings: Record<string, unknown>;
    let written: [string, unknown][];
    let shown: INotificationMessage[];
    let answers: (number | undefined)[];
    let checkbox: boolean;
    let dismissed: number[];
    let state: MockStateService;
    let calls: string[];
    let groupedTypes: (string | undefined)[];
    let runner: DebugTaskRunner;
    let autoEnd: number | undefined | "pending";
    let terminateFails: boolean;
    /** The task's terminal never reports its start. */
    let noStart: boolean;
    /** The terminal starts, the task never gets to work. */
    let noActive: boolean;

    function end(task: ITask, exitCode: number | undefined): void {
        events.fire({ kind: "processEnded", task, terminalId: 1, exitCode });
        events.fire({ kind: "inactive", task, terminalId: 1 });
        runs.get(task._label)?.resolve({ exitCode });
    }

    beforeEach(() => {
        tasks = [makeTask({ label: "build" })];
        active = [];
        busy = [];
        ran = [];
        terminated = [];
        terminateFails = false;
        noStart = false;
        noActive = false;
        runs = new Map();
        events = new Emitter();
        markers = [];
        settings = { "debug.onTaskErrors": "prompt", "debug.hideSlowPreLaunchWarning": false };
        written = [];
        shown = [];
        answers = [];
        checkbox = false;
        dismissed = [];
        state = mockStateService();
        calls = [];
        groupedTypes = [];
        autoEnd = 0;
        let id = 0;
        const ports: IDebugTaskRunnerPorts = {
            tasks: {
                groupedTasks: (type) => {
                    groupedTypes.push(type);
                    return Promise.resolve(tasks);
                },
                taskIdentifierOf: (arg: unknown) =>
                    typeof arg === "string"
                        ? arg
                        : (arg as { type: string }).type === "bad"
                          ? undefined
                          : { ...(arg as { type: string }), _key: (arg as { key: string }).key },
                findTask: (all, key) => all.find((task) => taskMatches(task, key)),
                run: (task: ITask) => {
                    ran.push(task._label);
                    const run = Promise.withResolvers<ITaskSummary | undefined>();
                    runs.set(task._label, run);
                    if (!noStart) events.fire({ kind: "start", task, terminalId: 1, resolvedDefinition: {} });
                    // As in the task system: a background task gets to work with its cycle, not with its start.
                    if (!task.isBackground && !noActive) events.fire({ kind: "active", task, terminalId: 1 });
                    if (autoEnd !== "pending") end(task, autoEnd);
                    return run.promise;
                },
                terminate: (task) => {
                    terminated.push(task._label);
                    if (terminateFails) return Promise.reject(new Error("the terminal is gone"));
                    end(task, undefined);
                    return Promise.resolve(true);
                },
                getActiveTasks: () => active,
                getBusyTasks: () => busy,
                onDidStateChange: events.event,
            },
            markers: { read: (filter) => (filter?.severities?.includes(MarkerSeverity.Error) ? markers : []) },
            configuration: {
                get: ((key: string) => settings[key]) as never,
                updateValue: (key, value) => {
                    written.push([key, value]);
                    return Promise.resolve();
                },
            },
            notifications: {
                show: (message) => {
                    shown.push(message);
                    const checked = checkbox;
                    return {
                        id: ++id,
                        answered: Promise.resolve(answers.shift()),
                        checkboxChecked: () => checked,
                    };
                },
                dismiss: (notificationId) => {
                    dismissed.push(notificationId);
                },
            },
            state,
            openProblemsView: () => {
                calls.push("problems");
            },
            configureTask: () => {
                calls.push("configureTask");
                return Promise.resolve();
            },
        };
        runner = new DebugTaskRunner(ports);
    });

    afterEach(() => {
        runner.dispose();
        vi.useRealTimers();
    });

    describe("a task that ran", () => {
        it("no task is a success without looking at the problems", async () => {
            markers = [ERROR_MARKER];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, undefined)).toBe(TaskRunResult.Success);
            expect(ran).toEqual([]);
        });

        it("a label runs the task of that label; exit code 0 is a success even with problems", async () => {
            markers = [ERROR_MARKER];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Success);

            expect(ran).toEqual(["build"]);
            expect(groupedTypes).toEqual([undefined]);
            expect(shown).toEqual([]);
        });

        it("a definition is looked up among the tasks of its type by key", async () => {
            const npm = makeTask({
                label: "watch",
                extension: { type: "npm", extensionId: "x.npm", source: "npm" },
                definition: { script: "watch" },
            });
            tasks = [makeTask({ label: "build" }), npm];

            await runner.runTaskAndCheckErrors(TASK_FOLDER, { type: "npm", key: npm.definition._key });

            expect(groupedTypes).toEqual(["npm"]);
            expect(ran).toEqual(["npm: watch"]);
        });

        it("a closed terminal (no exit code) is a failure without a question", async () => {
            autoEnd = undefined;

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Failure);
            expect(shown).toEqual([]);
        });
    });

    describe("debug.onTaskErrors", () => {
        beforeEach(() => {
            autoEnd = 2;
        });

        it("debugAnyway starts the session after a failing task", async () => {
            settings["debug.onTaskErrors"] = "debugAnyway";

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Success);
            expect(shown).toEqual([]);
        });

        it("showErrors opens the Problems view and does not start", async () => {
            settings["debug.onTaskErrors"] = "showErrors";

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Failure);
            expect(calls).toEqual(["problems"]);
        });

        it("abort does not start, quietly", async () => {
            settings["debug.onTaskErrors"] = "abort";

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Failure);
            expect([shown, calls]).toEqual([[], []]);
        });

        it("problems without a failing exit code fail too: a task that is already running, with errors", async () => {
            settings["debug.onTaskErrors"] = "abort";
            tasks = [makeTask({ label: "watch", isBackground: true })];
            active = [...tasks];
            markers = [ERROR_MARKER];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "watch")).toBe(TaskRunResult.Failure);
            expect(ran).toEqual([]);
        });
    });

    describe("the prompt", () => {
        beforeEach(() => {
            autoEnd = 2;
        });

        it("asks with upstream's text, buttons and checkbox; Debug Anyway starts", async () => {
            answers = [0];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Success);

            expect(shown).toEqual([
                {
                    severity: "warn",
                    message: "The preLaunchTask 'build' terminated with exit code 2.",
                    modal: true,
                    items: ["Debug Anyway", "Show Errors", "Abort"],
                    closeAffordance: 2,
                    checkbox: { label: "Remember my choice in user settings" },
                },
            ]);
            expect(written).toEqual([]);
        });

        it("names one or several errors from the Problems; an identifier by its name", async () => {
            answers = [2, 2];
            markers = [ERROR_MARKER];
            await runner.runTaskAndCheckErrors(TASK_FOLDER, "build");
            markers = [ERROR_MARKER, ERROR_MARKER];
            tasks = [makeTask({ label: "build", extension: { type: "npm", extensionId: "x", source: "npm" } })];
            await runner.runTaskAndCheckErrors(TASK_FOLDER, {
                type: "npm",
                name: "the build",
                key: tasks[0].definition._key,
            });

            expect(shown.map((m) => m.message)).toEqual([
                "Error exists after running preLaunchTask 'build'.",
                "Errors exist after running preLaunchTask 'the build'.",
            ]);
        });

        it("Show Errors opens the Problems view; Abort and closing do not start", async () => {
            answers = [1, 2, undefined];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Failure);
            expect(calls).toEqual(["problems"]);
            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Failure);
            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Failure);
            expect(calls).toEqual(["problems"]);
        });

        it("the checked checkbox writes the choice to debug.onTaskErrors", async () => {
            checkbox = true;
            answers = [0, 1, 2];

            await runner.runTaskAndCheckErrors(TASK_FOLDER, "build");
            await runner.runTaskAndCheckErrors(TASK_FOLDER, "build");
            await runner.runTaskAndCheckErrors(TASK_FOLDER, "build");

            expect(written).toEqual([
                ["debug.onTaskErrors", "debugAnyway"],
                ["debug.onTaskErrors", "showErrors"],
                ["debug.onTaskErrors", "abort"],
            ]);
        });
    });

    describe("a task that cannot run", () => {
        it("a label not found asks Debug Anyway / Configure Task / Cancel", async () => {
            answers = [0];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "nope")).toBe(TaskRunResult.Success);

            expect(shown).toEqual([
                {
                    severity: "error",
                    message: "Could not find the task 'nope'.",
                    modal: true,
                    items: ["Debug Anyway", "Configure Task", "Cancel"],
                    closeAffordance: 2,
                    checkbox: { label: "Remember my choice for this task" },
                },
            ]);
            expect(state.values.has("debug.taskerrorchoice")).toBe(false);
        });

        it("Configure Task runs Tasks: Configure Task and does not start; closing does not start", async () => {
            answers = [1, undefined];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "nope")).toBe(TaskRunResult.Failure);
            expect(calls).toEqual(["configureTask"]);
            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "nope")).toBe(TaskRunResult.Failure);
            expect(calls).toEqual(["configureTask"]);
        });

        it("a remembered choice is taken without asking again, per message", async () => {
            checkbox = true;
            answers = [0, 2];

            await runner.runTaskAndCheckErrors(TASK_FOLDER, "nope");
            expect(state.values.get("debug.taskerrorchoice")).toEqual({ "Could not find the task 'nope'.": 0 });
            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "nope")).toBe(TaskRunResult.Success);
            expect(shown).toHaveLength(1);

            await runner.runTaskAndCheckErrors(TASK_FOLDER, { type: "bad" });
            expect(state.values.get("debug.taskerrorchoice")).toEqual({
                "Could not find the task 'nope'.": 0,
                "Could not find the specified task.": 2,
            });
        });

        it("a definition not found, or one without a valid key, is the specified task", async () => {
            answers = [2, 2];

            await runner.runTaskAndCheckErrors(TASK_FOLDER, { type: "npm", key: "none" });
            await runner.runTaskAndCheckErrors(TASK_FOLDER, { type: "bad" });

            expect(shown.map((m) => m.message)).toEqual([
                "Could not find the specified task.",
                "Could not find the specified task.",
            ]);
            expect(groupedTypes).toEqual(["npm"]);
        });

        it("without a root the task cannot be referenced", async () => {
            answers = [2, 2];

            await runner.runTaskAndCheckErrors(undefined, "build");
            await runner.runTaskAndCheckErrors(undefined, { type: "npm" });

            expect(shown.map((m) => m.message)).toEqual([
                "Task 'build' can not be referenced from a launch configuration that is in a different workspace folder.",
                "Task 'npm' can not be referenced from a launch configuration that is in a different workspace folder.",
            ]);
            expect(ran).toEqual([]);
        });

        it("runTask itself rejects, for the post-debug task to report", async () => {
            await expect(runner.runTask(TASK_FOLDER, "nope")).rejects.toThrow("Could not find the task 'nope'.");
            expect(await runner.runTask(TASK_FOLDER, undefined)).toBeNull();
        });
    });

    describe("a running task", () => {
        it("the start waits for a non-background task to end; cancel ends the wait and the task", async () => {
            autoEnd = "pending";
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "build");
            await vi.waitFor(() => {
                expect(ran).toEqual(["build"]);
            });

            runner.cancel();

            expect(await result).toBe(TaskRunResult.Failure);
            expect(terminated).toEqual(["build"]);
            // A new start after the cancel is not cancelled.
            autoEnd = 0;
            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Success);
        });

        it("disposing the runner ends the wait and the task, as a cancel", async () => {
            autoEnd = "pending";
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "build");
            await vi.waitFor(() => {
                expect(ran).toEqual(["build"]);
            });

            runner.dispose();

            expect(await result).toBe(TaskRunResult.Failure);
            expect(terminated).toEqual(["build"]);
        });

        it("a task that fails to terminate: cancel still ends the wait, quietly", async () => {
            autoEnd = "pending";
            terminateFails = true;
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "build");
            await vi.waitFor(() => {
                expect(ran).toEqual(["build"]);
            });

            runner.cancel();

            expect(await result).toBe(TaskRunResult.Failure);
            expect([terminated, shown]).toEqual([["build"], []]);
        });

        it("an already running task at work is waited for, not run again", async () => {
            active = [...tasks];
            busy = [...tasks];
            const result = runner.runTask(TASK_FOLDER, "build");
            expect(await settled(result)).toBe(false);

            end(tasks[0], 0);

            expect(await result).toBeNull();
            expect(ran).toEqual([]);
        });

        it("another running task does not count: this one runs", async () => {
            const watch = makeTask({ label: "watch", isBackground: true });
            tasks = [watch, makeTask({ label: "build" })];
            active = [watch];

            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "build")).toBe(TaskRunResult.Success);

            expect(ran).toEqual(["build"]);
        });
    });

    describe("a watch task", () => {
        let watch: ITask;

        beforeEach(() => {
            autoEnd = "pending";
            watch = makeTask({ label: "watch", isBackground: true });
            tasks = [watch];
        });

        const cycle = (kind: "active" | "inactive", task = watch): void => {
            events.fire({ kind, task, terminalId: 1 });
        };

        it("the session starts at the end of the first cycle, while the process runs", async () => {
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await settle(0);
            expect(ran).toEqual(["watch"]);
            cycle("active");
            // Another task's cycle and end are not this one's.
            cycle("inactive", makeTask({ label: "other" }));
            events.fire({
                kind: "processEnded",
                task: makeTask({ label: "other" }),
                terminalId: 2,
                exitCode: undefined,
            });
            expect(await settled(result)).toBe(false);

            cycle("inactive");

            expect(await result).toBe(TaskRunResult.Success);
            expect([shown, terminated]).toEqual([[], []]);
        });

        it("errors of the cycle ask by debug.onTaskErrors, as after any task", async () => {
            answers = [2];
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await settle(0);
            cycle("active");
            markers = [ERROR_MARKER, ERROR_MARKER];
            cycle("inactive");

            expect(await result).toBe(TaskRunResult.Failure);
            expect(shown.map((m) => m.message)).toEqual(["Errors exist after running preLaunchTask 'watch'."]);
        });

        it("terminated by the user inside a cycle, the session does not start, quietly", async () => {
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await settle(0);
            cycle("active");

            end(watch, undefined);

            expect(await result).toBe(TaskRunResult.Failure);
            expect(shown).toEqual([]);
        });

        it("a process that exits by itself inside a cycle ends the cycle: the problems decide", async () => {
            const result = runner.runTask(TASK_FOLDER, "watch");
            await settle(0);
            cycle("active");

            end(watch, 3);

            expect(await result).toBeNull();
        });

        it("already running, it is ready between cycles and waited for inside one", async () => {
            active = [watch];
            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "watch")).toBe(TaskRunResult.Success);

            busy = [watch];
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            expect(await settled(result)).toBe(false);
            cycle("inactive");

            expect(await result).toBe(TaskRunResult.Success);
            expect([ran, shown]).toEqual([[], []]);
        });
    });

    describe("a task shared by configurations started together", () => {
        beforeEach(() => {
            autoEnd = "pending";
        });

        it("a watcher before its first cycle is run once and waited for by both", async () => {
            tasks = [makeTask({ label: "watch", isBackground: true })];
            const first = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            const early = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await settle(0);
            active = [...tasks];
            const late = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            expect([await settled(first), await settled(early), await settled(late)]).toEqual([false, false, false]);

            events.fire({ kind: "active", task: tasks[0], terminalId: 1 });
            events.fire({ kind: "inactive", task: tasks[0], terminalId: 1 });

            const success = TaskRunResult.Success;
            expect(await Promise.all([first, early, late])).toEqual([success, success, success]);
            expect(ran).toEqual(["watch"]);
            // The run is over: between cycles the watcher is ready.
            expect(await runner.runTaskAndCheckErrors(TASK_FOLDER, "watch")).toBe(TaskRunResult.Success);
        });

        it("a build that fails fails for both, by its exit code", async () => {
            const first = runner.runTask(TASK_FOLDER, "build");
            await settle(0);
            active = [...tasks];
            busy = [...tasks];
            const second = runner.runTask(TASK_FOLDER, "build");
            await settle(0);

            end(tasks[0], 2);

            expect(await Promise.all([first, second])).toEqual([{ exitCode: 2 }, { exitCode: 2 }]);
            expect(ran).toEqual(["build"]);
        });
    });

    describe("a task that never gets to work", () => {
        const notTracked = (id: string): string =>
            `The task '${id}' has not exited and doesn't have a 'problemMatcher' defined. Make sure to define a problem matcher for watch tasks.`;

        beforeEach(() => {
            vi.useFakeTimers();
            autoEnd = "pending";
            tasks = [makeTask({ label: "watch", isBackground: true })];
        });

        it("a background task is given 5 seconds, then asks Debug Anyway / Configure Task / Cancel", async () => {
            answers = [0];
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await vi.advanceTimersByTimeAsync(BACKGROUND_TASK_START_TIMEOUT_MS - 1);
            expect(shown).toEqual([]);

            await vi.advanceTimersByTimeAsync(1);

            expect(shown).toEqual([
                {
                    severity: "error",
                    message: notTracked("watch"),
                    modal: true,
                    items: ["Debug Anyway", "Configure Task", "Cancel"],
                    closeAffordance: 2,
                    checkbox: { label: "Remember my choice for this task" },
                },
            ]);
            expect(await result).toBe(TaskRunResult.Success);
            // The task goes on; the slow-task warning does not follow.
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);
            expect([terminated, shown.length]).toEqual([[], 1]);
        });

        it("a started dependency is a start: no error, however long the dependencies take", async () => {
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await vi.advanceTimersByTimeAsync(0);
            events.fire({ kind: "dependsOnStarted", task: tasks[0] });
            await vi.advanceTimersByTimeAsync(BACKGROUND_TASK_START_TIMEOUT_MS);
            expect(shown).toEqual([]);
            events.fire({ kind: "inactive", task: tasks[0], terminalId: 1 });
            expect(await result).toBe(TaskRunResult.Success);
        });

        it("names a definition as JSON; hideSlowPreLaunchWarning does not hide the error", async () => {
            settings["debug.hideSlowPreLaunchWarning"] = true;
            tasks = [
                makeTask({
                    label: "watch",
                    isBackground: true,
                    extension: { type: "npm", extensionId: "x", source: "npm" },
                }),
            ];
            const id = { type: "npm", key: tasks[0].definition._key };
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, id);
            await vi.advanceTimersByTimeAsync(BACKGROUND_TASK_START_TIMEOUT_MS);

            expect(await result).toBe(TaskRunResult.Failure);
            expect(shown.map((m) => m.message)).toEqual([notTracked(JSON.stringify(id))]);
        });

        it("a task of another kind is given 10 seconds", async () => {
            settings["debug.hideSlowPreLaunchWarning"] = true;
            noActive = true;
            tasks = [makeTask({ label: "build" })];
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, "build");
            await vi.advanceTimersByTimeAsync(TASK_START_TIMEOUT_MS - 1);
            expect(shown).toEqual([]);

            await vi.advanceTimersByTimeAsync(1);

            expect(await result).toBe(TaskRunResult.Failure);
            expect(shown.map((m) => m.message)).toEqual([notTracked("build")]);
        });

        it("a long first cycle is no error, only the slow-task warning; nor is one already going on", async () => {
            const started = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await vi.advanceTimersByTimeAsync(0);
            events.fire({ kind: "active", task: tasks[0], terminalId: 1 });
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);
            active = [...tasks];
            busy = [...tasks];
            const joined = runner.runTaskAndCheckErrors(TASK_FOLDER, "watch");
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);

            const waiting = "Waiting for preLaunchTask 'watch'...";
            expect(shown.map((m) => m.message)).toEqual([waiting, waiting]);
            events.fire({ kind: "inactive", task: tasks[0], terminalId: 1 });
            expect(await Promise.all([started, joined])).toEqual([TaskRunResult.Success, TaskRunResult.Success]);
        });
    });

    describe("the slow-task warning", () => {
        beforeEach(() => {
            vi.useFakeTimers();
            autoEnd = "pending";
        });

        async function startSlow(label = "build"): Promise<{ result: Promise<TaskRunResult> }> {
            const result = runner.runTaskAndCheckErrors(TASK_FOLDER, label);
            await vi.advanceTimersByTimeAsync(0);
            return { result };
        }

        it("shows after 10 seconds with Debug Anyway / Configure Task / Abort; Debug Anyway starts", async () => {
            answers = [0];
            const { result } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS - 1);
            expect(shown).toEqual([]);

            await vi.advanceTimersByTimeAsync(1);

            expect(shown).toEqual([
                {
                    severity: "info",
                    message: "Waiting for preLaunchTask 'build'...",
                    modal: false,
                    items: ["Debug Anyway", "Configure Task", "Abort"],
                },
            ]);
            expect(await result).toBe(TaskRunResult.Success);
            expect(terminated).toEqual([]);
            expect(dismissed).toEqual([1]);
        });

        it("Abort ends the task; Configure Task also opens the configuration", async () => {
            answers = [2, 1];
            const { result: aborted } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);
            expect(await aborted).toBe(TaskRunResult.Failure);
            expect([terminated, calls]).toEqual([["build"], []]);

            const { result: configured } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);
            expect(await configured).toBe(TaskRunResult.Failure);
            expect([terminated, calls]).toEqual([["build", "build"], ["configureTask"]]);
        });

        it("Abort of a task that fails to terminate does not start, quietly", async () => {
            answers = [2];
            terminateFails = true;
            const { result } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);

            expect(await result).toBe(TaskRunResult.Failure);
            expect([terminated, shown.length]).toEqual([["build"], 1]);
        });

        it("a task of an extension cannot be configured: Debug Anyway / Abort", async () => {
            tasks = [makeTask({ label: "watch", extension: { type: "npm", extensionId: "x", source: "npm" } })];
            answers = [1];
            const { result } = await startSlow("npm: watch");
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);

            expect(shown[0].items).toEqual(["Debug Anyway", "Abort"]);
            expect(await result).toBe(TaskRunResult.Failure);
            expect([terminated, calls]).toEqual([["npm: watch"], []]);
        });

        it("closed without a choice it keeps waiting; the task's end takes the warning away", async () => {
            answers = [undefined];
            const { result } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);

            end(tasks[0], 0);

            expect(await result).toBe(TaskRunResult.Success);
            expect(dismissed).toEqual([1]);
        });

        it("a task that ends in time shows nothing; debug.hideSlowPreLaunchWarning hides it", async () => {
            const { result: quick } = await startSlow();
            end(tasks[0], 0);
            expect(await quick).toBe(TaskRunResult.Success);

            settings["debug.hideSlowPreLaunchWarning"] = true;
            const { result: hidden } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS * 2);
            end(tasks[0], 0);
            expect(await hidden).toBe(TaskRunResult.Success);

            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS * 2);
            expect(shown).toEqual([]);
        });

        it("the delay counts from the task's start: a task that never starts shows no warning", async () => {
            noStart = true;
            const { result } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS * 2);

            expect(shown).toEqual([]);
            end(tasks[0], 0);
            expect(await result).toBe(TaskRunResult.Success);
        });

        it("an already running task warns too", async () => {
            active = [...tasks];
            busy = [...tasks];
            answers = [0];
            const { result } = await startSlow();
            await vi.advanceTimersByTimeAsync(SLOW_TASK_WARNING_DELAY_MS);

            expect(shown).toHaveLength(1);
            expect(await result).toBe(TaskRunResult.Success);
        });
    });

    describe("the folder of the configuration", () => {
        const run = async (root: Parameters<DebugTaskRunner["runTask"]>[0], id: string): Promise<ITask | undefined> => {
            let started: ITask | undefined;
            const listener = events.event((e) => {
                if (e.kind === "start") started = e.task;
            });
            await runner.runTask(root, id).catch(() => undefined);
            listener.dispose();
            return started;
        };
        const workspace = { id: "w", folders: [TASK_FOLDER, OTHER_FOLDER], configuration: WORKSPACE_FILE };

        it("the task of the same label is taken from the configuration's folder, not the first one", async () => {
            const [a, b] = [makeTask({ label: "build" }), makeTask({ label: "build", folder: OTHER_FOLDER })];
            const own = { ...a, source: WORKSPACE_SOURCE };
            tasks = [a, b, own];
            expect(await run(TASK_FOLDER, "build")).toBe(a);
            expect(await run(OTHER_FOLDER, "build")).toBe(b);
            // A configuration of the workspace file: a task of the workspace file.
            expect(await run(workspace, "build")).toBe(own);
        });

        it("a task of another folder is not found; a folder window without the configuration's folder takes any", async () => {
            const other = makeTask({ label: "build", folder: OTHER_FOLDER });
            tasks = [other];
            await expect(runner.runTask(TASK_FOLDER, "build")).rejects.toThrow("Could not find the task 'build'.");
            await expect(runner.runTask(workspace, "build")).rejects.toThrow("Could not find the task 'build'.");
            expect(await run({ id: "w", folders: [OTHER_FOLDER] }, "build")).toBe(other);
        });

        it("a provider task of no folder is found from any; a task of the workspace file only from its configuration", async () => {
            const extension = { type: "npm", extensionId: "e", source: "npm" };
            const own = makeTask({ label: "a", extension, folder: null });
            tasks = [own];
            expect(await run(OTHER_FOLDER, "npm: a")).toBe(own);
            expect(await run(workspace, "npm: a")).toBe(own);
            tasks = [makeTask({ label: "a", extension })];
            expect(await run(OTHER_FOLDER, "npm: a")).toBeUndefined();
            tasks = [{ ...makeTask({ label: "build" }), source: WORKSPACE_SOURCE }];
            expect(await run(TASK_FOLDER, "build")).toBeUndefined();
        });
    });
});
