import * as fs from "node:fs";

import { Size } from "@tuidom/core/common/geometryPromitives";
import type { TreeViewElement } from "@tuidom/elements/tree/treeViewElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { activateMenuItem, rightClickTreeRow, typeText } from "../../../TestUtils/domQueries.ts";
import { fileDialogDriver } from "../../../TestUtils/fileDialogDriver.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { emulatorWith } from "../../../TestUtils/terminalLinks.ts";
import { Uri } from "../../base/common/uri.ts";
import { createRange } from "../../editor/common/core/iRange.ts";
import { ReferencesServiceDIToken } from "../contrib/references/browser/referencesService.ts";
import { TerminalServiceDIToken } from "../contrib/terminal/browser/terminalService.ts";
import { WorkspaceEditingServiceDIToken } from "../services/workspaces/browser/workspaceEditingService.ts";

/** What a window with several folders shows and asks: which folder a file is from, and which one is meant. */
describe("Workbench — several workspace folders", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(async () => {
        ws = createTempWorkspace({
            prefix: "diode-roots-",
            files: { "web/src/index.ts": "web\n", "api/src/index.ts": "api\n", "api/main.ts": "main\n" },
        });
        h = createAppTestHarness({ size: new Size(120, 30) });
        openFolders(["web", "web"], ["api", "server"]);
        await h.workbench.activate();
        await vi.waitFor(() => {
            expect(screen()).toContain("main.ts");
        });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function openFolders(...folders: [dir: string, name: string][]): void {
        h.workbench.openWorkspaceFile(ws.path("w.code-workspace"), {
            folders: folders.map(([dir, name]) => ({ path: ws.path(dir), name })),
        });
    }

    function open(file: string): void {
        h.commands.execute("workbench.openFile", ws.path(file));
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    it("Open Editors tells two files of one name apart by the folder", async () => {
        open("web/src/index.ts");
        open("api/src/index.ts");
        open("api/main.ts");
        h.commands.execute("workbench.files.action.focusOpenEditorsView");
        await vi.waitFor(() => {
            expect(screen()).toMatch(/index\.ts web • src\b[^]*index\.ts server • src\b[^]*main\.ts server\b/u);
        });
    });

    describe("Quick Open", () => {
        async function expectRows(query: string, assert: (shown: string) => void): Promise<void> {
            h.commands.execute("workbench.action.quickOpen", query);
            await vi.waitFor(() => {
                assert(screen());
            });
            h.testApp.sendKey("Escape");
        }

        it("finds the files of every folder, and the name of a folder narrows to it", async () => {
            await expectRows("index", (shown) => {
                expect(shown).toMatch(/index\.ts +web • src/u);
                expect(shown).toMatch(/index\.ts +server • src/u);
            });
            await expectRows("server/index", (shown) => {
                expect(shown).toMatch(/index\.ts +server • src/u);
                expect(shown).not.toContain("web • src");
            });
        });

        it("a missing folder does not stop the others; an added one is searched on the next opening", async () => {
            openFolders(["gone", "gone"], ["web", "web"]);
            await expectRows("index", (shown) => {
                expect(shown).toMatch(/index\.ts +web • src/u);
                expect(shown).not.toContain("server • src");
            });
            openFolders(["gone", "gone"], ["web", "web"], ["api", "server"]);
            await expectRows("index", (shown) => {
                expect(shown).toMatch(/index\.ts +server • src/u);
            });
        });

        it("a file of a nested folder is one row, of the nested folder", async () => {
            openFolders(["api", "server"], ["api/src", "nested"]);
            await expectRows(".ts", (shown) => {
                expect(shown).toMatch(/main\.ts +server/u);
                expect(shown).toMatch(/index\.ts +nested/u);
                expect(shown).not.toContain("server • src");
            });
        });
    });

    it("references to files of two folders of one name are two groups with rows of their own", async () => {
        openFolders(["web", "app"], ["api", "app"]);
        const location = (file: string) => ({
            uri: Uri.file(ws.path(file)).toString(),
            range: createRange(0, 0, 0, 3),
        });
        await h.container
            .get(ReferencesServiceDIToken)
            .showLocations("Locations", [location("web/src/index.ts"), location("api/src/index.ts")]);

        const shown = screen();
        expect(shown.split("app • src/index.ts")).toHaveLength(3);
        expect(shown).toMatch(/1 {2}web[^]*1 {2}api/u);
    });

    it("terminal links to files of two folders of one name are both offered", async () => {
        openFolders(["web", "app"], ["api", "app"]);
        const session = await emulatorWith("web/src/index.ts\r\napi/src/index.ts\r\n");
        h.container.get(TerminalServiceDIToken).createInstance({ session, cwd: ws.dir });
        h.commands.execute("workbench.action.terminal.toggleTerminal");
        h.testApp.render();

        h.commands.execute("workbench.action.terminal.openDetectedLink");
        await vi.waitFor(() => {
            expect(screen().split(/index\.ts\s+app • src/u)).toHaveLength(3);
        });
    });

    describe("Open Folder Settings", () => {
        for (const id of ["workbench.action.openFolderSettings", "workbench.action.openFolderSettingsFile"]) {
            it(`${id} asks for the folder and opens its settings.json`, async () => {
                const done = h.commands.execute(id);
                const shown = screen();
                expect(shown).toContain("Select workspace folder");
                expect(shown).toContain(ws.dir);
                h.testApp.sendKey("ArrowDown");
                h.testApp.sendKey("Enter");
                await done;

                expect(h.activeEditor().absoluteFilePath).toBe(ws.path("api/.diode/settings.json"));
                expect(fs.readFileSync(ws.path("api/.diode/settings.json"), "utf-8")).toBe("{}\n");
                expect(fs.existsSync(ws.path("web/.diode"))).toBe(false);
            });
        }

        it("Escape opens and creates nothing", async () => {
            const done = h.commands.execute("workbench.action.openFolderSettings");
            h.testApp.render();
            h.testApp.sendKey("Escape");
            await done;
            expect(fs.existsSync(ws.path("web/.diode"))).toBe(false);
            expect(fs.existsSync(ws.path("api/.diode"))).toBe(false);
        });

        function rightClickRow(row: number): string {
            const tree = h.testApp.querySelector("#explorerView TreeViewElement") as TreeViewElement<unknown>;
            rightClickTreeRow(tree, row);
            return screen();
        }

        it("the menu of a workspace folder opens the settings of that folder without asking", async () => {
            // Rows: web, src, server, src, main.ts.
            const shown = rightClickRow(2);
            expect(shown).toMatch(
                /Add Folder to Workspace\.\.\.[^]*Open Folder Settings[^]*Remove Folder from Workspace/u,
            );
            activateMenuItem(h.testApp, "Open Folder Settings");

            await vi.waitFor(() => {
                expect(h.activeEditor().absoluteFilePath).toBe(ws.path("api/.diode/settings.json"));
            });
        });

        it("the menu of a folder inside a workspace folder does not offer it", () => {
            expect(rightClickRow(1)).not.toContain("Open Folder Settings");
        });

        it("without a folder in the arguments the menu's command asks", async () => {
            const done = h.commands.execute("_workbench.action.openFolderSettings");
            expect(screen()).toContain("Select workspace folder");
            h.testApp.sendKey("Enter");
            await done;
            expect(h.activeEditor().absoluteFilePath).toBe(ws.path("web/.diode/settings.json"));
        });
    });

    describe("_workbench.pickWorkspaceFolder", () => {
        it("answers with the folder, found by its parent directory too", async () => {
            openFolders(["web", "web"], ["api/src", "nested"]);
            const done = h.commands.execute("_workbench.pickWorkspaceFolder");
            h.testApp.render();
            typeText(h.testApp, "/api");
            expect(screen()).not.toMatch(/ web {2,}\//u);
            h.testApp.sendKey("Enter");
            await expect(done).resolves.toMatchObject({ name: "nested", index: 1 });
        });

        it("a folder inside the folder of the same name is not described by that name again", () => {
            openFolders(["api", "app"], ["api/src", "app"]);
            void h.commands.execute("_workbench.pickWorkspaceFolder");
            expect(screen()).not.toMatch(/app +app/u);
        });

        it("asks nothing without folders", async () => {
            openFolders();
            await expect(h.commands.execute("_workbench.pickWorkspaceFolder")).resolves.toBeUndefined();
            expect(screen()).not.toContain("Select workspace folder");
        });
    });

    describe("the folder of the last active file", () => {
        async function expectDialogIn(command: string, path: string): Promise<void> {
            const dialog = fileDialogDriver(h);
            void h.commands.execute(command);
            await dialog.settle({ query: path });
            h.testApp.sendKey("Escape");
        }

        it("is where Open File starts; the first folder while no file was active", async () => {
            await expectDialogIn("workbench.action.files.openFile", `${ws.path("web")}/`);
            open("api/src/index.ts");
            await expectDialogIn("workbench.action.files.openFile", `${ws.path("api")}/`);
        });

        it("is where Save As puts an untitled file", async () => {
            open("api/main.ts");
            h.commands.execute("workbench.action.files.newUntitledFile");
            const dialog = fileDialogDriver(h);
            void h.commands.execute("workbench.action.files.saveAs");
            await vi.waitFor(() => {
                expect(String(dialog.state().query)).toMatch(/Untitled-1/u);
            });
            expect(String(dialog.state().query).startsWith(ws.path("api/Untitled-1"))).toBe(true);
            h.testApp.sendKey("Escape");
        });

        it("is where a new workspace file goes, named after the first folder", async () => {
            h.workbench.setWorkspaceFolder(ws.path("web"));
            const dialog = fileDialogDriver(h);
            void h.container.get(WorkspaceEditingServiceDIToken).pickNewWorkspacePath();
            await dialog.settle({ query: ws.path("web/web.code-workspace") });
            h.testApp.sendKey("Escape");
        });
    });
});
