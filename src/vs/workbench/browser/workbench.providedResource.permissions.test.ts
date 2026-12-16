import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { settle } from "../../../TestUtils/timing.ts";
import { Emitter } from "../../base/common/event.ts";
import { Uri } from "../../base/common/uri.ts";
import { ContextKeyServiceDIToken } from "../../platform/contextkey/common/contextKeyService.ts";
import {
    FilePermission,
    FileSystemProviderCapabilities,
    IFileServiceDIToken,
    type IFileSystemProvider,
    type IStat,
} from "../../platform/files/common/files.ts";
import { InMemoryFileSystemProvider } from "../../platform/files/common/inMemoryFileSystemProvider.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { NotificationServiceDIToken } from "../services/notification/browser/notificationService.ts";

import type { TextEditorPane } from "./parts/editor/textEditorPane.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const TOGGLE_READONLY = "workbench.action.files.toggleActiveEditorReadonlyInSession";

/** A writable scheme whose stat marks single files read-only, as an extension's provider gives `FilePermission.Readonly`. */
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

    /** What the next write rejects with, as an extension's JS may throw anything. */
    public writeFailure: unknown = null;

    public writeFile(uri: Uri, content: Uint8Array) {
        this.writes++;
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- an extension's JS may reject with a non-Error
        if (this.writeFailure !== null) return Promise.reject(this.writeFailure);
        return this.memory.writeFile(uri, content);
    }

    /** The extension's `memfs.lock`/`unlock`: the permissions change, the text does not, `Changed` fires. */
    public setLocked(path: string, locked: boolean): void {
        if (locked) this.locked.add(path);
        else this.locked.delete(path);
        this.changes.fire([memfs(path)]);
    }
}

const memfs = (path: string) => Uri.from({ scheme: "memfs", path });

describe("Workbench — a file its provider's stat marks read-only (FilePermission.Readonly)", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let provider: PermissionsProvider;

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-provided-permissions-", files: {} });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(100, 16) });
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

    function editors() {
        return h.container.get(EditorServiceDIToken);
    }

    function screen(): string {
        h.testApp.render();
        return h.testApp.backend.screenToString();
    }

    async function open(path: string): Promise<TextEditorPane> {
        await editors().openUri(memfs(path));
        const pane = editors().getActiveEditor();
        if (pane === null) throw new Error(`no tab for ${path}`);
        h.workbench.focusEditor();
        return pane;
    }

    const editorReadonly = () => h.container.get(ContextKeyServiceDIToken).get("editorReadonly");

    it("the locked file opens read-only and refuses typing; its writable neighbour is edited", async () => {
        const locked = await open("/locked.txt");
        h.testApp.sendKey("X");

        expect(locked.readOnly).toBe(true);
        expect(editorReadonly()).toBe(true);
        expect(screen()).not.toContain("Xlocked");

        const neighbour = await open("/a.txt");
        h.testApp.sendKey("Y");

        expect(neighbour.readOnly).toBe(false);
        expect(editorReadonly()).toBe(false);
        expect(screen()).toContain("Yalpha");
    });

    it("unlock makes the tab editable, lock makes it read-only again", async () => {
        const pane = await open("/locked.txt");

        provider.setLocked("/locked.txt", false);
        await vi.waitFor(() => {
            expect(pane.readOnly).toBe(false);
        });
        h.testApp.sendKey("X");
        expect(screen()).toContain("Xlocked");

        provider.setLocked("/locked.txt", true);
        await vi.waitFor(() => {
            expect(pane.readOnly).toBe(true);
        });
        h.testApp.sendKey("Y");
        expect(pane.getText()).toBe("Xlocked\n");
        expect(editorReadonly()).toBe(true);
    });

    it("a reload with the same permissions keeps what the session toggle set", async () => {
        const pane = await open("/locked.txt");
        h.commands.execute(TOGGLE_READONLY);
        expect(pane.readOnly).toBe(false);

        provider.setLocked("/locked.txt", true);
        await settle(5);

        expect(pane.readOnly).toBe(false);
    });

    it("unlocked by the session toggle, Ctrl+S is refused by the file service: a toast, the tab stays dirty, no write", async () => {
        const pane = await open("/locked.txt");
        h.commands.execute(TOGGLE_READONLY);
        h.testApp.sendKey("X");
        expect(pane.isModified).toBe(true);

        h.testApp.sendKey("Ctrl+S");

        await vi.waitFor(() => {
            // The toast wraps its line: compare the words.
            expect(screen().replace(/[\s│]+/gu, " ")).toContain(
                "Failed to save 'locked.txt': Unable to modify read-only file 'memfs:/locked.txt'",
            );
        });
        // A passive toast, as upstream's notification: no buttons, nothing to answer.
        expect(
            h.container
                .get(NotificationServiceDIToken)
                .passive()
                .map((n) => n.message),
        ).toEqual(["Failed to save 'locked.txt': Unable to modify read-only file 'memfs:/locked.txt'"]);
        expect(pane.isModified).toBe(true);
        expect(provider.writes).toBe(0);
        expect(decode(await provider.memory.readFile(memfs("/locked.txt")))).toBe("locked\n");
    });

    it("a write the provider rejects with a non-Error is still named in the toast", async () => {
        const pane = await open("/a.txt");
        provider.writeFailure = "disk quota exceeded";
        h.testApp.sendKey("X");

        h.testApp.sendKey("Ctrl+S");

        await vi.waitFor(() => {
            expect(screen().replace(/[\s│]+/gu, " ")).toContain("Failed to save 'a.txt': disk quota exceeded");
        });
        expect(pane.isModified).toBe(true);
    });
});
