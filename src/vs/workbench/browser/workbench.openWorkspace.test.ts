import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { quickPickByTitle } from "../../../TestUtils/domQueries.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { flushMicrotasks } from "../../../TestUtils/timing.ts";
import { IWorkspaceContextServiceDIToken } from "../../platform/workspace/common/iWorkspaceContextServiceDIToken.ts";

describe("Workbench — Open Workspace from File", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-open-ws-",
            files: {
                "web.code-workspace": '{ "folders": [{ "path": "packages/web", "name": "Web" }] }',
                "multi.code-workspace": '{ "folders": [{ "path": "a" }, { "path": "b" }] }',
                "gone.code-workspace": '{ "folders": [{ "path": "nowhere", "name": "Gone" }, { "path": "a" }] }',
                "empty.code-workspace": '{ "folders": [] }',
                "none.code-workspace": '{ "settings": {} }',
                "a/one.txt": "1",
                "b/two.txt": "2",
                "notes.txt": "x",
                "packages/web/index.ts": "export {};\n",
            },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function prompt(): ReturnType<typeof quickPickByTitle> {
        h.commands.execute("workbench.action.openWorkspace");
        h.testApp.render();
        return quickPickByTitle(h.testApp, "Open Workspace from File");
    }

    async function accept(value: string): Promise<void> {
        const input = prompt();
        input.onQueryChange?.(value);
        input.setQuery(value);
        await vi.waitFor(() => {
            expect(input.validationMessage).toBeNull();
        });
        h.testApp.sendKey("Enter");
        await vi.waitFor(() => {
            expect(h.container.get(IWorkspaceContextServiceDIToken).getWorkbenchState()).toBe("workspace");
        });
    }

    it("every reason a file cannot be opened shows as a message right in the input", async () => {
        const input = prompt();
        const cases: [string, string][] = [
            [ws.path("notes.txt"), `Not a workspace file (*.code-workspace): ${ws.path("notes.txt")}`],
            [
                ws.path("missing.code-workspace"),
                `Workspace file does not exist or cannot be read: ${ws.path("missing.code-workspace")}`,
            ],
            [ws.path("none.code-workspace"), `Workspace file ${ws.path("none.code-workspace")} has no folders`],
        ];
        for (const [value, message] of cases) {
            input.onQueryChange?.(value);
            await vi.waitFor(() => {
                expect(input.validationMessage).toContain(message);
            });
        }

        // An empty field is not flagged as an error — same as Open Folder.
        input.onQueryChange?.("");
        await vi.waitFor(() => {
            expect(input.validationMessage).toBeNull();
        });
    });

    it("an accepted file opens the workspace: folder from the file, the file as configuration", async () => {
        await accept("web.code-workspace");

        const workspace = h.container.get(IWorkspaceContextServiceDIToken).getWorkspace();
        expect(workspace.configuration?.fsPath).toBe(ws.path("web.code-workspace"));
        expect(workspace.folders.map((f) => [f.uri.fsPath, f.name])).toEqual([[ws.path("packages/web"), "Web"]]);
    });

    function folderPaths(): string[] {
        return h.container
            .get(IWorkspaceContextServiceDIToken)
            .getWorkspace()
            .folders.map((folder) => folder.uri.fsPath);
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    it("a file with two folders opens both: two roots with their files in Explorer", async () => {
        await accept("multi.code-workspace");

        expect(folderPaths()).toEqual([ws.path("a"), ws.path("b")]);
        await vi.waitFor(() => {
            expect(screen()).toContain("one.txt");
            expect(screen()).toContain("two.txt");
        });
        const lines = screen().split("\n");
        const row = (pattern: RegExp): number => lines.findIndex((line) => pattern.test(line));
        const rows = [row(/^│\W*a\s*│/u), row(/one\.txt/u), row(/^│\W*b\s*│/u), row(/two\.txt/u)];
        expect(rows).toEqual([rows[0], rows[0] + 1, rows[0] + 2, rows[0] + 3]);
        expect(rows[0]).toBeGreaterThan(0);
    });

    it("a folder missing on disk doesn't stop the window: its row is marked, the other one works", async () => {
        await accept("gone.code-workspace");

        expect(folderPaths()).toEqual([ws.path("nowhere"), ws.path("a")]);
        await vi.waitFor(() => {
            expect(screen()).toMatch(/^│\W*Gone\s*!/mu);
            expect(screen()).toContain("one.txt");
        });
    });

    it("a file with an empty folder list opens a workspace without folders", async () => {
        await accept("empty.code-workspace");

        expect(folderPaths()).toEqual([]);
        expect(screen()).toContain("You have not yet added a");
    });

    it("the input hints which file is expected", () => {
        expect(prompt().placeholder).toBe("Enter a .code-workspace file path");
    });

    // The command returns a promise: a rejection inside it would surface here instead of getting lost.
    it("Escape and an empty Enter open nothing, the command completes without rejecting", async () => {
        const escaped = h.commands.execute("workbench.action.openWorkspace");
        h.testApp.render();
        const input = quickPickByTitle(h.testApp, "Open Workspace from File");
        input.onQueryChange?.(ws.path("web.code-workspace"));
        input.setQuery(ws.path("web.code-workspace"));
        h.testApp.sendKey("Escape");
        await expect(escaped).resolves.toBeUndefined();

        const emptied = h.commands.execute("workbench.action.openWorkspace");
        h.testApp.render();
        quickPickByTitle(h.testApp, "Open Workspace from File").onQueryChange?.("");
        h.testApp.sendKey("Enter");
        await expect(emptied).resolves.toBeUndefined();
        await flushMicrotasks();

        expect(h.container.get(IWorkspaceContextServiceDIToken).getWorkbenchState()).toBe("folder");
        expect(h.testApp.root.overlayLayer.hasVisibleItems()).toBe(false);
    });
});
