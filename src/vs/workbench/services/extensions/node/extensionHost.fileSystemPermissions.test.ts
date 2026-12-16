import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { settle } from "../../../../../TestUtils/timing.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { FileOperationResult } from "../../../../platform/files/common/files.ts";

// #1409: a writable scheme's provider marks one file read-only by `FilePermission.Readonly` in its stat. The
// fixture's `memfs:/locked.txt` is seeded locked; `memfs.lock`/`memfs.unlock` flip it and fire `Changed`.

const FIXTURE = extensionFixture("diode.fsTabs", "providesFileSystemTabs.cjs");

describe("ExtensionHost — FilePermission.Readonly of a provider's file", () => {
    let harness: IExtensionHarness;

    beforeEach(async () => {
        harness = await createExtensionTestHarness({ extensions: [FIXTURE] });
        await harness.flushRpc(6);
        await harness.commandRegistry.execute("memfs.seed");
    });

    afterEach(async () => {
        await harness.dispose();
    });

    const run = <T>(id: string, ...args: unknown[]) => harness.commandRegistry.execute(id, ...args) as Promise<T>;
    const active = () => harness.group.getActiveEditor();

    it("the extension sees Readonly in workspace.fs.stat; the core gets it over the wire", async () => {
        await expect(run("fsTab.stat", "memfs:/locked.txt")).resolves.toEqual({ permissions: 1 });
        await expect(run("fsTab.stat", "memfs:/folder/a.txt")).resolves.toEqual({ permissions: "none" });

        expect((await harness.fileService.stat(Uri.parse("memfs:/locked.txt"))).readonly).toBe(true);
        expect((await harness.fileService.stat(Uri.parse("memfs:/folder/a.txt"))).readonly).toBe(false);
    });

    it("vscode.open of the locked file gives a read-only tab, its neighbour an editable one", async () => {
        await run("fsTab.open", "memfs:/locked.txt");
        const locked = active();
        locked?.typeText("X");

        expect(locked?.readOnly).toBe(true);
        expect(locked?.getText()).toBe("locked\n");

        await run("fsTab.open", "memfs:/folder/a.txt");
        expect(active()?.readOnly).toBe(false);
    });

    it("unlock and lock from the provider flip the tab; the session toggle survives a reload with the same permissions", async () => {
        await run("fsTab.open", "memfs:/locked.txt");
        const pane = active();

        await run("memfs.unlock", "/locked.txt");
        await vi.waitFor(() => {
            expect(pane?.readOnly).toBe(false);
        });
        await run("memfs.lock", "/locked.txt");
        await vi.waitFor(() => {
            expect(pane?.readOnly).toBe(true);
        });

        // What the session toggle does (the command itself is the workbench test's).
        if (pane) pane.readOnly = false;
        expect(pane?.readOnly).toBe(false);
        await run("memfs.lock", "/locked.txt");
        await settle(5);
        expect(pane?.readOnly).toBe(false);
    });

    it("a live document of the locked file refuses a WorkspaceEdit, and its save writes nothing and reports false", async () => {
        await expect(run("fsTab.openDocument", "memfs:/locked.txt")).resolves.toMatchObject({ ok: true });

        await expect(run("fsTab.insert", "memfs:/locked.txt", "X")).resolves.toBe(false);
        await expect(run("fsTab.save", "memfs:/locked.txt")).resolves.toBe(false);

        await expect(run("memfs.writes")).resolves.toEqual([]);
        await expect(run("fsTab.saveEvents")).resolves.toEqual([]);
        await expect(run("memfs.read", "/locked.txt")).resolves.toBe("locked\n");
    });

    it("unlocked by the session toggle, a save is refused by the core: PermissionDenied, the tab stays dirty, no write", async () => {
        await run("fsTab.open", "memfs:/locked.txt");
        const pane = active();
        // What the session toggle does (the command itself is the workbench test's).
        if (pane) pane.readOnly = false;
        pane?.typeText("X");

        await expect(pane?.save()).rejects.toMatchObject({
            result: FileOperationResult.PermissionDenied,
            message: "Unable to modify read-only file 'memfs:/locked.txt'",
        });
        expect(pane?.isModified).toBe(true);
        await expect(run("memfs.writes")).resolves.toEqual([]);
    });

    it("workspace.fs.writeFile from the extension still reaches the provider, as upstream's consumer", async () => {
        await run("fsTab.writeFs", "memfs:/locked.txt", "by fs\n");

        await expect(run("memfs.read", "/locked.txt")).resolves.toBe("by fs\n");
    });
});
