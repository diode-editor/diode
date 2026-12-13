import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { ButtonElement } from "@tuidom/elements/button/buttonElement";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import {
    type INotificationMessage,
    NOTIFICATION_ASK_TIMEOUT_MS,
    NOTIFICATION_AUTO_HIDE_MS,
    NotificationService,
} from "../../../services/notification/browser/notificationService.ts";
import { LinkElement } from "../../linkElement.ts";

import { NotificationsComponent } from "./notificationsComponent.ts";
import { TOAST_CLOSE_LABEL } from "./notificationToast.ts";

function info(message: string, patch: Partial<INotificationMessage> = {}): INotificationMessage {
    return { severity: "info", message, modal: false, items: [], ...patch };
}

function setup(size = new Size(80, 24)) {
    const notifications = new NotificationService();
    const opened: string[] = [];
    const component = new NotificationsComponent(notifications, new KeybindingRegistry(), new ContextKeyService(), {
        open: (href: string) => opened.push(href),
    });
    const body = new BodyElement();
    // Stands in for the editor: where focus is before "Focus Message" and must return to after.
    const editor = new ButtonElement("editor");
    body.setContent(editor);
    const app = TestApp.create(body, size);
    component.attachHost(body);
    editor.focus();
    const frame = (): string => {
        app.render();
        return app.backend.screenToString();
    };
    const press = (key: string, shiftKey = false): void => {
        app.focusedElement?.dispatchEvent(new TUIKeyboardEvent("keydown", { key, shiftKey }));
    };
    /** What has the focus: a link by the text under it, a button by its label. */
    const focused = (): string => {
        const element = app.focusedElement;
        if (element instanceof ButtonElement) return element.getLabel();
        expect(element).toBeInstanceOf(LinkElement);
        return "link";
    };
    return { notifications, component, editor, app, opened, frame, press, focused };
}

describe("NotificationsComponent — Focus Message pressed again while a toast has the focus", () => {
    let w: ReturnType<typeof setup>;

    beforeEach(() => {
        vi.useFakeTimers();
        w = setup();
    });
    afterEach(() => {
        w.component.dispose();
        vi.useRealTimers();
    });

    it("F6 twice on the same toast, then Escape: focus returns to the editor, not nowhere", () => {
        w.notifications.show(info("Done. [Open Settings](command:workbench.action.openSettings)"));
        w.component.focusAsk();
        expect(w.focused()).toBe("link");

        w.component.focusAsk();
        w.press("Escape");

        expect(w.frame()).not.toContain("Open Settings");
        expect(w.app.focusedElement).toBe(w.editor);
    });

    it("F6 on a toast, a newer one arrives, F6 again, Escape: focus returns to the editor", () => {
        w.notifications.show(info("Ruff: formatted 3 files"));
        w.component.focusAsk();
        expect(w.focused()).toBe(TOAST_CLOSE_LABEL);

        w.notifications.show(info("Done. [Open Settings](command:workbench.action.openSettings)"));
        w.component.focusAsk();
        expect(w.focused()).toBe("link");
        w.press("Escape");

        expect(w.frame()).not.toContain("Open Settings");
        expect(w.frame()).toContain("Ruff: formatted 3 files");
        expect(w.app.focusedElement).toBe(w.editor);
    });
});

describe("NotificationsComponent — passive toast focus: severity terms, small terminals, nothing to focus", () => {
    let w: ReturnType<typeof setup> | undefined;

    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        w?.component.dispose();
        w = undefined;
        vi.useRealTimers();
    });

    it.each(["warn", "error"] as const)(
        "a focused %s toast outlives its term and goes a full term of its severity after the last expiry once the focus left",
        (severity) => {
            const t = (w = setup());
            t.notifications.show(info(`Lint ${severity} [Fix](command:fix)`, { severity }));
            expect(t.frame()).toContain(`Lint ${severity} Fix`);
            t.component.focusAsk();

            vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS[severity] * 2);
            expect(t.frame()).toContain(`Lint ${severity} Fix`);

            t.editor.focus();
            vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS[severity] - 1);
            expect(t.frame()).toContain(`Lint ${severity} Fix`);
            vi.advanceTimersByTime(1);
            expect(t.frame()).not.toContain(`Lint ${severity} Fix`);
        },
    );

    it("on a 40x8 terminal F6 still focuses the newest toast's link and Enter opens it", () => {
        const t = (w = setup(new Size(40, 8)));
        t.notifications.show(info("A rather long message that wraps a lot before [the link](command:far) at the end"));
        t.frame();

        expect(t.component.focusAsk()).toBe(true);
        expect(t.focused()).toBe("link");
        t.press("Enter");
        expect(t.opened).toEqual(["command:far"]);
    });

    it("F6 with only a progress without Cancel and links does nothing and leaves the focus in the editor", () => {
        const t = (w = setup());
        t.notifications.showProgress({
            message: "Indexing",
            cancellable: false,
            onCancel: () => undefined,
            onHide: () => undefined,
        });

        expect(t.component.focusAsk()).toBe(false);
        expect(t.app.focusedElement).toBe(t.editor);
    });
});
