import { Size } from "@tuidom/core/common/geometryPromitives";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import { darkPlusTheme } from "../../themes/common/themes/darkPlus.ts";
import { ThemeService } from "../../themes/common/themeService.ts";

import { DialogService } from "./dialogService.ts";

function makeHost() {
    const body = new BodyElement();
    const testApp = TestApp.create(body, new Size(80, 24));
    const service = new DialogService();
    service.attachHost(body);
    testApp.render();
    return { body, testApp, service };
}

describe("DialogService — confirm save", () => {
    it("a question opens on screen, an answer closes it", async () => {
        const { testApp, service } = makeHost();

        const answer = service.confirmSave("a.txt");
        testApp.render();
        expect(testApp.querySelector("#confirmSaveDialog")).not.toBeNull();
        expect(testApp.backend.screenToString()).toContain("a.txt?");

        service.getOpenConfirmSaveDialog()!.onSave?.();
        testApp.render();
        expect(await answer).toBe("save");
        expect(service.getOpenConfirmSaveDialog()).toBeNull();
        expect(testApp.querySelector("#confirmSaveDialog")).toBeNull();
    });

    it("a new question replaces the open one", async () => {
        const { testApp, service } = makeHost();

        void service.confirmSave("first.txt");
        const answer = service.askToSave({ message: ["Save the second?"], detail: ["Or not."] });
        testApp.render();

        const screen = testApp.backend.screenToString();
        expect(screen).toContain("! Save the second?");
        expect(screen).not.toContain("first.txt?");
        service.getOpenConfirmSaveDialog()!.onDontSave?.();
        expect(await answer).toBe("dontSave");
    });

    it("confirmSave resolves with the user choice", async () => {
        const { service } = makeHost();

        const save = service.confirmSave("a.txt");
        service.getOpenConfirmSaveDialog()!.onSave?.();
        await expect(save).resolves.toBe("save");

        const dontSave = service.confirmSave("b.txt");
        service.getOpenConfirmSaveDialog()!.onDontSave?.();
        await expect(dontSave).resolves.toBe("dontSave");

        const cancel = service.confirmSave("c.txt");
        service.getOpenConfirmSaveDialog()!.onCancel?.();
        await expect(cancel).resolves.toBe("cancel");
    });
});

describe("DialogService — confirm", () => {
    it("onConfirm closes the dialog and calls the callback; the element leaves the tree", () => {
        const { testApp, service } = makeHost();
        const onConfirm = vi.fn();

        service.showConfirmDialog({ title: "Delete", message: "Sure?", confirmLabel: "Yes" }, { onConfirm });
        testApp.render();
        expect(testApp.querySelector("#confirmDialog")).not.toBeNull();

        service.getOpenConfirmDialog()!.onConfirm?.();
        testApp.render();

        expect(onConfirm).toHaveBeenCalledOnce();
        expect(service.getOpenConfirmDialog()).toBeNull();
        expect(testApp.querySelector("#confirmDialog")).toBeNull();
    });

    it("onCancel calls the optional callback, showing again replaces the dialog", () => {
        const { service } = makeHost();
        const onCancel = vi.fn();

        service.showConfirmDialog({ title: "A", message: "?", confirmLabel: "Yes" }, { onConfirm: vi.fn(), onCancel });
        const first = service.getOpenConfirmDialog();

        service.showConfirmDialog({ title: "B", message: "?", confirmLabel: "Yes" }, { onConfirm: vi.fn() });
        const second = service.getOpenConfirmDialog();

        expect(second).not.toBe(first);
        second!.onCancel?.();
        expect(onCancel).not.toHaveBeenCalled();
        expect(service.getOpenConfirmDialog()).toBeNull();
    });

    it("confirm resolves true on confirm and false on cancel", async () => {
        const { service } = makeHost();

        const confirmed = service.confirm({ title: "Discard", message: "Sure?", confirmLabel: "Discard" });
        service.getOpenConfirmDialog()!.onConfirm?.();
        await expect(confirmed).resolves.toBe(true);

        const cancelled = service.confirm({ title: "Discard", message: "Sure?", confirmLabel: "Discard" });
        service.getOpenConfirmDialog()!.onCancel?.();
        await expect(cancelled).resolves.toBe(false);
    });

    it("disposing the service does not break dialogs shown earlier", () => {
        const { service } = makeHost();
        void service.confirmSave("a.txt");

        expect(() => {
            service.dispose();
        }).not.toThrow();
    });
});

describe("DialogService — about", () => {
    it("shows, closes on onClose and reuses the component", () => {
        const { testApp, service } = makeHost();

        service.showAboutDialog();
        testApp.render();
        const dialog = service.getOpenAboutDialog();
        expect(dialog).not.toBeNull();
        expect(testApp.querySelector("#aboutDialog")).not.toBeNull();

        dialog!.onClose?.();
        expect(service.getOpenAboutDialog()).toBeNull();

        service.showAboutDialog();
        expect(service.getOpenAboutDialog()).toBe(dialog);
    });
});

describe("DialogService — before the first show", () => {
    it("open dialog getters return null on a fresh service", () => {
        const service = new DialogService();

        expect(service.getOpenConfirmSaveDialog()).toBeNull();
        expect(service.getOpenConfirmDialog()).toBeNull();
        expect(service.getOpenAboutDialog()).toBeNull();
    });
});

describe("DialogService — host", () => {
    it("throws a clear error if no host is attached", () => {
        const service = new DialogService();

        expect(() => {
            service.showAboutDialog();
        }).toThrow(/attachHost/);
    });
});
