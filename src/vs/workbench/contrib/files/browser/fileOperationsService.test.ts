import * as os from "node:os";
import * as path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { diskFileService } from "../../../../../TestUtils/diskFileService.ts";
import { createTempWorkspace } from "../../../../../TestUtils/TempWorkspace.ts";
import { createTestConfigurationService } from "../../../../../TestUtils/testConfigurationService.ts";
import { Uri } from "../../../../base/common/uri.ts";
import { createTestEnvironment } from "../../../../diode/modules/testProfile.ts";
import { InMemoryFileClipboard } from "../../../../platform/clipboard/common/inMemoryFileClipboard.ts";
import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { KeybindingRegistry, parseKeybinding } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import type { UndoRedoService } from "../../../../platform/undoRedo/common/undoRedoService.ts";
import type { DialogService } from "../../../services/dialogs/browser/dialogService.ts";
import type { WorkspaceEditService } from "../../bulkEdit/browser/workspaceEditService.ts";

import type { ExplorerService } from "./explorerService.ts";
import { FileOperationsService } from "./fileOperationsService.ts";

/** The main flows are covered by integration tests (Workbench.FileCreate/FileRename/FileDelete/…). */
function makeService(
    explorer: Partial<ExplorerService>,
    lastActiveRoot?: string,
): { service: FileOperationsService; edits: unknown[] } {
    const edits: unknown[] = [];
    const workspaceEdits = {
        applyFileEdits: (list: unknown) => {
            edits.push(list);
            return null;
        },
    } as unknown as WorkspaceEditService;
    // Escape / a click outside — `input()` resolves to undefined.
    const cancelledPrompt = { input: () => Promise.resolve(undefined) };
    const service = new FileOperationsService(
        explorer as ExplorerService,
        workspaceEdits,
        {} as UndoRedoService,
        {} as DialogService,
        createTestConfigurationService(),
        new InMemoryFileClipboard(),
        new CommandRegistry(),
        cancelledPrompt,
        new KeybindingRegistry(),
        new ContextKeyService(),
        {
            getLastActiveWorkspaceRoot: () => (lastActiveRoot === undefined ? undefined : Uri.file(lastActiveRoot)),
        },
        diskFileService(),
        createTestEnvironment(),
    );
    return { service, edits };
}

describe("FileOperationsService.resolveInputPath", () => {
    it("`~` and `~/…` expand to the environment's home directory", () => {
        const { service } = makeService({});
        expect(service.resolveInputPath("~")).toBe(os.homedir());
        expect(service.resolveInputPath(" ~/notes.md ")).toBe(path.join(os.homedir(), "notes.md"));
        expect(service.resolveInputPath("   ")).toBeNull();
    });

    it("a relative path starts from the folder of the last active file, without folders from the cwd", () => {
        expect(makeService({}, "/ws/web").service.resolveInputPath("docs/a.md")).toBe(
            path.resolve("/ws/web/docs/a.md"),
        );
        expect(makeService({}).service.resolveInputPath("docs/a.md")).toBe(path.resolve("docs/a.md"));
    });
});

describe("FileOperationsService — cancelled prompt", () => {
    it("runCreate is a no-op when the prompt is cancelled", async () => {
        const ws = createTempWorkspace({ prefix: "diode-fileops-" });
        const { service, edits } = makeService({ getPasteTargetDir: () => ws.dir });

        await expect(service.runCreate("file")).resolves.toBeUndefined();
        expect(edits).toEqual([]);
        ws.dispose();
    });

    it("runRename is a no-op when the prompt is cancelled", async () => {
        const { service, edits } = makeService({ isRoot: () => false });

        await expect(service.runRename("/ws/old.txt")).resolves.toBeUndefined();
        expect(edits).toEqual([]);
    });
});

describe("FileOperationsService — undo hint in the move-to-trash dialog", () => {
    function trashHint(bind: string | null, isMac: boolean): unknown {
        const shown: { message?: unknown }[] = [];
        const keybindings = new KeybindingRegistry();
        if (bind !== null) keybindings.register(parseKeybinding(bind), "fileOperations.undo", "listFocus");
        const contextKeys = new ContextKeyService();
        contextKeys.set("isMac", isMac);
        contextKeys.set("macKeys", isMac ? 3 : 0);
        const service = new FileOperationsService(
            { isDirectory: () => false, isRoot: () => false } as unknown as ExplorerService,
            { willMoveToTrash: () => true } as unknown as WorkspaceEditService,
            {} as UndoRedoService,
            { showConfirmDialog: (options: { message?: unknown }) => shown.push(options) } as unknown as DialogService,
            createTestConfigurationService(),
            new InMemoryFileClipboard(),
            new CommandRegistry(),
            { input: () => Promise.resolve(undefined) },
            keybindings,
            contextKeys,
            { getLastActiveWorkspaceRoot: () => undefined },
            diskFileService(),
            createTestEnvironment(),
        );
        service.requestDelete(["/ws/a.txt"]);
        return shown[0].message;
    }

    it("label of the tree's active undo keybinding follows the keyboard OS (tree 'focused')", () => {
        expect(trashHint("mod+z", false)).toEqual([
            "Are you sure you want to delete 'a.txt'?",
            "You can restore this file using the Undo command (Ctrl+Z) or from the Trash.",
        ]);
        expect(trashHint("mod+z", true)).toEqual([
            "Are you sure you want to delete 'a.txt'?",
            "You can restore this file using the Undo command (⌘Z) or from the Trash.",
        ]);
    });

    it("without an undo keybinding — only the way through the trash", () => {
        expect(trashHint(null, false)).toEqual([
            "Are you sure you want to delete 'a.txt'?",
            "You can restore this file from the Trash.",
        ]);
    });
});

describe("FileOperationsService — what reaches the edit executor", () => {
    function recording(
        answer?: string,
        selection: readonly string[] = [],
    ): {
        service: FileOperationsService;
        calls: { edits: unknown; label: string }[];
        clipboard: InMemoryFileClipboard;
    } {
        const calls: { edits: unknown; label: string }[] = [];
        const clipboard = new InMemoryFileClipboard();
        const service = new FileOperationsService(
            {
                getPasteTargetDir: () => "/ws/target",
                isDirectory: () => false,
                isRoot: (p: string) => p === "/ws",
                getSelectedPaths: () => selection,
                refresh: () => Promise.resolve(),
                revealPath: () => Promise.resolve(true),
            } as unknown as ExplorerService,
            {
                willMoveToTrash: () => true,
                applyFileEdits: (edits: unknown, label: string) => {
                    calls.push({ edits, label });
                    return Promise.resolve(null);
                },
            } as unknown as WorkspaceEditService,
            {} as UndoRedoService,
            {} as DialogService,
            createTestConfigurationService({ "explorer.confirmDelete": false }),
            clipboard,
            new CommandRegistry(),
            { input: () => Promise.resolve(answer) },
            new KeybindingRegistry(),
            new ContextKeyService(),
            { getLastActiveWorkspaceRoot: () => undefined },
            diskFileService(),
            createTestEnvironment(),
        );
        return { service, calls, clipboard };
    }

    it("delete without confirmation — 'Delete' step", async () => {
        const { service, calls } = recording();
        service.requestDelete(["/ws/a.txt"]);
        await vi.waitFor(() => {
            expect(calls).toEqual([{ edits: [{ kind: "delete", from: "/ws/a.txt" }], label: "Delete" }]);
        });
    });

    it("a selection with the workspace folder deletes only the rest; the files under it aren't folded into it", async () => {
        const { service, calls } = recording();
        service.requestDelete(["/ws", "/ws/a.txt", "/ws/b.txt"]);
        await vi.waitFor(() => {
            expect(calls).toEqual([
                {
                    edits: [
                        { kind: "delete", from: "/ws/a.txt" },
                        { kind: "delete", from: "/ws/b.txt" },
                    ],
                    label: "Delete",
                },
            ]);
        });
    });

    it("deleting only the workspace folder does nothing", async () => {
        const { service, calls } = recording();
        service.requestDelete(["/ws"]);
        await Promise.resolve();
        expect(calls).toEqual([]);
    });

    it("renaming the workspace folder asks nothing and changes nothing", async () => {
        const { service, calls } = recording("renamed");
        await service.runRename("/ws");
        expect(calls).toEqual([]);
    });

    it("cut leaves the workspace folder out of the selection; the root alone puts nothing on the clipboard", () => {
        const withFile = recording(undefined, ["/ws", "/ws/a.txt"]);
        withFile.service.cutSelected();
        expect(withFile.clipboard.read()).toEqual({ paths: ["/ws/a.txt"], mode: "cut" });

        const rootOnly = recording(undefined, ["/ws"]);
        rootOnly.service.cutSelected();
        expect(rootOnly.clipboard.read()).toBeNull();
    });

    it("rename — 'Rename' step to the exact path", async () => {
        const { service, calls } = recording("b.txt");
        await service.runRename("/ws/a.txt");
        expect(calls).toEqual([
            { edits: [{ kind: "rename", from: "/ws/a.txt", to: path.resolve("/ws", "b.txt") }], label: "Rename" },
        ]);
    });

    it("rename to the same name (padded with spaces) adds no 'Rename' step", async () => {
        const { service, calls } = recording(" a.txt ");
        await service.runRename("/ws/a.txt");
        expect(calls).toEqual([]);
    });

    it("pasting cut entries — 'Move' step, the clipboard empties", async () => {
        const { service, calls, clipboard } = recording();
        clipboard.write(["/ws/a.txt"], "cut");
        await service.paste();
        expect(calls.map((call) => call.label)).toEqual(["Move"]);
        expect(clipboard.read()).toBeNull();
    });

    it("pasting copied entries — 'Paste' step, the clipboard stays", async () => {
        const { service, calls, clipboard } = recording();
        clipboard.write(["/ws/a.txt"], "copy");
        await service.paste();
        expect(calls.map((call) => call.label)).toEqual(["Paste"]);
        expect(clipboard.read()).toEqual({ paths: ["/ws/a.txt"], mode: "copy" });
    });
});
