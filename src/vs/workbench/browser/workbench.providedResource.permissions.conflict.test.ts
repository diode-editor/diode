import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../TestUtils/timing.ts";
import { Emitter } from "../../base/common/event.ts";
import { Uri } from "../../base/common/uri.ts";
import {
    FilePermission,
    FileSystemProviderCapabilities,
    IFileServiceDIToken,
    type IFileSystemProvider,
    type IStat,
} from "../../platform/files/common/files.ts";
import { InMemoryFileSystemProvider } from "../../platform/files/common/inMemoryFileSystemProvider.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";

import type { TextEditorPane } from "./parts/editor/textEditorPane.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const TOGGLE_READONLY = "workbench.action.files.toggleActiveEditorReadonlyInSession";

/**
 * A writable scheme whose stat marks single files read-only. Like the memfs sample (`mtime: Date.now()`), every
 * change it reports also gives the file a newer mtime, so a dirty tab of it meets the "changed on disk" question on save.
 */
class PermissionsProvider implements IFileSystemProvider {
    public readonly capabilities = FileSystemProviderCapabilities.None;
    public readonly memory = new InMemoryFileSystemProvider();
    public readonly locked = new Set<string>();
    public writes = 0;
    private readonly changes = new Emitter<readonly Uri[]>();
    public readonly onDidChangeFile = this.changes.event;

    public readFile(uri: Uri): Promise<Uint8Array> {
        return this.memory.readFile(uri);
    }

    public async stat(uri: Uri): Promise<IStat> {
        const stat = await this.memory.stat(uri);
        return this.locked.has(uri.path) ? { ...stat, permissions: FilePermission.Readonly } : stat;
    }

    public writeFile(uri: Uri, content: Uint8Array) {
        this.writes++;
        return this.memory.writeFile(uri, content);
    }

    /** Re-stores the same text (a newer mtime), sets the permissions and fires `Changed`. */
    public async touch(path: string, locked: boolean): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 5));
        await this.memory.writeFile(memfs(path), await this.memory.readFile(memfs(path)));
        if (locked) this.locked.add(path);
        else this.locked.delete(path);
        this.changes.fire([memfs(path)]);
    }
}

const memfs = (path: string) => Uri.from({ scheme: "memfs", path });

describe("Workbench — saving a read-only-by-stat file after its provider reported a change", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let provider: PermissionsProvider;

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-provided-permissions-conflict-", files: {} });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(100, 20) });
        provider = new PermissionsProvider();
        await provider.memory.writeFile(memfs("/locked.txt"), encode("locked\n"));
        await provider.memory.writeFile(memfs("/a.txt"), encode("alpha\n"));
        provider.locked.add("/locked.txt");
        h.container.get(IFileServiceDIToken).registerProvider("memfs", provider);
    });

    afterEach(() => {
        h.dispose();
        ws.dispose();
    });

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function open(path: string): Promise<TextEditorPane> {
        const editors = h.container.get(EditorServiceDIToken);
        await editors.openUri(memfs(path));
        const pane = editors.getActiveEditor();
        if (pane === null) throw new Error(`no tab for ${path}`);
        h.workbench.focusEditor();
        return pane;
    }

    it("unlocked by the session toggle, Ctrl+S → Overwrite → the refusal is shown as a toast, not lost", async () => {
        const unhandled: unknown[] = [];
        const onUnhandled = (reason: unknown) => unhandled.push(reason);
        process.on("unhandledRejection", onUnhandled);
        try {
            const pane = await open("/locked.txt");
            h.commands.execute(TOGGLE_READONLY);
            h.testApp.sendKey("X");
            await provider.touch("/locked.txt", true);
            await settle(5);
            expect(pane.readOnly).toBe(false);

            h.testApp.sendKey("Ctrl+S");
            await vi.waitFor(() => {
                expect(screen()).toContain("has been changed on disk");
            });
            h.container.get(DialogServiceDIToken).getOpenConfirmDialog()?.onConfirm?.();

            await vi.waitFor(() => {
                expect(screen().replace(/[\s│]+/gu, " ")).toContain(
                    "Failed to save 'locked.txt': Unable to modify read-only file 'memfs:/locked.txt'",
                );
            });
            expect(pane.isModified).toBe(true);
            expect(provider.writes).toBe(0);
            expect(unhandled).toEqual([]);
        } finally {
            process.off("unhandledRejection", onUnhandled);
        }
    });

    it("a dirty tab its provider locks becomes read-only, and Ctrl+S in it neither asks to overwrite nor writes", async () => {
        const pane = await open("/a.txt");
        h.testApp.sendKey("X");
        expect(pane.isModified).toBe(true);

        await provider.touch("/a.txt", true);
        await vi.waitFor(() => {
            expect(pane.readOnly).toBe(true);
        });

        h.testApp.sendKey("Ctrl+S");
        await settle(10);

        expect(screen()).not.toContain("has been changed on disk");
        expect(h.container.get(DialogServiceDIToken).getOpenConfirmDialog()).toBeNull();
        expect(provider.writes).toBe(0);
        expect(decode(await provider.memory.readFile(memfs("/a.txt")))).toBe("alpha\n");
    });
});
