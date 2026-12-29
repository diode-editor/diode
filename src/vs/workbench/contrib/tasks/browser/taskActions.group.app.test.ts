// Run Build Task over the whole workbench: the keys, the picker and the task's terminal on the frame.

import { afterEach, describe, expect, it, vi } from "vitest";

import { openTasksWorkbench } from "../../../../../TestUtils/tasksWorkbench.ts";

describe.skipIf(process.platform === "win32")("Run Build Task in the workbench", () => {
    let h: Awaited<ReturnType<typeof openTasksWorkbench>>;

    async function boot(...tasks: Record<string, unknown>[]): Promise<void> {
        h = await openTasksWorkbench(tasks);
    }

    afterEach(() => {
        h.dispose();
    });

    it("Ctrl+K Alt+B with a default task: its terminal says what runs", async () => {
        await boot({ label: "make", command: "echo built", group: { kind: "build", isDefault: true } });
        h.testApp.sendKey("Ctrl+K");
        h.testApp.sendKey("Alt+B");
        await vi.waitFor(
            () => {
                expect(h.screen()).toMatch(/Executing task: echo built[^]*\bbuilt\b/u);
            },
            { timeout: 5000 },
        );
        expect(h.screen()).not.toContain("Select the build task to run");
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
            expect(h.screen()).toContain("Select the build task to run");
        });
        expect(h.screen()).toMatch(/debug-build[^]*release-build/u);
        expect(h.screen()).not.toContain("unrelated");
    });

    it("no build tasks: the row leads to Configure Default Build Task; its choice then runs without the picker", async () => {
        await boot({ label: "docs", command: "echo built" }, { label: "lint", command: "x" });
        const waitForScreen = async (text: string): Promise<void> => {
            await vi.waitFor(() => {
                expect(h.screen()).toContain(text);
            });
        };
        h.testApp.sendKey("Ctrl+K");
        h.testApp.sendKey("Alt+B");
        await waitForScreen("No build task to run found. Configure Build Task...");
        h.testApp.sendKey("Enter");
        await waitForScreen("Select the task to be used as the default build task");
        h.testApp.sendKey("Enter");
        await waitForScreen('"isDefault": true');
        expect(h.screen()).toContain("tasks.json");

        h.testApp.sendKey("Ctrl+K");
        h.testApp.sendKey("Alt+B");
        await vi.waitFor(
            () => {
                expect(h.screen()).toContain("Executing task: echo built");
            },
            { timeout: 5000 },
        );
        expect(h.screen()).not.toContain("Select the build task to run");
    });

    it("Configure Default Build Task in a long tasks.json: the whole entry of the chosen task is on the screen", async () => {
        const labels = Array.from({ length: 20 }, (_, i) => `task-${String(i + 10)}`);
        await boot(...labels.map((label) => ({ label, type: "shell", command: `echo ${label}` })));
        void h.commands.execute("workbench.action.tasks.configureDefaultBuildTask");
        await vi.waitFor(() => {
            expect(h.screen()).toContain("Select the task to be used as the default build task");
        });
        for (let i = 0; i < 14; i++) h.testApp.sendKey("ArrowDown");
        h.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(h.screen()).toMatch(/"label": "task-24"[^]*"isDefault": true/u);
        });
    });
});
