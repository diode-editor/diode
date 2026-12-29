import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createSwitchableIcons } from "../../../../../TestUtils/switchableIcons.ts";
import { type ITaskFixtureOptions, makeTask } from "../../../../../TestUtils/taskFixtures.ts";
import { buildTaskServiceHarness } from "../../../../../TestUtils/taskServiceHarness.ts";
import { CODICON_GLYPHS } from "../../../../base/common/codicons.generated.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ProgressService } from "../../../../platform/progress/common/progressService.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import { StatusBarService } from "../../../services/statusbar/common/statusBarService.ts";
import type { IProblemMatcher } from "../common/problemMatcher.ts";

import type { TaskService } from "./taskService.ts";
import { RUNNING_TASKS_STATUS_ID, TaskStatusBarContribution } from "./taskStatusBarContribution.ts";
import type { ITaskEvent } from "./terminalTaskSystem.ts";

describe("TaskStatusBarContribution", () => {
    it("appears with the first task, counts running ones, disappears with the last; click — Show Running Tasks", async () => {
        const h = buildTaskServiceHarness();
        const bar = new StatusBarService(NULL_STATE_SERVICE);
        const commands = new CommandRegistry();
        const showTasks = vi.fn();
        commands.register("workbench.action.tasks.showTasks", showTasks);
        const contribution = new TaskStatusBarContribution(bar, h.service, commands, h.progress);
        const entry = () => bar.entries().find((e) => e.id === RUNNING_TASKS_STATUS_ID);
        expect(entry()).toBeUndefined();

        void h.service.run(makeTask({ label: "a" }));
        await vi.waitFor(() => {
            expect(entry()?.text).toBe(`${CODICON_GLYPHS.tools ?? ""} 1`);
        });
        expect(entry()).toMatchObject({ name: "Running Tasks", alignment: "left", priority: 50 });
        void h.service.run(makeTask({ label: "b" }));
        await vi.waitFor(() => {
            expect(entry()?.text).toBe(`${CODICON_GLYPHS.tools ?? ""} 2`);
        });
        expect(bar.entries().filter((e) => e.id === RUNNING_TASKS_STATUS_ID)).toHaveLength(1);
        entry()?.onClick?.();
        expect(showTasks).toHaveBeenCalledTimes(1);

        await h.service.terminateAll();
        expect(entry()).toBeUndefined();
        void h.service.run(makeTask({ label: "c" }));
        await vi.waitFor(() => {
            expect(entry()?.text).toBe(`${CODICON_GLYPHS.tools ?? ""} 1`);
        });
        contribution.dispose();
        expect(entry()).toBeUndefined();
        h.dispose();
    });

    it("a change with no running tasks and no segment does nothing (no segment)", () => {
        const bar = new StatusBarService(NULL_STATE_SERVICE);
        const events = new Emitter<ITaskEvent>();
        const tasks = {
            onDidStateChange: events.event,
            getActiveTasks: () => [],
            getBusyTasks: () => [],
        } as unknown as TaskService;
        const contribution = new TaskStatusBarContribution(bar, tasks, new CommandRegistry(), new ProgressService());
        expect(() => {
            events.fire({ kind: "changed" });
        }).not.toThrow();
        expect(bar.entries().some((e) => e.id === RUNNING_TASKS_STATUS_ID)).toBe(false);
        contribution.dispose();
    });

    it("diode.icons.nerdFont: the running segment redraws its icon live; with nothing running nothing appears", async () => {
        const h = buildTaskServiceHarness();
        const bar = new StatusBarService(NULL_STATE_SERVICE);
        const { icons, set } = createSwitchableIcons(true);
        const contribution = new TaskStatusBarContribution(bar, h.service, new CommandRegistry(), h.progress, icons);
        const entry = () => bar.entries().find((e) => e.id === RUNNING_TASKS_STATUS_ID);

        await set(false);
        expect(entry()).toBeUndefined();

        void h.service.run(makeTask({ label: "a" }));
        await vi.waitFor(() => {
            expect(entry()?.text).toBe("⚒ 1");
        });
        await set(true);
        expect(entry()?.text).toBe(`${CODICON_GLYPHS.tools ?? ""} 1`);

        contribution.dispose();
        h.dispose();
    });
});

describe("TaskStatusBarContribution: Building...", () => {
    const MATCHER: IProblemMatcher = {
        owner: "watch",
        applyTo: "allDocuments",
        fileLocation: "absolute",
        pattern: { regexp: /^(\S+):(\d+) (.*)$/, file: 1, line: 2, message: 3 },
        watching: { activeOnStart: false, beginsPattern: { regexp: /^begin$/ }, endsPattern: { regexp: /^end$/ } },
    };
    const BUILD = { group: { id: "build" }, problemMatchers: [MATCHER] };

    let h: ReturnType<typeof buildTaskServiceHarness>;
    let contribution: TaskStatusBarContribution;

    beforeEach(() => {
        vi.useFakeTimers();
        h = buildTaskServiceHarness();
        contribution = new TaskStatusBarContribution(
            new StatusBarService(NULL_STATE_SERVICE),
            h.service,
            new CommandRegistry(),
            h.progress,
        );
    });

    afterEach(() => {
        contribution.dispose();
        h.dispose();
        vi.useRealTimers();
    });

    /** Long enough for the progress to be shown and, once over, to go. */
    async function settle(): Promise<void> {
        await vi.advanceTimersByTimeAsync(1000);
    }

    async function run(options: ITaskFixtureOptions): Promise<void> {
        void h.service.run(makeTask(options));
        await settle();
    }

    async function print(session: number, line: string): Promise<void> {
        h.sessions[session].emitLines(line);
        await settle();
    }

    const shown = () => h.progress.windowProgress();

    it("a background build: during each cycle; a click is Show Running Tasks", async () => {
        await run({ ...BUILD, isBackground: true });
        expect(shown()).toBeNull();
        for (let cycle = 0; cycle < 2; cycle++) {
            await print(0, "begin");
            expect(shown()).toMatchObject({ title: "Building...", command: "workbench.action.tasks.showTasks" });
            await print(0, "end");
            expect(shown()).toBeNull();
        }
    });

    it("an ordinary build: from the start to the exit", async () => {
        await run(BUILD);
        expect(shown()?.title).toBe("Building...");
        h.sessions[0].emitExit(0);
        await settle();
        expect(shown()).toBeNull();
    });

    it("two builds: one progress until the last of them is done, terminated or not", async () => {
        const withProgress = vi.spyOn(h.progress, "withProgress");
        await run({ ...BUILD, label: "one" });
        await run({ ...BUILD, label: "two" });
        await h.service.terminate(makeTask({ ...BUILD, label: "one" }));
        await settle();
        expect(shown()?.title).toBe("Building...");
        h.sessions[1].emitExit(0);
        await settle();
        expect(shown()).toBeNull();
        expect(withProgress).toHaveBeenCalledTimes(1);
    });

    it.each([
        ["of another group", { ...BUILD, group: { id: "test" } }],
        ["of no group", { problemMatchers: [MATCHER] }],
        ["without a matcher", { group: { id: "build" } }],
    ])("not for a task %s", async (_name, options) => {
        await run(options);
        expect(h.service.getBusyTasks()).toHaveLength(1);
        expect(shown()).toBeNull();
    });

    it("dispose ends the progress", async () => {
        await run(BUILD);
        contribution.dispose();
        await settle();
        expect(shown()).toBeNull();
    });
});
