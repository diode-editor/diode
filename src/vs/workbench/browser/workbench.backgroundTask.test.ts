import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import type { FakeTerminalSurface } from "../../../TestUtils/FakeTerminalSurface.ts";
import { makeTask } from "../../../TestUtils/taskFixtures.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { TaskServiceDIToken } from "../contrib/tasks/browser/taskService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";

describe("Workbench: a background task's problems", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-background-task-", files: { "a.txt": "alpha\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: { width: 120, height: 30 } });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    const screen = (): string => {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    };

    it("a cycle with an error puts it into Problems, a clean cycle takes it away; the task goes on", async () => {
        const tasks = h.container.get(TaskServiceDIToken);
        const terminals = h.container.get(TerminalServiceDIToken);
        const task = makeTask({
            label: "watch",
            isBackground: true,
            presentation: { reveal: "never" },
            problemMatchers: [
                {
                    owner: "watch",
                    applyTo: "allDocuments",
                    fileLocation: "absolute",
                    pattern: { regexp: /^(\S+):(\d+) (.*)$/, file: 1, line: 2, message: 3 },
                    watching: {
                        activeOnStart: false,
                        beginsPattern: { regexp: /^begin$/ },
                        endsPattern: { regexp: /^end$/ },
                    },
                },
            ],
        });
        void tasks.run(task);
        await vi.waitFor(() => {
            expect(terminals.getInstances()).toHaveLength(1);
        });
        const session = terminals.getInstances()[0].session as FakeTerminalSurface;
        h.commands.execute("workbench.actions.view.problems");

        session.emitLines("begin", `${ws.path("a.txt")}:1 alpha is wrong`);
        await vi.waitFor(() => {
            expect(tasks.getBusyTasks()).toHaveLength(1);
        });
        session.emitLines("end");
        await vi.waitFor(() => {
            expect(screen()).toContain("alpha is wrong");
        });
        expect(tasks.getBusyTasks()).toStrictEqual([]);

        session.emitLines("begin", "end");
        await vi.waitFor(() => {
            expect(screen()).toContain("No problems have been detected in the workspace.");
        });
        expect(tasks.getActiveTasks()).toHaveLength(1);
    });
});
