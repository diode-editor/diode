import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { Uri } from "../../../../base/common/uri.ts";
import type { ILanguageService } from "../../../../editor/common/languages/iLanguageService.ts";
import { NULL_LANGUAGE_SERVICE } from "../../../../editor/common/languages/iLanguageService.ts";
import { FileOperationError, FileOperationResult } from "../../../../platform/files/common/files.ts";

const LANGUAGES: ILanguageService = {
    ...NULL_LANGUAGE_SERVICE,
    getLanguageIdForResource: (filePath) => (filePath.endsWith(".ts") ? "typescript" : undefined),
};

const FIXTURE = extensionFixture("diode.fsTabs", "providesFileSystemTabs.cjs");

interface IShown {
    ok: boolean;
    uri?: string;
    languageId?: string;
    message?: string;
}

interface IOpenedDocument {
    ok: boolean;
    text?: string;
    languageId?: string;
    message?: string;
    openedBefore: string[];
    inTextDocuments: boolean;
}

describe("ExtensionHost — a resource of an extension's file system provider as a tab and a live document", () => {
    let harness: IExtensionHarness;
    const failures: string[] = [];

    beforeEach(async () => {
        harness = await createExtensionTestHarness({ extensions: [FIXTURE], languageService: LANGUAGES });
        await harness.flushRpc(6);
        await harness.commandRegistry.execute("memfs.seed");
        failures.length = 0;
        harness.group.onDidFailOpen(({ reason }) => failures.push(reason));
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const run = <T>(id: string, ...args: unknown[]) => harness.commandRegistry.execute(id, ...args) as Promise<T>;
    const active = () => harness.group.getActiveEditor();

    it("vscode.open opens a tab with the provider's text", async () => {
        await expect(run("fsTab.open", "memfs:/folder/a.txt")).resolves.toEqual({ ok: true });

        expect(active()?.uri.toString()).toBe("memfs:/folder/a.txt");
        expect(active()?.getText()).toBe("alpha\nbeta\ngamma\n");
        expect(active()?.label).toBe("a.txt");
        expect(failures).toEqual([]);
    });

    it("showTextDocument opens it with the language by the name and the selection asked for", async () => {
        const shown = await run<IShown>("fsTab.show", "memfs:/b.ts", {
            selection: { start: { line: 0, character: 6 }, end: { line: 0, character: 7 } },
        });

        expect(shown).toEqual({ ok: true, uri: "memfs:/b.ts", languageId: "typescript" });
        expect(active()?.languageId).toBe("typescript");
        expect(active()?.getSelectedTexts()).toEqual(["b"]);
    });

    it("a file system provider wins over a content provider of the same scheme", async () => {
        await run("fsTab.open", "both:/x.txt");
        expect(active()?.getText()).toBe("from the file system\n");

        await expect(run<IOpenedDocument>("fsTab.openDocument", "both:/x.txt")).resolves.toMatchObject({
            text: "from the file system\n",
        });
    });

    it("openTextDocument returns a live document: opened before the answer, held, edited and saved into the provider", async () => {
        const opened = await run<IOpenedDocument>("fsTab.openDocument", "memfs:/folder/a.txt");

        expect(opened).toEqual({
            ok: true,
            text: "alpha\nbeta\ngamma\n",
            languageId: "plaintext",
            openedBefore: ["memfs:/folder/a.txt"],
            inTextDocuments: true,
        });
        // Held like a file's model without a tab: no tab opened.
        expect(harness.group.getFileModelsWithoutEditor().map((model) => model.uri.toString())).toEqual([
            "memfs:/folder/a.txt",
        ]);
        expect(harness.group.editorGroups.activeGroup.editorCount).toBe(0);

        await expect(run("fsTab.insert", "memfs:/folder/a.txt", "X")).resolves.toBe(true);
        await vi.waitFor(async () => {
            await expect(run("fsTab.document", "memfs:/folder/a.txt")).resolves.toEqual({
                text: "Xalpha\nbeta\ngamma\n",
                isDirty: true,
            });
        });

        await expect(run("fsTab.save", "memfs:/folder/a.txt")).resolves.toBe(true);

        await expect(run("memfs.read", "/folder/a.txt")).resolves.toBe("Xalpha\nbeta\ngamma\n");
        await expect(run("fsTab.saveEvents")).resolves.toEqual(["will memfs:/folder/a.txt", "did memfs:/folder/a.txt"]);
    });

    it("after its tab closes, openTextDocument gives a new document; the extension's old one stays closed", async () => {
        await run("fsTab.open", "memfs:/folder/a.txt");
        await vi.waitFor(async () => {
            await expect(run("fsTab.keep", "memfs:/folder/a.txt")).resolves.toBe(true);
        });
        await harness.group.closeAllEditors(harness.group.editorGroups.activeGroup);
        await vi.waitFor(async () => {
            await expect(run("fsTab.document", "memfs:/folder/a.txt")).resolves.toBeNull();
        });

        await expect(run("fsTab.reopenKept")).resolves.toEqual({ same: false, keptClosed: true, isClosed: false });
    });

    it("the tab and the extension's document are one: an edit in the tab is the document's text", async () => {
        await run("fsTab.open", "memfs:/folder/a.txt");
        active()?.typeText("Z");

        await vi.waitFor(async () => {
            await expect(run("fsTab.document", "memfs:/folder/a.txt")).resolves.toEqual({
                text: "Zalpha\nbeta\ngamma\n",
                isDirty: true,
            });
        });
    });

    it("a read-only scheme: the document is live, but a WorkspaceEdit into it is refused, with or without a tab", async () => {
        await expect(run<IOpenedDocument>("fsTab.openDocument", "rofs:/readme.md")).resolves.toMatchObject({
            ok: true,
            inTextDocuments: true,
        });
        await expect(run("fsTab.insert", "rofs:/readme.md", "X")).resolves.toBe(false);

        await run("fsTab.open", "rofs:/readme.md");
        expect(active()?.readOnly).toBe(true);
        await expect(run("fsTab.insert", "rofs:/readme.md", "X")).resolves.toBe(false);
        expect(active()?.getText()).toBe("# Read me\n");
    });

    it("a missing resource: no tab, upstream's reason, and every API refuses without a document", async () => {
        await expect(run<IShown>("fsTab.open", "memfs:/missing.txt")).resolves.toMatchObject({ ok: false });
        expect(failures).toEqual(["The editor could not be opened because the file was not found."]);

        await expect(run<IShown>("fsTab.show", "memfs:/missing.txt")).resolves.toMatchObject({ ok: false });
        const opened = await run<IOpenedDocument>("fsTab.openDocument", "memfs:/missing.txt");
        expect(opened).toMatchObject({ ok: false, openedBefore: [], inTextDocuments: false });
        expect(harness.group.editorGroups.activeGroup.editorCount).toBe(0);
    });

    it("a refusal other than not-found is named by the provider's message", async () => {
        await run("fsTab.open", "rofs:/denied.txt");

        expect(failures).toEqual(["access to /denied.txt is denied"]);
    });

    it("a write the provider refuses leaves the tab dirty and rejects the save", async () => {
        await run("fsTab.open", "memfs:/refuse.txt");
        const pane = active();
        pane?.typeText("X");

        await expect(pane?.save()).rejects.toThrow("the provider refuses the write");
        expect(pane?.isModified).toBe(true);
        await expect(run("memfs.read", "/refuse.txt")).resolves.toBe("keep\n");
    });

    it("the provider's error codes reach the core as file operation results", async () => {
        const files = harness.fileService;

        await expect(files.readFile(Uri.parse("memfs:/missing.txt"))).rejects.toMatchObject({
            result: FileOperationResult.NotFound,
        });
        await expect(files.readFile(Uri.parse("rofs:/folder"))).rejects.toMatchObject({
            result: FileOperationResult.IsDirectory,
        });
        await expect(files.readFile(Uri.parse("rofs:/denied.txt"))).rejects.toMatchObject({
            result: FileOperationResult.PermissionDenied,
            message: "access to /denied.txt is denied",
        });
        // A code without a counterpart goes on as it came.
        await expect(files.readFile(Uri.parse("rofs:/unavailable.txt"))).rejects.not.toBeInstanceOf(FileOperationError);
    });
});
