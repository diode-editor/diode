import * as fs from "node:fs";

import { Size } from "@tuidom/core/common/geometryPromitives";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Emitter } from "../../base/common/event.ts";
import { Uri } from "../../base/common/uri.ts";
import {
    FileSystemProviderCapabilities,
    IFileServiceDIToken,
    type IFileSystemProvider,
} from "../../platform/files/common/files.ts";
import { InMemoryFileSystemProvider } from "../../platform/files/common/inMemoryFileSystemProvider.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** A writable provider of an extension: it reports changes made behind the editor's back via `onDidChangeFile`. */
class ChangingProvider implements IFileSystemProvider {
    public readonly capabilities = FileSystemProviderCapabilities.None;
    public readonly memory = new InMemoryFileSystemProvider();
    private readonly changes = new Emitter<readonly Uri[]>();
    public readonly onDidChangeFile = this.changes.event;

    public readFile(uri: Uri): Promise<Uint8Array> {
        return this.memory.readFile(uri);
    }

    public stat(uri: Uri) {
        return this.memory.stat(uri);
    }

    public writeFile(uri: Uri, content: Uint8Array) {
        return this.memory.writeFile(uri, content);
    }

    public async put(uri: Uri, text: string): Promise<void> {
        await this.memory.writeFile(uri, encode(text));
        this.changes.fire([uri]);
    }
}

describe("Workbench — saving a dirty provider tab over a change the provider reported", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;
    let provider: ChangingProvider;
    const uri = Uri.from({ scheme: "memfs", path: "/a.txt" });

    beforeEach(async () => {
        ws = createTempWorkspace({ prefix: "diode-provided-conflict-", files: { "a.txt": "base\n" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, size: new Size(100, 20) });
        provider = new ChangingProvider();
        await provider.put(uri, "base\n");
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

    async function editThenChangeElsewhereThenSave(target: Uri, changeElsewhere: () => Promise<void>) {
        await h.container.get(EditorServiceDIToken).openUri(target);
        h.workbench.focusEditor();
        h.testApp.sendKey("X");
        await changeElsewhere();
        h.testApp.sendKey("Escape");
        void h.commands.execute("workbench.action.files.save");
        await vi.waitFor(() => {
            expect(h.container.get(DialogServiceDIToken).getOpenConfirmDialog()).not.toBeNull();
        });
        expect(screen()).toContain("has been changed on disk");
    }

    it("a file asks before overwriting the change on disk (the behaviour the provider tab should match)", async () => {
        const path = ws.path("a.txt");
        await editThenChangeElsewhereThenSave(Uri.file(path), async () => {
            fs.writeFileSync(path, "changed elsewhere\n");
        });

        expect(fs.readFileSync(path, "utf-8")).toBe("changed elsewhere\n");
    });

    it("a provider tab asks before overwriting the provider's newer text instead of silently replacing it", async () => {
        await editThenChangeElsewhereThenSave(uri, async () => {
            await provider.put(uri, "changed elsewhere\n");
            await vi.waitFor(() => {
                expect(h.container.get(EditorServiceDIToken).getActiveEditor()?.hasDiskConflict).toBe(true);
            });
        });

        expect(decode(await provider.readFile(uri))).toBe("changed elsewhere\n");
    });
});
