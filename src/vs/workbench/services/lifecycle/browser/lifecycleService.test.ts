import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { DialogService } from "../../dialogs/browser/dialogService.ts";
import { darkPlusTheme } from "../../themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../themes/common/themeService.ts";

import type { IShutdownDirtyItem } from "./lifecycleService.ts";
import { LifecycleService } from "./lifecycleService.ts";

function makeServices() {
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(80, 24));
    const dialogService = new DialogService();
    dialogService.attachHost(body);
    testApp.render();
    const lifecycle = new LifecycleService(dialogService);
    return { testApp, dialogService, lifecycle };
}

function dirtyItem(name: string, overrides: Partial<IShutdownDirtyItem> = {}): IShutdownDirtyItem {
    return {
        name,
        isStillDirty: () => true,
        save: vi.fn().mockResolvedValue(true),
        ...overrides,
    };
}

describe("LifecycleService", () => {
    it("without participants (or without dirty items) calls onQuit synchronously", async () => {
        const { lifecycle } = makeServices();
        const onQuit = vi.fn();

        const request = lifecycle.requestShutdown(onQuit);

        // Before the first await: a clean exit is not deferred to a microtask.
        expect(onQuit).toHaveBeenCalledOnce();
        await request;
    });

    it("a participant without dirty items shows no dialogs", async () => {
        const { dialogService, lifecycle } = makeServices();
        const onQuit = vi.fn();
        lifecycle.registerShutdownParticipant({ collectDirty: () => [] });

        await lifecycle.requestShutdown(onQuit);

        expect(dialogService.getOpenConfirmSaveDialog()).toBeNull();
        expect(onQuit).toHaveBeenCalledOnce();
    });

    it("Save saves the item and continues; the last answer leads to onQuit", async () => {
        const { dialogService, lifecycle } = makeServices();
        const onQuit = vi.fn();
        const first = dirtyItem("a.txt");
        const second = dirtyItem("b.txt");
        lifecycle.registerShutdownParticipant({ collectDirty: () => [first, second] });

        const request = lifecycle.requestShutdown(onQuit);

        dialogService.getOpenConfirmSaveDialog()!.onSave?.();
        await vi.waitFor(() => {
            expect(dialogService.getOpenConfirmSaveDialog()).not.toBeNull();
        });
        expect(first.save).toHaveBeenCalledOnce();
        expect(onQuit).not.toHaveBeenCalled();

        dialogService.getOpenConfirmSaveDialog()!.onDontSave?.();
        await request;

        expect(second.save).not.toHaveBeenCalled();
        expect(onQuit).toHaveBeenCalledOnce();
    });

    it("a Save that did not save aborts the exit: onQuit is not called, the others are not asked", async () => {
        const { dialogService, lifecycle } = makeServices();
        const onQuit = vi.fn();
        const second = dirtyItem("b.txt");
        lifecycle.registerShutdownParticipant({
            collectDirty: () => [dirtyItem("a.txt", { save: vi.fn().mockResolvedValue(false) }), second],
        });

        const request = lifecycle.requestShutdown(onQuit);
        dialogService.getOpenConfirmSaveDialog()!.onSave?.();
        await request;

        expect(onQuit).not.toHaveBeenCalled();
        expect(dialogService.getOpenConfirmSaveDialog()).toBeNull();
        expect(second.save).not.toHaveBeenCalled();
    });

    it("Cancel aborts the exit: onQuit is not called, the others are not asked", async () => {
        const { dialogService, lifecycle } = makeServices();
        const onQuit = vi.fn();
        const second = dirtyItem("b.txt");
        lifecycle.registerShutdownParticipant({ collectDirty: () => [dirtyItem("a.txt"), second] });

        const request = lifecycle.requestShutdown(onQuit);
        dialogService.getOpenConfirmSaveDialog()!.onCancel?.();
        await request;

        expect(onQuit).not.toHaveBeenCalled();
        expect(dialogService.getOpenConfirmSaveDialog()).toBeNull();
    });

    it("skips items that became stale while the user was answering", async () => {
        const { dialogService, lifecycle } = makeServices();
        const onQuit = vi.fn();
        let secondStillDirty = true;
        const second = dirtyItem("b.txt", { isStillDirty: () => secondStillDirty });
        lifecycle.registerShutdownParticipant({ collectDirty: () => [dirtyItem("a.txt"), second] });

        const request = lifecycle.requestShutdown(onQuit);
        // While the dialog for a.txt is open, b.txt stops being dirty (its tab was closed).
        secondStillDirty = false;
        dialogService.getOpenConfirmSaveDialog()!.onDontSave?.();
        await request;

        expect(second.save).not.toHaveBeenCalled();
        expect(onQuit).toHaveBeenCalledOnce();
    });

    it("asks participants one by one", async () => {
        const { dialogService, lifecycle } = makeServices();
        const onQuit = vi.fn();
        lifecycle.registerShutdownParticipant({ collectDirty: () => [dirtyItem("a.txt")] });
        lifecycle.registerShutdownParticipant({ collectDirty: () => [dirtyItem("b.txt")] });

        const request = lifecycle.requestShutdown(onQuit);

        dialogService.getOpenConfirmSaveDialog()!.onDontSave?.();
        await vi.waitFor(() => {
            expect(dialogService.getOpenConfirmSaveDialog()).not.toBeNull();
        });
        dialogService.getOpenConfirmSaveDialog()!.onDontSave?.();
        await request;

        expect(onQuit).toHaveBeenCalledOnce();
    });
});

describe("LifecycleService — vetoes", () => {
    it("a sync false keeps the shutdown synchronous; the veto hears the reason, quit by default", async () => {
        const { lifecycle } = makeServices();
        const onQuit = vi.fn();
        const veto = vi.fn(() => false);
        lifecycle.registerShutdownVeto(veto);

        const request = lifecycle.requestShutdown(onQuit);

        expect(onQuit).toHaveBeenCalledOnce();
        await request;
        await lifecycle.requestShutdown(onQuit, "reload");
        expect(veto.mock.calls).toEqual([["quit"], ["reload"]]);
    });

    it("a sync or async true keeps the window open; an async false lets it close", async () => {
        const { lifecycle } = makeServices();
        const onQuit = vi.fn();
        let answer: boolean | Promise<boolean> = true;
        lifecycle.registerShutdownVeto(() => answer);

        await lifecycle.requestShutdown(onQuit);
        answer = Promise.resolve(true);
        await lifecycle.requestShutdown(onQuit);
        expect(onQuit).not.toHaveBeenCalled();

        answer = Promise.resolve(false);
        await lifecycle.requestShutdown(onQuit);
        expect(onQuit).toHaveBeenCalledOnce();
    });

    it("a final veto is asked last, and only when no other one keeps the window open", async () => {
        const { lifecycle } = makeServices();
        const asked: string[] = [];
        let busy = true;
        const final = lifecycle.registerShutdownVeto(
            () => {
                asked.push("final");
                return false;
            },
            { final: true },
        );
        lifecycle.registerShutdownVeto(() => {
            asked.push("other");
            return busy;
        });

        await lifecycle.requestShutdown(vi.fn());
        expect(asked).toEqual(["other"]);
        busy = false;
        await lifecycle.requestShutdown(vi.fn());
        expect(asked).toEqual(["other", "other", "final"]);

        final.dispose();
        await lifecycle.requestShutdown(vi.fn());
        expect(asked.at(-1)).toBe("other");
    });

    it("is asked after the dirty items; a disposed veto is not asked", async () => {
        const { dialogService, lifecycle } = makeServices();
        const onQuit = vi.fn();
        const veto = vi.fn(() => true);
        const registration = lifecycle.registerShutdownVeto(veto);
        lifecycle.registerShutdownParticipant({ collectDirty: () => [dirtyItem("a.txt")] });

        const request = lifecycle.requestShutdown(onQuit);
        expect(veto).not.toHaveBeenCalled();
        dialogService.getOpenConfirmSaveDialog()!.onDontSave?.();
        await request;
        expect(veto).toHaveBeenCalledOnce();

        registration.dispose();
        const next = lifecycle.requestShutdown(onQuit);
        dialogService.getOpenConfirmSaveDialog()!.onDontSave?.();
        await next;
        expect(onQuit).toHaveBeenCalledOnce();
    });
});
