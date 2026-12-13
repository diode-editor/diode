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

function setup() {
    const notifications = new NotificationService();
    const opened: string[] = [];
    const component = new NotificationsComponent(notifications, new KeybindingRegistry(), new ContextKeyService(), {
        open: (href: string) => opened.push(href),
    });
    const body = new BodyElement();
    // Stands in for the editor: where focus is before "Focus Message" and must return to after.
    const editor = new ButtonElement("editor");
    body.setContent(editor);
    const app = TestApp.create(body, new Size(80, 24));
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

describe("NotificationsComponent — Focus Message on a passive toast", () => {
    let w: ReturnType<typeof setup>;

    beforeEach(() => {
        vi.useFakeTimers();
        w = setup();
    });
    afterEach(() => {
        w.component.dispose();
        vi.useRealTimers();
    });

    it("focuses the first link of the newest toast; the frame shows it in focus colors, Enter opens it", () => {
        w.notifications.show(info("Old. [Old link](command:old)"));
        w.notifications.show(info("Done. [Open Settings](command:workbench.action.openSettings) or [Docs](https://x)"));
        const rows = w.frame().split("\n");
        const y = rows.findIndex((row) => row.includes("Open Settings"));
        const x = rows[y].indexOf("Open Settings");
        const before = w.app.backend.getBgAt(new Point(x, y));

        expect(w.component.focusAsk()).toBe(true);

        expect(w.focused()).toBe("link");
        w.frame();
        expect(w.app.backend.getBgAt(new Point(x, y))).not.toBe(before);
        expect(w.app.backend.getBgAt(new Point(rows[y].indexOf("Docs"), y))).toBe(before);
        w.press("Enter");
        expect(w.opened).toEqual(["command:workbench.action.openSettings"]);
        expect(w.notifications.passive()).toHaveLength(2);
    });

    it("a toast without links gets × focused", () => {
        w.notifications.show(info("plain"));

        expect(w.component.focusAsk()).toBe(true);
        expect(w.focused()).toBe(TOAST_CLOSE_LABEL);
    });

    it("Tab goes around the links, then ×, and never leaves the toast; Shift+Tab goes back", () => {
        w.notifications.show(info("[One](command:one) and [Two](command:two)"));
        w.notifications.show(info("newer, plain"));
        w.notifications.show(info("newest [Three](command:three) [Four](command:four)"));
        w.component.focusAsk();
        const first = w.app.focusedElement;

        w.press("Tab");
        expect(w.focused()).toBe("link");
        w.press("Tab");
        expect(w.focused()).toBe(TOAST_CLOSE_LABEL);
        w.press("Tab");
        expect(w.app.focusedElement).toBe(first);
        w.press("Tab", true);
        expect(w.focused()).toBe(TOAST_CLOSE_LABEL);
        w.press("Enter");
        expect(w.notifications.passive().map((n) => n.message)).toEqual([
            "[One](command:one) and [Two](command:two)",
            "newer, plain",
        ]);
    });

    it("with nothing focused at all a toast leaves on time", () => {
        w.notifications.show(info("plain"));
        w.editor.blur();

        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info);

        expect(w.notifications.passive()).toEqual([]);
    });

    it("focus put into a toast by hand, then F6: the toast's going leaves the focus nowhere, not on a gone element", () => {
        w.notifications.show(info("plain"));
        w.frame();
        const close = w.app
            .querySelectorAll("ButtonElement")
            .find((button) => button instanceof ButtonElement && button.getLabel() === TOAST_CLOSE_LABEL);
        close?.focus();

        expect(w.component.focusAsk()).toBe(true);
        w.press("Escape");

        expect(w.notifications.passive()).toEqual([]);
        expect(w.app.focusedElement).toBeNull();
    });

    it("focus put into a toast by hand (no F6) does not stay on it once Clear All removed it", () => {
        w.notifications.show(info("plain"));
        w.frame();
        const close = w.app
            .querySelectorAll("ButtonElement")
            .find((button) => button instanceof ButtonElement && button.getLabel() === TOAST_CLOSE_LABEL);
        close?.focus();

        w.notifications.clearAll();

        expect(w.app.focusedElement).toBeNull();
    });

    it("a newer toast arriving does not take the focus off the focused one", () => {
        w.notifications.show(info("focused"));
        w.component.focusAsk();
        const close = w.app.focusedElement;

        w.notifications.show(info("newer"));

        expect(w.frame()).toContain("newer");
        expect(w.app.focusedElement).toBe(close);
        w.press("Enter");
        expect(w.notifications.passive().map((n) => n.message)).toEqual(["newer"]);
    });

    it("a question wins over a passive toast, a progress with Cancel too", () => {
        w.notifications.show(info("plain"));
        w.notifications.showProgress({
            message: "Indexing",
            cancellable: true,
            onCancel: () => undefined,
            onHide: () => undefined,
        });
        w.notifications.show(info("newest"));

        w.component.focusAsk();
        expect(w.focused()).toBe("Cancel");

        w.notifications.show(info("ask?", { items: ["Yes"] }));
        w.component.focusAsk();
        expect(w.focused()).toBe("Yes");
    });

    it("a progress without Cancel and links is skipped for the next newest toast with a link or ×", () => {
        w.notifications.show(info("older"));
        w.notifications.showProgress({
            message: "Indexing",
            cancellable: false,
            onCancel: () => undefined,
            onHide: () => undefined,
        });

        expect(w.component.focusAsk()).toBe(true);
        expect(w.focused()).toBe(TOAST_CLOSE_LABEL);
        w.press("Enter");
        expect(w.notifications.passive().map((n) => n.message)).toEqual(["Indexing"]);
    });

    it("a progress without Cancel but with a link gets the link focused", () => {
        w.notifications.showProgress({
            message: "[Run 'App'](command:java.show): Resolving",
            cancellable: false,
            onCancel: () => undefined,
            onHide: () => undefined,
        });

        expect(w.component.focusAsk()).toBe(true);
        w.press("Tab");
        expect(w.focused()).toBe("link");
        w.press("Enter");
        expect(w.opened).toEqual(["command:java.show"]);
    });

    it("a queued toast is out of reach until it becomes visible", () => {
        for (const n of [1, 2, 3]) w.notifications.show(info(`visible ${String(n)}`, { severity: "error" }));
        w.notifications.show(info("queued [Link](command:queued)"));
        expect(w.frame()).toContain("+1 more");

        w.component.focusAsk();

        expect(w.focused()).toBe(TOAST_CLOSE_LABEL);
        w.press("Enter");
        expect(w.notifications.passive().map((n) => n.message)).toEqual([
            "visible 1",
            "visible 2",
            "queued [Link](command:queued)",
        ]);
    });

    it.each([
        [
            "Escape",
            () => {
                w.press("Escape");
            },
        ],
        [
            "×",
            () => {
                w.press("Enter");
            },
        ],
        [
            "Clear All",
            () => {
                w.notifications.clearAll();
            },
        ],
        ["a duplicate", () => w.notifications.show(info("plain"))],
    ])("the focused toast goes (%s): focus returns to where it was", (_, close) => {
        w.notifications.show(info("plain"));
        w.component.focusAsk();
        expect(w.focused()).toBe(TOAST_CLOSE_LABEL);

        close();

        expect(w.app.focusedElement).toBe(w.editor);
    });

    it("focus moved elsewhere stays there when the toast goes", () => {
        w.notifications.show(info("plain"));
        w.component.focusAsk();
        const other = new ButtonElement("other");
        w.app.root.setStatusBar(other);
        other.focus();

        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info);

        expect(w.frame()).not.toContain("plain");
        expect(w.app.focusedElement).toBe(other);
    });

    it("a focused toast outlives its term and goes a full term after the focus left", () => {
        w.notifications.show(info("Done. [Open Settings](command:workbench.action.openSettings)"));
        w.component.focusAsk();

        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info * 3);
        expect(w.frame()).toContain("Open Settings");

        w.editor.focus();
        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info - 1);
        expect(w.frame()).toContain("Open Settings");
        vi.advanceTimersByTime(1);
        expect(w.frame()).not.toContain("Open Settings");
    });

    it("a focused question is not answered by the timeout; after the focus leaves it is, a full term later", async () => {
        const answered = vi.fn();
        void w.notifications.show(info("ask?", { items: ["Yes"] })).answered.then(answered);
        w.component.focusAsk();

        await vi.advanceTimersByTimeAsync(NOTIFICATION_ASK_TIMEOUT_MS * 2);
        expect(answered).not.toHaveBeenCalled();
        expect(w.frame()).toContain("ask?");

        w.editor.focus();
        await vi.advanceTimersByTimeAsync(NOTIFICATION_ASK_TIMEOUT_MS);
        expect(answered).toHaveBeenCalledWith(undefined);
    });

    it("focus left in a toast F6 did not pick keeps that one, and only that one", () => {
        w.notifications.show(info("kept"));
        w.notifications.show(info("closed"));
        w.component.focusAsk();
        w.press("Enter");
        w.frame();
        // Focus went back to the editor; a click on the remaining toast's × would focus it.
        const close = w.app
            .querySelectorAll("ButtonElement")
            .find((button) => button instanceof ButtonElement && button.getLabel() === TOAST_CLOSE_LABEL);
        close?.focus();

        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info * 2);

        expect(w.notifications.passive().map((n) => n.message)).toEqual(["kept"]);
    });
});

describe("NotificationsComponent — the hold before a host is attached", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("a toast shown and expired before attachHost leaves on time: there is no focus to hold it", () => {
        vi.useFakeTimers();
        const notifications = new NotificationService();
        const component = new NotificationsComponent(notifications, new KeybindingRegistry(), new ContextKeyService(), {
            open: () => undefined,
        });
        notifications.show(info("early"));

        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info);

        expect(notifications.passive()).toEqual([]);
        component.dispose();
    });
});
