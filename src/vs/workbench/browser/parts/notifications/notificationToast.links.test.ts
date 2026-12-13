import { packRgb } from "@tuidom/core/common/colorUtils";
import { BoxConstraints, Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { TUIElement } from "@tuidom/core/dom/tuiElement";
import type { ButtonElement } from "@tuidom/elements/button/buttonElement";
import { SizedBoxElement } from "@tuidom/elements/layout/sizedBoxElement";
import { describe, expect, it, vi } from "vitest";

import { renderElement } from "../../../../../TestUtils/renderElement.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { computeThemeVars } from "../../../../platform/theme/browser/themeStyleVars.ts";
import { WorkbenchTheme } from "../../../../platform/theme/common/workbenchTheme.ts";
import type { IActiveNotification } from "../../../services/notification/browser/notificationService.ts";
import { darkPlusTheme } from "../../../services/themes/common/themes/darkPlus.ts";

import { NotificationMessageElement, TOAST_TEXT_WIDTH } from "./notificationMessageElement.ts";
import { NotificationToast, TOAST_HINT_FOCUSED } from "./notificationToast.ts";

const TOAST_WIDTH = TOAST_TEXT_WIDTH + 6;

function notification(patch: Partial<IActiveNotification> = {}): IActiveNotification {
    return { id: 1, severity: "info", message: "hello", modal: false, items: [], ...patch };
}

function mount(patch: Partial<IActiveNotification>) {
    const toast = new NotificationToast(notification(patch), "F6");
    const opened: string[] = [];
    const onSelect = vi.fn();
    const onClose = vi.fn();
    toast.onOpenLink = (href) => opened.push(href);
    toast.onSelect = onSelect;
    toast.onClose = onClose;
    const holder = new SizedBoxElement(TOAST_WIDTH);
    holder.setChild(toast.view);
    const app = TestApp.createWithContent(holder, new Size(70, 20));
    app.render();
    const message = (): NotificationMessageElement =>
        app.querySelector("NotificationMessageElement") as NotificationMessageElement;
    const buttons = app.querySelectorAll("ButtonElement") as ButtonElement[];
    const press = (key: string, shiftKey = false): void => {
        app.focusedElement?.dispatchEvent(new TUIKeyboardEvent("keydown", { key, shiftKey }));
    };
    return { toast, app, opened, onSelect, onClose, message, buttons, press };
}

const QUESTION = {
    message: "Build done. [Show log](command:probe.log?%5B%22a%22%2C1%5D) or [docs](https://example.com)",
    items: ["Retry"],
};

describe("NotificationToast — links in the message", () => {
    it("the frame shows the labels, not the markdown", () => {
        const { app } = mount(QUESTION);
        const screen = app.backend.screenToString();

        expect(screen).toContain("Build done. Show log or docs");
        expect(screen).not.toContain("](");
        expect(screen).not.toContain("[Show");
    });

    it("a link is drawn in `notificationLink.foreground`, and a theme customization recolors it", () => {
        const custom = packRgb(0x12, 0x34, 0x56);
        const theme = WorkbenchTheme.fromThemeFile({
            ...darkPlusTheme,
            colors: { ...darkPlusTheme.colors, "notificationLink.foreground": "#123456" },
        });
        const toast = new NotificationToast(notification({ message: "see [docs](https://example.com)" }), "F6");
        const holder = new SizedBoxElement(TOAST_WIDTH);
        holder.setChild(toast.view);
        const backend = renderElement(holder, TOAST_WIDTH, 10, {
            constraints: BoxConstraints.loose(new Size(TOAST_WIDTH, 10)),
            styleVars: computeThemeVars(theme),
        });
        const rows = backend.screenToString().split("\n");
        const y = rows.findIndex((row) => row.includes("see docs"));
        const x = rows[y].indexOf("docs");

        expect(backend.getFgAt(new Point(x, y))).toBe(custom);
        expect(backend.getFgAt(new Point(x - 2, y))).not.toBe(custom);
    });

    it("Tab goes around the links in reading order, then the buttons, then back to the first link", () => {
        const { toast, app, message, buttons, press } = mount(QUESTION);
        const [log, docs] = message().links;
        toast.focusDefault();
        expect(app.focusedElement).toBe(buttons[0]);

        const order: (TUIElement | null)[] = [];
        for (let i = 0; i < 4; i++) {
            press("Tab");
            order.push(app.focusedElement);
        }
        expect(order).toEqual([buttons[1], log, docs, buttons[0]]);

        press("Tab", true);
        expect(app.focusedElement).toBe(docs);
        press("Tab", true);
        press("Tab", true);
        expect(app.focusedElement).toBe(buttons[1]);
    });

    it.each(["Enter", " "])("%j on a link opens its href; the question stays unanswered and open", (key) => {
        const { app, opened, onSelect, onClose, message, press } = mount(QUESTION);
        message().links[0].focus();
        press(key);

        expect(opened).toEqual(["command:probe.log?%5B%22a%22%2C1%5D"]);
        expect(onSelect).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
        expect(app.focusedElement).toBe(message().links[0]);
    });

    it("the hint says how to choose while a link has the focus, and goes back when the focus leaves", () => {
        const { toast, message } = mount(QUESTION);
        message().links[1].focus();
        expect(toast.hintText()).toBe(TOAST_HINT_FOCUSED);

        message().links[1].blur();
        expect(toast.hintText()).toBe("F6 — reply");
    });

    it("a toast without a link handler takes Enter on a link and Tab across a passive toast's link without crashing", () => {
        const toast = new NotificationToast(notification({ message: "see [docs](https://example.com)" }), "F6");
        const holder = new SizedBoxElement(TOAST_WIDTH);
        holder.setChild(toast.view);
        const app = TestApp.createWithContent(holder, new Size(70, 20));
        const link = (app.querySelector("NotificationMessageElement") as NotificationMessageElement).links[0];

        expect(() => {
            link.focus();
            link.dispatchEvent(new TUIKeyboardEvent("keydown", { key: "Enter" }));
            link.blur();
        }).not.toThrow();
        // A passive toast has no hint to switch.
        expect(toast.hintText()).toBeNull();
    });

    it("Escape on a link closes the toast without an answer", () => {
        const { onSelect, onClose, message, press } = mount(QUESTION);
        message().links[0].focus();
        press("Escape");

        expect(onClose).toHaveBeenCalledTimes(1);
        expect(onSelect).not.toHaveBeenCalled();
    });
});

describe("NotificationToast — links in a progress message", () => {
    const progress = (message: string): Partial<IActiveNotification> => ({
        message,
        items: ["Cancel"],
        progress: { percent: undefined },
    });

    it("a new message re-parses the links; the focused link keeps the focus by its number", () => {
        const { toast, app, message } = mount(progress("[Run](command:x.run): [a](command:x.a)"));
        message().links[1].focus();

        toast.update(notification(progress("[Run](command:x.run): [b](command:x.b) [c](command:x.c)")));
        app.render();

        expect(app.backend.screenToString()).toContain("Run: b c");
        expect(app.focusedElement).toBe(message().links[1]);
        expect(toast.hintText()).toBe(TOAST_HINT_FOCUSED);
    });

    it("the first link keeps the focus through a new message too", () => {
        const { toast, app, message } = mount(progress("[Run](command:x.run): a"));
        message().links[0].focus();

        toast.update(notification(progress("[Run](command:x.run): b")));

        expect(app.focusedElement).toBe(message().links[0]);
    });

    it("without a link of that number after the update, the focus goes to the first button", () => {
        const { toast, app, message, buttons } = mount(progress("[Run](command:x.run): [a](command:x.a)"));
        message().links[1].focus();

        toast.update(notification(progress("[Run](command:x.run): done")));

        expect(app.focusedElement).toBe(buttons[0]);
    });

    it("a progress without Cancel loses its focused link to an update without links, and does not throw", () => {
        const { toast, app, message } = mount({ ...progress("[Run](command:x.run): a"), items: [] });
        message().links[0].focus();

        toast.update(notification({ ...progress("done"), items: [] }));

        expect(message().links).toEqual([]);
        expect(app.focusedElement).not.toBe(message());
    });

    it("a focused button keeps the focus through a new message", () => {
        const { toast, app, buttons } = mount(progress("[Run](command:x.run): a"));
        toast.focusDefault();

        toast.update(notification(progress("[Run](command:x.run): b")));

        expect(app.focusedElement).toBe(buttons[0]);
    });
});
