// A task with `dependsOn` over the whole workbench: what the user sees in the terminals.

import { afterEach, describe, expect, it, vi } from "vitest";

import { openTasksWorkbench } from "../../../../../TestUtils/tasksWorkbench.ts";

const A = { label: "a", type: "shell", command: "echo out-a" };
const B = { label: "b", type: "shell", command: "echo out-b" };

describe.skipIf(process.platform === "win32")("Run Task with dependsOn in the workbench", () => {
    let h: Awaited<ReturnType<typeof openTasksWorkbench>>;

    async function runAll(...tasks: Record<string, unknown>[]): Promise<void> {
        h = await openTasksWorkbench(tasks);
        void h.commands.execute("workbench.action.tasks.runTask", "all");
    }

    afterEach(() => {
        h.dispose();
    });

    async function waitForScreen(pattern: RegExp): Promise<void> {
        await vi.waitFor(
            () => {
                expect(h.screen()).toMatch(pattern);
            },
            { timeout: 4000 },
        );
    }

    it("a composite sequence: a, then b in the terminal of the tasks", async () => {
        await runAll(A, B, { label: "all", dependsOn: ["a", "b"], dependsOrder: "sequence" });
        // The panel is low: the first lines of `a` are scrolled away by then.
        await waitForScreen(/ out-a [^]*Executing task: echo out-b[^]* out-b [^]*press any key/u);
        expect(h.screen()).not.toContain("Executing task: all");
    });

    it("a task with a command of its own: it runs last", async () => {
        const all = { label: "all", type: "shell", command: "echo out-all", dependsOn: ["a", "b"] };
        await runAll(A, B, { ...all, dependsOrder: "sequence" });
        await waitForScreen(/ out-b [^]*Executing task: echo out-all[^]* out-all [^]*press any key/u);
    });
});
