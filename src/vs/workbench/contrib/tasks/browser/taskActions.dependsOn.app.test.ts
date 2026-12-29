// A task with `dependsOn` over the whole workbench: what the user sees in the terminals.

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../../../TestUtils/AppTestHarness.ts";
import { tasksJsonOf } from "../../../../../TestUtils/taskServiceHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { DefaultShellResolverDIToken } from "../../terminal/common/defaultShell.ts";
import { TerminalSessionFactoryDIToken } from "../../terminal/common/terminalSessionFactory.ts";
import { EmbeddedTerminalSession } from "../../terminal/node/embeddedTerminalSession.ts";

const A = { label: "a", type: "shell", command: "echo out-a" };
const B = { label: "b", type: "shell", command: "echo out-b" };

describe.skipIf(process.platform === "win32")("Run Task with dependsOn in the workbench", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    async function runAll(...tasks: Record<string, unknown>[]): Promise<void> {
        const files = { ".diode/tasks.json": tasksJsonOf(tasks) };
        ws = createTempWorkspace({ prefix: "diode-depends-on-", files });
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            size: new Size(120, 40),
            containerOverrides: (container) => {
                container.bind(TerminalSessionFactoryDIToken, () => (options) => new EmbeddedTerminalSession(options));
                container.bind(DefaultShellResolverDIToken, () => () => "/bin/sh");
            },
        });
        await h.workbench.activate();
        void h.commands.execute("workbench.action.tasks.runTask", "all");
    }

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function waitForScreen(pattern: RegExp): Promise<void> {
        await vi.waitFor(
            () => {
                expect(screen()).toMatch(pattern);
            },
            { timeout: 4000 },
        );
    }

    it("a composite sequence: a, then b in the terminal of the tasks", async () => {
        await runAll(A, B, { label: "all", dependsOn: ["a", "b"], dependsOrder: "sequence" });
        // The panel is low: the first lines of `a` are scrolled away by then.
        await waitForScreen(/ out-a [^]*Executing task: echo out-b[^]* out-b [^]*press any key/u);
        expect(screen()).not.toContain("Executing task: all");
    });

    it("a task with a command of its own: it runs last", async () => {
        const all = { label: "all", type: "shell", command: "echo out-all", dependsOn: ["a", "b"] };
        await runAll(A, B, { ...all, dependsOrder: "sequence" });
        await waitForScreen(/ out-b [^]*Executing task: echo out-all[^]* out-all [^]*press any key/u);
    });
});
