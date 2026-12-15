import * as fs from "node:fs";

import type { EditorTabStripElement } from "@tuidom/elements/editorgroup/editorTabStripElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { fileDialogDriver } from "../../../TestUtils/fileDialogDriver.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import type { ILogger } from "../../platform/log/common/iLogger.ts";
import { ILogServiceDIToken } from "../../platform/log/common/iLogServiceDIToken.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";

import { WorkbenchContextKeysDIToken } from "./workbenchContextKeys.ts";

/** The overwrite question is the title of the dialog's second picker (upstream). */
const overwriteQuestion = (name: string): string => `${name} already exists. Are you sure you want to overwrite it?`;

describe("Workbench — Save As", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-saveas-",
            files: {
                "alpha.txt": "Alpha content",
                "beta.txt": "Beta content",
            },
        });
        h = createAppTestHarness({ workspaceFolder: ws.dir });
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    it("the dialog starts at the current file's path, the file's directory below the input", async () => {
        const filePath = ws.path("alpha.txt");
        h.commands.execute("workbench.openFile", filePath);
        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ title: "Save As", query: filePath, items: ["..", "alpha.txt", "beta.txt"] });
        // The name without the extension is selected: typing replaces it and ".txt" stays.
        expect(dialog.component.view.inputElement.inputState.selectedText).toBe("alpha");
        dialog.key("Escape");
    });

    it("saves the active editor to a new path and renames the tab", async () => {
        const filePath = ws.path("alpha.txt");
        h.commands.execute("workbench.openFile", filePath);
        h.testApp.render();

        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ query: filePath });

        const newPath = ws.path("renamed.md");
        dialog.replaceQuery(newPath);
        await dialog.settle({ query: newPath });
        dialog.key("Enter");
        await vi.waitFor(() => {
            expect(fs.readFileSync(newPath, "utf-8")).toBe("Alpha content");
        });

        // Wait for the label too: the atomic write lands the file before the model announces
        // the save, and it is that event which renames the tab.
        const tabStrip = h.testApp.querySelector("EditorTabStripElement") as EditorTabStripElement;
        await vi.waitFor(() => {
            h.testApp.render();
            const labels = tabStrip.getItemElements().map((el) => el.getLabel());
            expect(labels).toHaveLength(1);
            expect(labels.some((l) => l.includes("renamed.md"))).toBe(true);
        });
    });

    it("Save As to its own path asks the upstream overwrite question, Enter saves", async () => {
        const alphaPath = ws.path("alpha.txt");
        h.commands.execute("workbench.openFile", alphaPath);
        h.testApp.render();
        h.activeEditor().viewState.type("X");
        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ query: alphaPath });

        dialog.key("Enter");
        await dialog.settle({ title: overwriteQuestion("alpha.txt") });
        dialog.key("Enter");
        await vi.waitFor(() => {
            expect(fs.readFileSync(alphaPath, "utf-8")).toBe("XAlpha content");
        });
    });

    it("Save As of a virtual document writes a copy and opens it as a file; the original tab stays", async () => {
        const service = h.container.get(EditorServiceDIToken);
        service.virtualDocumentSource = {
            canProvide: (scheme) => scheme === "jdt",
            provide: () => Promise.resolve("class Lib {}\n"),
        };
        const jdt = Uri.parse("jdt://contents/lib.jar/Lib.java");
        await service.openUri(jdt);

        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ title: "Save As" });
        const copyPath = ws.path("Lib.java");
        dialog.replaceQuery(copyPath);
        await dialog.settle({ query: copyPath });
        dialog.key("Enter");
        await vi.waitFor(() => {
            expect(service.editorGroups.activeGroup.editorCount).toBe(2);
        });

        expect(fs.readFileSync(copyPath, "utf-8")).toBe("class Lib {}\n");
        expect(service.editorGroups.activeGroup.getPanes().map((pane) => pane.uri.toString())).toEqual([
            jdt.toString(),
            Uri.file(copyPath).toString(),
        ]);
        expect(service.getActiveTabPane()?.uri.toString()).toBe(Uri.file(copyPath).toString());
    });

    it("overwriting another file happens only after 'yes' to the upstream question", async () => {
        h.commands.execute("workbench.openFile", ws.path("alpha.txt"));
        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ query: ws.path("alpha.txt") });

        const betaPath = ws.path("beta.txt");
        dialog.replaceQuery(betaPath);
        await dialog.settle({ query: betaPath });
        dialog.key("Enter");
        await dialog.settle({ title: overwriteQuestion("beta.txt") });
        expect(fs.readFileSync(betaPath, "utf-8")).toBe("Beta content");

        dialog.key("Enter");
        await vi.waitFor(() => {
            expect(fs.readFileSync(betaPath, "utf-8")).toBe("Alpha content");
        });
    });

    it("declining the overwrite (Escape) returns to the dialog and writes nothing", async () => {
        h.commands.execute("workbench.openFile", ws.path("alpha.txt"));
        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ query: ws.path("alpha.txt") });
        const betaPath = ws.path("beta.txt");
        dialog.replaceQuery(betaPath);
        await dialog.settle({ query: betaPath });
        dialog.key("Enter");
        await dialog.settle({ title: overwriteQuestion("beta.txt") });
        dialog.key("Escape");
        await dialog.settle({ title: "Save As", query: betaPath });
        expect(fs.readFileSync(betaPath, "utf-8")).toBe("Beta content");
        dialog.key("Escape");
    });

    it("a directory instead of a file name shows the upstream message", async () => {
        h.commands.execute("workbench.openFile", ws.path("alpha.txt"));
        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ query: ws.path("alpha.txt") });
        fs.mkdirSync(ws.path("folder"));
        dialog.replaceQuery(ws.path("folder"));
        await dialog.settle({ query: ws.path("folder") });
        dialog.key("Enter");
        await vi.waitFor(() => {
            expect(dialog.validationMessage()).toBe("The folder already exists. Please use a new file name.");
        });
        dialog.key("Escape");
    });

    it("a nonexistent directory asks to create it, 'yes' creates it and saves", async () => {
        h.commands.execute("workbench.openFile", ws.path("alpha.txt"));
        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ query: ws.path("alpha.txt") });
        const target = ws.path("made/new.txt");
        dialog.replaceQuery(target);
        await dialog.settle({ query: target });
        dialog.key("Enter");
        await dialog.settle({ title: "The folder made does not exist. Would you like to create it?" });
        dialog.key("Enter");
        await vi.waitFor(() => {
            expect(fs.readFileSync(target, "utf-8")).toBe("Alpha content");
        });
    });

    it("after writing, context keys are recomputed (language and tab now reflect the new path)", async () => {
        h.commands.execute("workbench.openFile", ws.path("alpha.txt"));
        h.testApp.render();
        const editor = h.container.get(EditorServiceDIToken).getActiveTabEditor();
        if (editor === null) throw new Error("no active editor");
        const update = vi.spyOn(h.container.get(WorkbenchContextKeysDIToken), "update");
        // The closed dialog returns focus to the editor — that is a separate recompute, before the write.
        const saveAs = editor.saveAs.bind(editor);
        vi.spyOn(editor, "saveAs").mockImplementation((target) => {
            update.mockClear();
            return saveAs(target);
        });

        const dialog = fileDialogDriver(h);
        const run = h.commands.execute("workbench.action.files.saveAs") as Promise<void>;
        await dialog.settle({ query: ws.path("alpha.txt") });
        const newPath = ws.path("alpha.ts");
        dialog.replaceQuery(newPath);
        await dialog.settle({ query: newPath });
        dialog.key("Enter");
        await run;

        expect(fs.existsSync(newPath)).toBe(true);
        expect(update).toHaveBeenCalled();
    });

    it("a write failure goes to the log, not to a command rejection", async () => {
        // The service makes its logger at construction: the spy goes in before the container resolves it.
        const errors: unknown[][] = [];
        h.dispose();
        h = createAppTestHarness({
            workspaceFolder: ws.dir,
            containerOverrides: (container) => {
                const logs = container.get(ILogServiceDIToken);
                const createLogger = logs.createLogger.bind(logs);
                vi.spyOn(logs, "createLogger").mockImplementation((channel, options) => {
                    const logger = createLogger(channel, options);
                    return {
                        ...logger,
                        error: (...args: unknown[]) => {
                            errors.push([channel, ...args]);
                        },
                    } as ILogger;
                });
            },
        });
        h.commands.execute("workbench.openFile", ws.path("alpha.txt"));
        h.testApp.render();
        const editor = h.container.get(EditorServiceDIToken).getActiveTabEditor();
        if (editor === null) throw new Error("no active editor");
        vi.spyOn(editor, "saveAs").mockRejectedValueOnce(new Error("disk full"));

        const dialog = fileDialogDriver(h);
        const run = h.commands.execute("workbench.action.files.saveAs") as Promise<void>;
        await dialog.settle({ query: ws.path("alpha.txt") });
        const newPath = ws.path("gamma.txt");
        dialog.replaceQuery(newPath);
        await dialog.settle({ query: newPath });
        dialog.key("Enter");
        await expect(run).resolves.toBeUndefined();
        expect(errors).toEqual([
            ["workbench.editorGroups", "Save As failed", { path: newPath, error: "Error: disk full" }],
        ]);
    });

    it("no active editor: the command shows nothing", () => {
        h.commands.execute("workbench.action.files.saveAs");
        h.testApp.render();
        expect(h.testApp.root.overlayLayer.hasVisibleItems()).toBe(false);
    });

    it("Escape cancels without writing anything", async () => {
        h.commands.execute("workbench.openFile", ws.path("alpha.txt"));
        h.testApp.render();
        const dialog = fileDialogDriver(h);
        h.commands.execute("workbench.action.files.saveAs");
        await dialog.settle({ query: ws.path("alpha.txt") });

        const newPath = ws.path("should-not-exist.txt");
        dialog.replaceQuery(newPath);
        await dialog.settle({ query: newPath });
        dialog.key("Escape");
        await vi.waitFor(() => {
            expect(h.testApp.root.overlayLayer.hasVisibleItems()).toBe(false);
        });
        expect(fs.existsSync(newPath)).toBe(false);
    });
});

describe("Workbench: Save As without a folder", () => {
    it("an untitled buffer starts from the process's current directory", async () => {
        const h = createAppTestHarness();
        try {
            h.commands.execute("workbench.action.files.newUntitledFile");
            h.testApp.render();
            const dialog = fileDialogDriver(h);
            const run = h.commands.execute("workbench.action.files.saveAs") as Promise<void>;
            await vi.waitFor(() => {
                expect(String(dialog.state().query)).toMatch(/Untitled-1/);
            });
            expect(String(dialog.state().query).startsWith(process.cwd())).toBe(true);
            dialog.key("Escape");
            await expect(run).resolves.toBeUndefined();
        } finally {
            h.dispose();
        }
    });
});
