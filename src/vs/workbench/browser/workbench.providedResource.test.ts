import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../TestUtils/timing.ts";
import { Emitter } from "../../base/common/event.ts";
import { Uri } from "../../base/common/uri.ts";
import { ContextKeyServiceDIToken } from "../../platform/contextkey/common/contextKeyService.ts";
import {
    FileOperationError,
    FileOperationResult,
    FileSystemProviderCapabilities,
    IFileServiceDIToken,
    type IFileSystemProvider,
} from "../../platform/files/common/files.ts";
import { InMemoryFileSystemProvider } from "../../platform/files/common/inMemoryFileSystemProvider.ts";
import { openDiffPair } from "../contrib/diff/browser/openDiffPair.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { TextFileModelServiceDIToken } from "../services/textfile/common/textFileModelService.ts";

import { DiffEditorPane2 } from "./parts/editor/diffEditorPane2.ts";
import { isTextEditorPane, type TextEditorPane } from "./parts/editor/textEditorPane.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const TOGGLE_READONLY = "workbench.action.files.toggleActiveEditorReadonlyInSession";

/** An extension's provider as `FileSystemProviderAdapter` registers it: `onDidChangeFile` on demand, `NotFound` when gone. */
class ExtensionLikeProvider implements IFileSystemProvider {
    public readonly memory = new InMemoryFileSystemProvider();
    private readonly changes = new Emitter<readonly Uri[]>();
    public readonly onDidChangeFile = this.changes.event;
    private readonly missing = new Set<string>();

    public constructor(public readonly capabilities: FileSystemProviderCapabilities) {}

    public readFile(uri: Uri): Promise<Uint8Array> {
        if (this.missing.has(uri.path)) {
            return Promise.reject(new FileOperationError(uri.toString(), FileOperationResult.NotFound));
        }
        return this.memory.readFile(uri);
    }

    public stat(uri: Uri) {
        return this.memory.stat(uri);
    }

    public writeFile(uri: Uri, content: Uint8Array) {
        return this.memory.writeFile(uri, content);
    }

    public async put(uri: Uri, text: string): Promise<void> {
        this.missing.delete(uri.path);
        await this.memory.mkdir(
            Uri.from({ scheme: uri.scheme, path: uri.path.slice(0, uri.path.lastIndexOf("/")) || "/" }),
        );
        await this.memory.writeFile(uri, encode(text));
        this.changes.fire([uri]);
    }

    public remove(uri: Uri): void {
        this.missing.add(uri.path);
        this.changes.fire([uri]);
    }
}

const memfs = (path: string) => Uri.from({ scheme: "memfs", path });
const rofs = (path: string) => Uri.from({ scheme: "rofs", path });

describe("Workbench — a resource of an extension's file system provider opens as a tab", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let writable: ExtensionLikeProvider;
    let readonly: ExtensionLikeProvider;
    const failures: string[] = [];

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-provided-tab-", files: { "a.txt": "on disk\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(100, 16) });
        writable = new ExtensionLikeProvider(FileSystemProviderCapabilities.None);
        readonly = new ExtensionLikeProvider(FileSystemProviderCapabilities.Readonly);
        await writable.put(memfs("/folder/a.txt"), "alpha\nbeta\ngamma\n");
        await writable.put(memfs("/other/a.txt"), "other\n");
        await readonly.put(rofs("/readme.md"), "# Read me\n");
        const files = h.container.get(IFileServiceDIToken);
        files.registerProvider("memfs", writable);
        files.registerProvider("rofs", readonly);
        failures.length = 0;
        editors().onDidFailOpen(({ reason }) => failures.push(reason));
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function editors() {
        return h.container.get(EditorServiceDIToken);
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function open(uri: Uri): Promise<TextEditorPane> {
        await editors().openUri(uri);
        const pane = editors().getActiveEditor();
        if (pane === null) throw new Error(`no tab for ${uri.toString()}`);
        return pane;
    }

    it("opens a text tab with the provider's text and the language by the name; a repeat open activates it", async () => {
        const pane = await open(memfs("/folder/a.txt"));

        expect(pane.uri.toString()).toBe("memfs:/folder/a.txt");
        expect(pane.getText()).toBe("alpha\nbeta\ngamma\n");
        expect(pane.readOnly).toBe(false);
        expect(screen()).toMatch(/a\.txt/u);
        expect(screen()).not.toContain("/folder/a.txt");

        await open(memfs("/other/a.txt"));
        await editors().openUri(memfs("/folder/a.txt"));

        expect(editors().getActiveEditor()).toBe(pane);
        expect(editors().editorGroups.activeGroup.editorCount).toBe(2);
        expect(failures).toEqual([]);
    });

    it("two opens racing over one resource give one tab, and closing it releases the model", async () => {
        const uri = memfs("/folder/a.txt");
        await Promise.all([editors().openUri(uri), editors().openUri(uri)]);

        expect(editors().editorGroups.activeGroup.editorCount).toBe(1);
        h.commands.execute("workbench.action.closeActiveEditor");
        await settle();
        expect(h.container.get(TextFileModelServiceDIToken).get(uri)).toBeNull();
    });

    it("an extension's document without a tab holds the model; an unreadable or unserved resource is refused", async () => {
        await expect(editors().openTextDocumentWithoutEditor(memfs("/folder/a.txt"))).resolves.toBe(true);
        await expect(editors().openTextDocumentWithoutEditor(memfs("/missing.txt"))).resolves.toBe(false);
        await expect(
            editors().openTextDocumentWithoutEditor(Uri.from({ scheme: "nofs", path: "/a.txt" })),
        ).resolves.toBe(false);

        expect(
            editors()
                .getFileModelsWithoutEditor()
                .map((model) => model.uri.toString()),
        ).toEqual(["memfs:/folder/a.txt"]);
        expect(editors().editorGroups.activeGroup.editorCount).toBe(0);
    });

    it("same-named tabs are told apart by their folders", async () => {
        await open(memfs("/folder/a.txt"));
        await open(memfs("/other/a.txt"));

        expect(screen()).toContain("a.txt — folder");
        expect(screen()).toContain("a.txt — other");
    });

    it("an edit makes the tab dirty, Ctrl+S writes through the provider and keeps the undo history", async () => {
        const pane = await open(memfs("/folder/a.txt"));
        h.workbench.focusEditor();

        h.testApp.sendKey("X");
        expect(pane.isModified).toBe(true);
        h.testApp.sendKey("Ctrl+S");
        await vi.waitFor(() => {
            expect(pane.isModified).toBe(false);
        });

        expect(decode(await writable.memory.readFile(memfs("/folder/a.txt")))).toBe("Xalpha\nbeta\ngamma\n");
        // The write comes back as a change event: the same text is not reloaded over the history.
        await settle(5);
        h.testApp.sendKey("Ctrl+Z");
        expect(pane.getText()).toBe("alpha\nbeta\ngamma\n");
    });

    it("File: Revert File rereads the resource and drops the edits", async () => {
        const pane = await open(memfs("/folder/a.txt"));
        h.workbench.focusEditor();
        h.testApp.sendKey("X");
        expect(h.container.get(ContextKeyServiceDIToken).get("activeEditorCanRevert")).toBe(true);

        await h.commands.execute("workbench.action.files.revert");
        await vi.waitFor(() => {
            expect(pane.isModified).toBe(false);
        });

        expect(pane.getText()).toBe("alpha\nbeta\ngamma\n");
    });

    it("a read-only scheme opens read-only, and the session toggle does not make it editable", async () => {
        const pane = await open(rofs("/readme.md"));
        h.workbench.focusEditor();

        h.testApp.sendKey("X");
        expect(pane.getText()).toBe("# Read me\n");
        expect(pane.readOnly).toBe(true);

        h.commands.execute(TOGGLE_READONLY);
        h.testApp.sendKey("Y");

        expect(pane.readOnly).toBe(true);
        expect(pane.getText()).toBe("# Read me\n");
        expect(h.container.get(ContextKeyServiceDIToken).get("editorReadonly")).toBe(true);
    });

    it("a change from the provider reloads a clean tab in place and gives a dirty one a conflict", async () => {
        const pane = await open(memfs("/folder/a.txt"));
        pane.goToPosition(2, 2);

        await writable.put(memfs("/folder/a.txt"), "alpha\nBETA\ngamma\n");
        await vi.waitFor(() => {
            expect(pane.getText()).toBe("alpha\nBETA\ngamma\n");
        });
        expect(pane.primaryCursorLine).toBe(2);
        expect(pane.primaryCursorColumn).toBe(2);

        h.workbench.focusEditor();
        h.testApp.sendKey("X");
        await writable.put(memfs("/folder/a.txt"), "changed elsewhere\n");
        await vi.waitFor(() => {
            expect(pane.hasDiskConflict).toBe(true);
        });
        expect(pane.getText()).not.toBe("changed elsewhere\n");
    });

    it("a resource the provider lost marks the tab deleted and keeps the text; its return clears the mark", async () => {
        const pane = await open(memfs("/folder/a.txt"));

        writable.remove(memfs("/folder/a.txt"));
        await vi.waitFor(() => {
            expect(screen()).toContain("a.txt (deleted)");
        });
        expect(pane.getText()).toBe("alpha\nbeta\ngamma\n");

        await writable.put(memfs("/folder/a.txt"), "back\n");
        await vi.waitFor(() => {
            expect(pane.getText()).toBe("back\n");
        });
        expect(screen()).not.toContain("(deleted)");
    });

    it("a missing resource gets no tab, and the reason is upstream's", async () => {
        await editors().openUri(memfs("/missing.txt"));

        expect(editors().editorGroups.activeGroup.editorCount).toBe(0);
        expect(failures).toEqual(["The editor could not be opened because the file was not found."]);
        expect(h.container.get(TextFileModelServiceDIToken).get(memfs("/missing.txt"))).toBeNull();
    });

    it("any other refusal of the provider is named by its own message", async () => {
        await editors().openUri(memfs("/folder"));

        expect(editors().editorGroups.activeGroup.editorCount).toBe(0);
        expect(failures).toEqual(["'memfs:/folder' is a directory"]);
    });

    it("the tab and a diff side of the resource share one document", async () => {
        const pane = await open(memfs("/folder/a.txt"));
        const uri = memfs("/folder/a.txt");
        const disk = Uri.file(ws.path("a.txt"));

        await openDiffPair(h.container, {
            original: { uri: disk, label: "a.txt", identity: disk.toString() },
            modified: { uri, label: "a.txt", identity: uri.toString() },
        });
        const diff = editors().editorGroups.activeGroup.activePane;
        if (!(diff instanceof DiffEditorPane2)) throw new Error("no diff tab");

        expect(diff.sidePanes()[1].model).toBe(pane.model);
    });

    it("a closed tab is restorable while its provider is registered", async () => {
        await open(Uri.file(ws.path("a.txt")));
        const pane = await open(memfs("/folder/a.txt"));
        expect(editors().canRestore(pane.uri)).toBe(true);
        expect(editors().canRestore(Uri.from({ scheme: "nofs", path: "/a.txt" }))).toBe(false);

        h.commands.execute("workbench.action.closeActiveEditor");
        await h.commands.execute("workbench.action.navigateBack");
        await vi.waitFor(() => {
            expect(editors().getActiveEditor()?.uri.toString()).toBe("memfs:/folder/a.txt");
        });
        expect(isTextEditorPane(editors().getActiveEditor())).toBe(true);
    });
});
