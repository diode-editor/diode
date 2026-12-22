import * as fs from "node:fs";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { type IScriptedSaveDialog, scriptedSaveDialog } from "../../../../../TestUtils/scriptedSaveDialog.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { createTestEditorContextMenuController } from "../../../../../TestUtils/testEditorContextMenu.ts";
import { createLoggerSpy } from "../../../../../TestUtils/themeExtensionFixture.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import { NULL_TOKEN_STYLE_RESOLVER } from "../../../../editor/common/languages/iTokenStyleResolver.ts";
import { TokenizationRegistry } from "../../../../editor/common/languages/tokenizationRegistry.ts";
import { NULL_FILE_WATCHER } from "../../../../platform/files/common/iFileWatcher.ts";
import type { ILogService } from "../../../../platform/log/common/iLogService.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { UndoRedoService } from "../../../../platform/undoRedo/common/undoRedoService.ts";
import { darkPlusTheme } from "../../themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../themes/common/themeService.ts";

import { EditorService } from "./editorService.ts";

describe("EditorService.save with saveAs (extensions' workspace.saveAs)", () => {
    let ws: ITempWorkspace;
    let service: EditorService;
    let dialog: IScriptedSaveDialog;
    const logger = createLoggerSpy();

    beforeEach(() => {
        ws = createTempWorkspace({
            prefix: "diode-save-as-",
            files: { "a.txt": "alpha\n", "c.txt": "gamma\n", "sub/d.txt": "" },
        });
        dialog = scriptedSaveDialog(() => service.getActiveEditor()?.label);
        service = new EditorService(
            new ThemeService(WorkbenchTheme.fromThemeFile(darkPlusTheme)),
            new TokenizationRegistry(),
            NULL_TOKEN_STYLE_RESOLVER,
            NULL_LANGUAGE_SERVICE,
            createTestConfigurationService({ "editor.detectIndentation": false }, [
                { uri: Uri.file(ws.path("sub")), settings: { "editor.tabSize": 2 } },
            ]),
            new UndoRedoService(),
            NULL_FILE_WATCHER,
            createTestEditorContextMenuController(),
            { createLogger: () => logger } as unknown as ILogService,
            undefined,
            undefined,
            undefined,
            undefined,
            diskFileService(),
            undefined,
            undefined,
            undefined,
            undefined,
            dialog,
        );
    });

    afterEach(() => {
        service.dispose();
        ws.dispose();
    });

    const saveAs = (target: string | Uri) =>
        service.save(typeof target === "string" ? Uri.file(ws.path(target)) : target, { saveAs: true });

    it("[api:workspace.saveAs] a clean file: the dialog starts at its path, the tab moves to the picked file", async () => {
        service.openFile(ws.path("a.txt"));
        dialog.answers.push(ws.path("b.txt"));

        const saved = await saveAs("a.txt");

        expect(saved?.toString()).toBe(Uri.file(ws.path("b.txt")).toString());
        expect(dialog.shown.map((entry) => entry.options?.defaultUri?.fsPath)).toEqual([ws.path("a.txt")]);
        expect(fs.readFileSync(ws.path("b.txt"), "utf8")).toBe("alpha\n");
        expect(service.getEditors().map((editor) => editor.label)).toEqual(["b.txt"]);
    });

    it("a save into another workspace folder applies that folder's settings", async () => {
        service.openFile(ws.path("a.txt"));
        const editor = service.getActiveEditor()!;
        expect(editor.viewState.tabSize).toBe(4);
        dialog.answers.push(ws.path("sub/b.txt"));

        await saveAs("a.txt");

        expect(editor.viewState.tabSize).toBe(2);
    });

    it("the folder's settings reach every split of the saved file", async () => {
        service.openFile(ws.path("a.txt"));
        service.splitActiveGroup();
        dialog.answers.push(ws.path("sub/b.txt"));

        await saveAs("a.txt");

        expect(service.getEditors().map((editor) => editor.viewState.tabSize)).toEqual([2, 2]);
    });

    it("[api:workspace.saveAs] Escape or a failed write: undefined, nothing thrown", async () => {
        service.openFile(ws.path("a.txt"));
        service.getActiveEditor()!.typeText("X");
        await expect(saveAs("a.txt")).resolves.toBeUndefined();
        expect(dialog.shown).toHaveLength(1);

        dialog.answers.push(ws.path("missing/b.txt"));
        await expect(saveAs("a.txt")).resolves.toBeUndefined();
        expect(logger.error).toHaveBeenCalledWith(
            "Save As failed",
            expect.objectContaining({ path: ws.path("missing/b.txt") }),
        );
        expect(service.getActiveEditor()!.uri.toString()).toBe(Uri.file(ws.path("a.txt")).toString());
        expect(service.getActiveEditor()!.isModified).toBe(true);
    });

    it("[api:workspace.saveAs] no tab for the resource: undefined at once, no dialog", async () => {
        await expect(saveAs("a.txt")).resolves.toBeUndefined();
        await expect(service.openTextDocumentWithoutEditor(Uri.file(ws.path("a.txt")))).resolves.toBe(true);
        await expect(saveAs("a.txt")).resolves.toBeUndefined();
        const untitled = service.createUntitled({ content: "draft" });
        await expect(saveAs(untitled)).resolves.toBeUndefined();
        service.openFile(ws.path("c.txt"));
        await expect(saveAs("a.txt")).resolves.toBeUndefined();

        expect(dialog.shown).toEqual([]);
    });

    it("[api:workspace.saveAs] no tab: the answer does not wait behind a Save As already queued", async () => {
        service.openFile(ws.path("a.txt"));
        const settled: string[] = [];
        const queued = saveAs("a.txt").then(() => settled.push("queued"));
        const missing = saveAs("c.txt").then(() => settled.push("no tab"));

        await Promise.all([queued, missing]);

        expect(settled).toEqual(["no tab", "queued"]);
    });

    it("[api:workspace.saveAs] a tab in another group comes forward before the dialog", async () => {
        service.openFile(ws.path("a.txt"));
        service.editorGroups.newGroup("after", { focus: true });
        service.openFile(ws.path("c.txt"));
        expect(service.getActiveEditor()?.label).toBe("c.txt");
        dialog.answers.push(ws.path("b.txt"));

        await saveAs("a.txt");

        expect(dialog.shown.map((entry) => entry.active)).toEqual(["a.txt"]);
        expect(service.editorGroups.activeGroup).toBe(service.editorGroups.groups[0]);
    });

    it("[api:workspace.saveAs] an untitled tab: the dialog suggests its name, the reply is the file", async () => {
        service.newUntitled();
        const untitled = service.getActiveEditor()!;
        untitled.typeText("draft");
        dialog.answers.push(ws.path("draft.txt"));

        const saved = await saveAs(untitled.uri);

        expect(dialog.shown.map((entry) => entry.options?.defaultUri?.fsPath)).toEqual([`${process.cwd()}/Untitled-1`]);
        expect(saved?.toString()).toBe(Uri.file(ws.path("draft.txt")).toString());
        expect(fs.readFileSync(ws.path("draft.txt"), "utf8")).toBe("draft");
    });

    it("[api:workspace.saveAs] a document without a file (provider content) is written as a copy and opened", async () => {
        const jdt = Uri.parse("jdt://contents/lib.jar/Lib.java");
        service.virtualDocumentSource = {
            canProvide: (scheme) => scheme === "jdt",
            provide: () => Promise.resolve("class Lib {}\n"),
        };
        await service.openUri(jdt);
        dialog.answers.push(ws.path("Lib.java"));

        const saved = await saveAs(jdt);

        expect(saved?.toString()).toBe(Uri.file(ws.path("Lib.java")).toString());
        expect(fs.readFileSync(ws.path("Lib.java"), "utf8")).toBe("class Lib {}\n");
        expect(service.getActiveEditor()?.uri.toString()).toBe(saved?.toString());
    });

    it("[api:workspace.saveAs] a tab closed before its turn: no dialog, undefined", async () => {
        service.openFile(ws.path("a.txt"));
        const saving = saveAs("a.txt");
        service.editorGroups.activeGroup.closeTab(0);

        await expect(saving).resolves.toBeUndefined();
        expect(dialog.shown).toEqual([]);
    });
    it("[api:workspace.saveAs] a queued call whose tab an earlier Save As moved to another file: no dialog, undefined", async () => {
        service.openFile(ws.path("a.txt"));
        dialog.answers.push(ws.path("b.txt"), ws.path("d.txt"));

        const first = saveAs("a.txt");
        const second = saveAs("a.txt");

        expect((await first)?.toString()).toBe(Uri.file(ws.path("b.txt")).toString());
        await expect(second).resolves.toBeUndefined();
        expect(dialog.shown.map((entry) => entry.active)).toEqual(["a.txt"]);
        expect(service.getActiveEditor()?.label).toBe("b.txt");
        expect(fs.existsSync(ws.path("d.txt"))).toBe(false);
    });
});
