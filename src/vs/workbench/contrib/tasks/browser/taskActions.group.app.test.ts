// Run Build Task over the whole workbench: the keys, the picker, the task's terminal and "Building..." on the frame.

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { builtinExtension } from "../../../../../TestUtils/extensionManifests.ts";
import { simulateClick } from "../../../../../TestUtils/simulateClick.ts";
import { tasksJsonOf } from "../../../../../TestUtils/taskServiceHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { DefaultShellResolverDIToken } from "../../terminal/common/defaultShell.ts";
import { TerminalSessionFactoryDIToken } from "../../terminal/common/terminalSessionFactory.ts";
import { EmbeddedTerminalSession } from "../../terminal/node/embeddedTerminalSession.ts";

import { TaskServiceDIToken } from "./taskService.ts";

describe.skipIf(process.platform === "win32")("Run Build Task in the workbench", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    async function boot(...tasks: Record<string, unknown>[]): Promise<void> {
        ws = createTempWorkspace({ prefix: "diode-build-task-", files: { ".diode/tasks.json": tasksJsonOf(tasks) } });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            size: new Size(120, 30),
            containerOverrides: (container) => {
                container.bind(TerminalSessionFactoryDIToken, () => (options) => new EmbeddedTerminalSession(options));
                container.bind(DefaultShellResolverDIToken, () => () => "/bin/sh");
            },
        });
        await h.workbench.activate();
    }

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    it("Ctrl+K Alt+B with a default task: its terminal says what runs", async () => {
        await boot({ label: "make", command: "echo built", group: { kind: "build", isDefault: true } });
        h.testApp.sendKey("Ctrl+K");
        h.testApp.sendKey("Alt+B");
        await vi.waitFor(
            () => {
                expect(screen()).toMatch(/Executing task: echo built[^]*\bbuilt\b/u);
            },
            { timeout: 5000 },
        );
        expect(screen()).not.toContain("Select the build task to run");
    });

    it("without a default: the picker with the tasks of the group", async () => {
        await boot(
            { label: "debug-build", command: "x", group: "build" },
            { label: "release-build", command: "x", group: "build" },
            { label: "unrelated", command: "x" },
        );
        h.testApp.sendKey("Ctrl+K");
        h.testApp.sendKey("Alt+B");
        await vi.waitFor(() => {
            expect(screen()).toContain("Select the build task to run");
        });
        expect(screen()).toMatch(/debug-build[^]*release-build/u);
        expect(screen()).not.toContain("unrelated");
    });

    it("a build watched by $tsc-watch: Building... during a cycle, a click shows the task's terminal", async () => {
        await boot({
            label: "watch",
            type: "shell",
            command: "sh watch.sh",
            isBackground: true,
            problemMatcher: "$tsc-watch",
            presentation: { reveal: "never" },
            group: { kind: "build", isDefault: true },
        });
        // The lines of `tsc --watch`; the cycle ends once the file appears.
        ws.writeFile(
            "watch.sh",
            `echo '10:00:00 AM - Starting compilation in watch mode...'
while [ ! -e compiled ]; do sleep 0.05; done
echo '10:00:05 AM - Found 0 errors. Watching for file changes.'
exec sleep 60
`,
        );
        const tasks = h.container.get(TaskServiceDIToken);
        tasks.registerProblemMatchers([builtinExtension("diode-lsp-typescript")], () => {
            expect.unreachable();
        });

        const statusBar = (): string => screen().split("\n")[29];
        h.testApp.sendKey("Ctrl+K");
        h.testApp.sendKey("Alt+B");
        await vi.waitFor(
            () => {
                expect(statusBar()).toContain("Building...");
            },
            { timeout: 5000 },
        );
        expect(screen()).not.toContain("Executing task");
        simulateClick(h.testApp, statusBar().indexOf("Building..."), 29);
        await vi.waitFor(() => {
            expect(screen()).toContain("Executing task: sh watch.sh");
        });

        ws.writeFile("compiled", "");
        await vi.waitFor(
            () => {
                expect(statusBar()).not.toContain("Building...");
            },
            { timeout: 5000 },
        );
        expect(tasks.getActiveTasks()).toHaveLength(1);
    });
});
