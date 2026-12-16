import { describe, expect, it, vi } from "vitest";

import { flushMicrotasks } from "../../../../TestUtils/timing.ts";
import { CancellationTokenNone, CancellationTokenSource } from "../../../base/common/cancellation.ts";
import type { QuickInputService, QuickPickOptions } from "../../browser/parts/quickinput/quickInputService.ts";
import type { QuickPickItem } from "../../common/quickPickItem.ts";
import { NotificationService } from "../../services/notification/browser/notificationService.ts";

import { AuthenticationUiAdapter } from "./authenticationUiAdapter.ts";

function fakeQuickInput() {
    let settle: ((item: QuickPickItem | undefined) => void) | undefined;
    const shown: QuickPickOptions[] = [];
    const quickInput = {
        quickPick: (options: QuickPickOptions) => {
            shown.push(options);
            return new Promise<QuickPickItem | undefined>((resolve) => {
                settle = resolve;
            });
        },
        cancel: vi.fn(() => {
            settle?.(undefined);
        }),
    };
    return {
        quickInput: quickInput as unknown as QuickInputService,
        cancel: quickInput.cancel,
        shown,
        accept: (index: number) => settle?.(shown[shown.length - 1].items[index]),
    };
}

function setup() {
    const notifications = new NotificationService();
    const picks = fakeQuickInput();
    const opener = { open: vi.fn(() => Promise.resolve(true)) };
    const ui = new AuthenticationUiAdapter(notifications, picks.quickInput, opener);
    return { notifications, picks, opener, ui };
}

describe("AuthenticationUiAdapter — the prompt, the pick and the link of the sign-in flow", () => {
    it("the prompt is a modal message; the last button is the Escape one; the answer is the button index", async () => {
        const { notifications, ui } = setup();
        const answer = ui.prompt(
            { severity: "warn", message: "m", detail: "d", buttons: ["Allow", "Cancel"] },
            CancellationTokenNone,
        );
        const shown = notifications.current();
        expect(shown).toMatchObject({
            severity: "warn",
            message: "m",
            detail: "d",
            modal: true,
            items: ["Allow", "Cancel"],
            closeAffordance: 1,
        });
        notifications.answer(shown?.id ?? -1, 0);
        await expect(answer).resolves.toBe(0);
    });

    it("an answered prompt lets go of the cancellation token", async () => {
        const { notifications, ui } = setup();
        const dispose = vi.fn();
        const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose }) };
        const answer = ui.prompt({ severity: "info", message: "m", buttons: ["Allow", "Cancel"] }, token as never);
        notifications.answer(notifications.current()?.id ?? -1, 1);
        await expect(answer).resolves.toBe(1);
        expect(dispose).toHaveBeenCalledOnce();
    });

    it("a prompt without detail carries none; a cancelled token dismisses it without an answer", async () => {
        const { notifications, ui } = setup();
        const source = new CancellationTokenSource();
        const answer = ui.prompt({ severity: "info", message: "m", buttons: ["Allow", "Cancel"] }, source.token);
        expect(notifications.current()).not.toHaveProperty("detail");
        source.cancel();
        await expect(answer).resolves.toBeUndefined();
        expect(notifications.current()).toBeNull();
    });

    it("the pick shows the labels and answers the index; Escape is undefined", async () => {
        const { picks, ui } = setup();
        const answer = ui.pick({ title: "t", placeholder: "p", items: ["a", "b"] }, CancellationTokenNone);
        expect(picks.shown).toEqual([{ title: "t", placeholder: "p", items: [{ label: "a" }, { label: "b" }] }]);
        picks.accept(1);
        await expect(answer).resolves.toBe(1);

        const escaped = ui.pick({ title: "t", placeholder: "p", items: ["a"] }, CancellationTokenNone);
        picks.cancel();
        await expect(escaped).resolves.toBeUndefined();
    });

    it("a cancelled token closes the open pick, but not after it settled", async () => {
        const { picks, ui } = setup();
        const source = new CancellationTokenSource();
        const answer = ui.pick({ title: "t", placeholder: "p", items: ["a"] }, source.token);
        source.cancel();
        await expect(answer).resolves.toBeUndefined();
        expect(picks.cancel).toHaveBeenCalledOnce();

        const later = new CancellationTokenSource();
        const done = ui.pick({ title: "t", placeholder: "p", items: ["a"] }, later.token);
        picks.accept(0);
        await done;
        await flushMicrotasks();
        later.cancel();
        expect(picks.cancel).toHaveBeenCalledOnce();
    });

    it("Learn more opens the link outside", () => {
        const { opener, ui } = setup();
        ui.openExternal("https://x.test/");
        expect(opener.open).toHaveBeenCalledExactlyOnceWith("https://x.test/");
    });
});
