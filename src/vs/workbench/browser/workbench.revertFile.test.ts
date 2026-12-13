import * as fs from "node:fs";

import type { MenuItemEntry } from "@tuidom/elements/menu/popupMenuElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAppTestHarness, type IAppHarness } from "../../../TestUtils/AppTestHarness.ts";
import { createTempWorkspace, type ITempWorkspace } from "../../../TestUtils/TempWorkspace.ts";
import { Uri } from "../../base/common/uri.ts";
import { MenuId } from "../../platform/actions/common/menuId.ts";
import { MenuServiceDIToken } from "../../platform/actions/common/menuService.ts";
import { ILogServiceDIToken } from "../../platform/log/common/iLogServiceDIToken.ts";
import { DialogServiceDIToken } from "../services/dialogs/browser/dialogService.ts";
import { EditorGroupsServiceDIToken } from "../services/editor/common/editorGroupsService.ts";
import { EditorServiceDIToken } from "../services/editor/common/editorService.ts";
import { NotificationServiceDIToken } from "../services/notification/browser/notificationService.ts";

import { WorkbenchContextKeysDIToken } from "./workbenchContextKeys.ts";

const REVERT = "workbench.action.files.revert";
const REVERT_AND_CLOSE = "workbench.action.revertAndCloseActiveEditor";

/** vim `:e!` and `:q!`: upstream `workbench.action.files.revert` and `revertAndCloseActiveEditor`. */
describe("Workbench — Revert File and Revert and Close Editor", () => {
    let ws: ITempWorkspace;
    let h: IAppHarness;

    beforeEach(() => {
        ws = createTempWorkspace({ prefix: "diode-revert-", files: { "a.txt": "on disk", "b.txt": "beta" } });
        h = createAppTestHarness({ workspaceFolder: ws.dir, openFile: ws.path("a.txt"), focusEditor: true });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        h.dispose();
        ws.dispose();
    });

    const group = () => h.container.get(EditorGroupsServiceDIToken).activeGroup;
    const tabs = () =>
        group()
            .getPanes()
            .map((pane) => pane.label);
    const notifications = () =>
        h.container
            .get(NotificationServiceDIToken)
            .passive()
            .map((n) => n.message);
    const openDialog = () => h.container.get(DialogServiceDIToken).getOpenConfirmSaveDialog();

    function spyOnLoggedErrors(): unknown[][] {
        const errors: unknown[][] = [];
        const logs = h.container.get(ILogServiceDIToken);
        const createLogger = logs.createLogger.bind(logs);
        vi.spyOn(logs, "createLogger").mockImplementation((channel, options) => ({
            ...createLogger(channel, options),
            error: (...args: unknown[]) => {
                errors.push([channel, ...args]);
            },
        }));
        return errors;
    }

    function fileMenuEntry(label: string): MenuItemEntry {
        h.container.get(WorkbenchContextKeysDIToken).update();
        const entries = h.container.get(MenuServiceDIToken).getEntries(MenuId.MenubarFileMenu);
        return entries.find((entry): entry is MenuItemEntry => "label" in entry && entry.label === label)!;
    }

    it("Revert File drops the unsaved edits: the text is the file on disk, the tab is clean", () => {
        h.activeEditor().viewState.type("edit ");
        expect(h.activeEditor().isModified).toBe(true);

        h.commands.execute(REVERT);

        expect(h.activeEditor().getText()).toBe("on disk");
        expect(h.activeEditor().isModified).toBe(false);
        expect(openDialog()).toBeNull();
    });

    it("Revert File picks up a change made on disk", () => {
        fs.writeFileSync(ws.path("a.txt"), "changed outside");

        h.commands.execute(REVERT);

        expect(h.activeEditor().getText()).toBe("changed outside");
    });

    it("Revert File leaves an untitled buffer as it is", () => {
        h.commands.execute("workbench.action.files.newUntitledFile");
        h.activeEditor().viewState.type("draft");

        h.commands.execute(REVERT);

        expect(h.activeEditor().getText()).toBe("draft");
        expect(h.activeEditor().isModified).toBe(true);
        expect(notifications()).toEqual([]);
    });

    it("Revert File that cannot read the file reports it, the edits stay", () => {
        h.activeEditor().viewState.type("edit ");
        fs.rmSync(ws.path("a.txt"));
        fs.mkdirSync(ws.path("a.txt"));

        h.commands.execute(REVERT);

        expect(notifications()).toEqual([expect.stringMatching(/^Failed to revert 'a\.txt': .*EISDIR/)]);
        expect(h.activeEditor().getText()).toBe("edit on disk");
    });

    it("Revert File without an editor does nothing", () => {
        h.commands.execute("workbench.action.closeActiveEditor");

        expect(() => h.commands.execute(REVERT)).not.toThrow();
        expect(notifications()).toEqual([]);
    });

    it("File menu: Revert File is enabled on a file, disabled on an untitled buffer", () => {
        expect(fileMenuEntry("Revert File").disabled).toBe(false);

        h.commands.execute("workbench.action.files.newUntitledFile");
        expect(fileMenuEntry("Revert File").disabled).toBe(true);
    });

    it("File → Revert File reverts the active editor", () => {
        h.activeEditor().viewState.type("edit ");

        fileMenuEntry("Revert File").onSelect?.();

        expect(h.activeEditor().getText()).toBe("on disk");
    });

    it("the command palette lists both under the upstream titles", () => {
        expect(h.commands.getTitle(REVERT)).toBe("File: Revert File");
        expect(h.commands.getTitle(REVERT_AND_CLOSE)).toBe("View: Revert and Close Editor");
    });

    it("Revert and Close Editor closes a modified tab without asking, the file on disk stays", async () => {
        h.commands.execute("workbench.openFile", ws.path("b.txt"));
        h.activeEditor().viewState.type("edit ");

        await h.commands.execute(REVERT_AND_CLOSE);

        expect(openDialog()).toBeNull();
        expect(tabs()).toEqual(["a.txt"]);
        expect(fs.readFileSync(ws.path("b.txt"), "utf-8")).toBe("beta");
    });

    it("Revert and Close Editor reverts the document a split still shows", async () => {
        h.activeEditor().viewState.type("edit ");
        h.commands.execute("workbench.action.splitEditor");

        await h.commands.execute(REVERT_AND_CLOSE);

        expect(h.activeEditor().getText()).toBe("on disk");
        expect(h.activeEditor().isModified).toBe(false);
    });

    it("Revert and Close Editor closes a modified untitled buffer without asking, its text is gone", async () => {
        h.commands.execute("workbench.action.files.newUntitledFile");
        h.activeEditor().viewState.type("draft");

        await h.commands.execute(REVERT_AND_CLOSE);

        expect(openDialog()).toBeNull();
        expect(tabs()).toEqual(["a.txt"]);
    });

    it("Revert and Close Editor that cannot read the file logs it and still closes without asking", async () => {
        const errors = spyOnLoggedErrors();
        h.activeEditor().viewState.type("edit ");
        fs.rmSync(ws.path("a.txt"));
        fs.mkdirSync(ws.path("a.txt"));

        await h.commands.execute(REVERT_AND_CLOSE);

        expect(openDialog()).toBeNull();
        expect(tabs()).toEqual([]);
        expect(errors).toEqual([
            [
                "workbench.editor",
                "Revert failed",
                { path: ws.path("a.txt"), error: expect.stringContaining("EISDIR") as unknown },
            ],
        ]);
    });

    it("Revert and Close Editor closes a tab that is not text (Keyboard Shortcuts), nothing to revert there", async () => {
        const errors = spyOnLoggedErrors();
        h.commands.execute("workbench.action.openGlobalKeybindings");
        expect(tabs()).toHaveLength(2);

        await h.commands.execute(REVERT_AND_CLOSE);

        expect(tabs()).toEqual(["a.txt"]);
        expect(errors).toEqual([]);
    });

    it("Revert and Close Editor closes a read-only virtual document, which has no file to go back to", async () => {
        const editors = h.container.get(EditorServiceDIToken);
        editors.registerDocumentSource("demo", () => Promise.resolve("virtual"));
        await editors.openUri(Uri.parse("demo:/scratch"));
        expect(tabs()).toHaveLength(2);

        await h.commands.execute(REVERT_AND_CLOSE);

        expect(tabs()).toEqual(["a.txt"]);
    });

    it("Revert and Close Editor without an editor does nothing", () => {
        h.commands.execute("workbench.action.closeActiveEditor");

        expect(() => h.commands.execute(REVERT_AND_CLOSE)).not.toThrow();
    });
});
