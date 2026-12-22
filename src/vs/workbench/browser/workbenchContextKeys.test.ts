import type { TUIFocusEvent } from "@tuidom/core/dom/events/tuiFocusEvent";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { FillerElement } from "@tuidom/elements/layout/fillerElement";
import { VFlexElement, vflexFixed } from "@tuidom/elements/layout/vFlexElement";
import { describe, expect, it, vi } from "vitest";

import { Emitter } from "../../base/common/event.ts";
import type { IContextKeyContributor } from "../../platform/contextkey/common/contextKeyContributor.ts";
import { ContextKeyService } from "../../platform/contextkey/common/contextKeyService.ts";
import type { ServiceAccessor, Token } from "../../platform/instantiation/common/diContainer.ts";
import { token } from "../../platform/instantiation/common/diContainer.ts";
import { WorkspaceContextService } from "../../platform/workspace/common/workspaceContextService.ts";
import type { IEditorGroupsService } from "../services/editor/common/editorGroupsService.ts";
import { FocusTracker } from "../services/focus/browser/focusTracker.ts";
import type { HistoryService } from "../services/history/browser/historyService.ts";
import type { KeybindingDispatcher } from "../services/keybinding/browser/keybindingDispatcher.ts";

import { WorkbenchContextKeys } from "./workbenchContextKeys.ts";

/** Edge cases unreachable from the Workbench integration tests: update() before attachView, the dispatcher hook. */
function makeHarness(contributors: IContextKeyContributor[] = []) {
    const contextKeys = new ContextKeyService();
    const workspace = new WorkspaceContextService();
    const contributorTokens = contributors.map((_, i) => token<IContextKeyContributor>(`Contributor${String(i)}`));
    const accessor = {
        get: (requested: Token<unknown>) =>
            contributors[contributorTokens.indexOf(requested as Token<IContextKeyContributor>)],
    } as unknown as ServiceAccessor;
    const focusTracker = new FocusTracker();
    const onDidChangeFocus = vi.fn();
    focusTracker.onDidChangeFocus(onDidChangeFocus);
    const cancelPendingChord = vi.fn();

    const dispatcher = {
        updateContextKeys: () => {},
        cancelPendingChord,
    };

    const onDidChangeGroupLocked = new Emitter<unknown>();
    const activeGroup = { editorCount: 0, isLocked: false };
    const groups = {
        groups: [],
        activeGroup,
        viewColumnOf: () => 1,
        onDidChangeGroupLocked: onDidChangeGroupLocked.event,
    } as unknown as IEditorGroupsService;
    const service = new WorkbenchContextKeys(
        contextKeys,
        groups,
        dispatcher as unknown as KeybindingDispatcher,
        { canGoBack: false, canGoForward: false } as unknown as HistoryService,
        focusTracker,
        accessor,
        contributorTokens,
        workspace,
    );

    return {
        service,
        workspace,
        contextKeys,
        onDidChangeFocus,
        cancelPendingChord,
        dispatcher,
        activeGroup,
        onDidChangeGroupLocked,
    };
}

describe("WorkbenchContextKeys", () => {
    it("update() before attachView treats the active element as null", () => {
        const h = makeHarness();
        h.service.update();

        expect(h.contextKeys.get("textInputFocus")).toBe(false);
        expect(h.contextKeys.get("inputWidgetFocus")).toBe(false);
        expect(h.contextKeys.get("listFocus")).toBe(false);
        expect(h.contextKeys.get("terminalFocus")).toBe(false);
        expect(h.contextKeys.get("editorAreaFocus")).toBe(false);
        // The name is a contract: manifests look the key up by it (`editorLangId == python`).
        expect(h.contextKeys.get("editorTextFocus")).toBe(false);
        expect(h.contextKeys.get("editorLangId")).toBe("");
    });

    it("reflects service state into context keys", () => {
        const h = makeHarness();
        h.service.update();

        expect(h.contextKeys.get("editorGroupHasEditors")).toBe(false);
        expect(h.contextKeys.get("editorTabsMultiple")).toBe(false);
    });

    it("workbenchState and workspaceFolderCount follow the workspace without waiting for a focus change", () => {
        const h = makeHarness();
        const keys = (): unknown[] => [h.contextKeys.get("workbenchState"), h.contextKeys.get("workspaceFolderCount")];
        expect(keys()).toEqual(["empty", 0]);
        expect(h.contextKeys.evaluate("workbenchState != 'empty'")).toBe(false);

        h.workspace.setWorkspaceFolder("/a");
        expect(keys()).toEqual(["folder", 1]);
        expect(h.contextKeys.evaluate("workbenchState != 'empty'")).toBe(true);

        const folders = [
            { path: "/a", name: "a" },
            { path: "/b", name: "b" },
        ];
        h.workspace.setWorkspaceFile("/w.code-workspace", { folders });
        expect(keys()).toEqual(["workspace", 2]);
        // The type extension manifests compare with.
        expect(h.contextKeys.evaluate("workspaceFolderCount == 2")).toBe(true);

        h.workspace.setWorkspaceFile("/w.code-workspace", { folders: [] });
        expect(keys()).toEqual(["workspace", 0]);

        h.service.dispose();
        h.workspace.setWorkspaceFolder("/a");
        expect(keys()).toEqual(["workspace", 0]);
    });

    it("isWorkspaceTrusted agrees with workspace.isTrusted: the untrusted welcome stays hidden", () => {
        const h = makeHarness();
        h.service.update();
        expect(h.contextKeys.evaluate("isWorkspaceTrusted")).toBe(true);
        expect(h.contextKeys.evaluate("!isWorkspaceTrusted")).toBe(false);
    });

    it("activeEditorGroupLocked follows a lock change without a focus change (auto-lock while opening)", () => {
        const h = makeHarness();
        h.service.update();
        expect(h.contextKeys.get("activeEditorGroupLocked")).toBe(false);

        h.activeGroup.isLocked = true;
        h.onDidChangeGroupLocked.fire(h.activeGroup);
        expect(h.contextKeys.get("activeEditorGroupLocked")).toBe(true);
    });

    it("closes the dispatcher hook: updateContextKeys refreshes the keys", () => {
        const h = makeHarness();
        expect(h.contextKeys.get("editorGroupHasEditors")).toBeUndefined();
        h.dispatcher.updateContextKeys();
        expect(h.contextKeys.get("editorGroupHasEditors")).toBe(false);
    });

    it("queries feature contributors in list order, with the context key service and the active element", () => {
        const calls: { name: string; keys: ContextKeyService; active: TUIElement | null }[] = [];
        const contributor = (name: string): IContextKeyContributor => ({
            updateContextKeys: (keys, active) => {
                calls.push({ name, keys, active });
            },
        });
        const h = makeHarness([contributor("first"), contributor("second")]);
        const focused = new FillerElement();
        h.service.attachView({ focusManager: { activeElement: focused } } as unknown as BodyElement);

        h.service.update();
        expect(calls).toEqual([
            { name: "first", keys: h.contextKeys, active: focused },
            { name: "second", keys: h.contextKeys, active: focused },
        ]);

        h.dispatcher.updateContextKeys();
        h.service.handleFocusChange({} as TUIFocusEvent);
        expect(calls).toHaveLength(6);
    });

    it("handleFocusChange cancels a pending chord, refreshes keys and fires FocusTracker with the active element", () => {
        const h = makeHarness();
        const focused = new FillerElement();
        h.service.attachView({ focusManager: { activeElement: focused } } as unknown as BodyElement);
        h.onDidChangeFocus.mockImplementation(() => {
            expect(h.contextKeys.get("textInputFocus")).toBe(false);
        });
        h.service.handleFocusChange({} as TUIFocusEvent);

        expect(h.cancelPendingChord).toHaveBeenCalledTimes(1);
        expect(h.onDidChangeFocus).toHaveBeenCalledExactlyOnceWith(focused);
    });
});
