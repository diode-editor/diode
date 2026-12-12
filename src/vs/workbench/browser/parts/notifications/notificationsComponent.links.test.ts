import { Size } from "@tuidom/core/common/geometryPromitives";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { NotificationService } from "../../../services/notification/browser/notificationService.ts";

import { NotificationsComponent } from "./notificationsComponent.ts";

function setup(withOpener = true) {
    const notifications = new NotificationService();
    const opened: string[] = [];
    const component = new NotificationsComponent(
        notifications,
        new KeybindingRegistry(),
        new ContextKeyService(),
        undefined,
        withOpener ? { open: (href) => opened.push(href) } : null,
    );
    const body = new BodyElement();
    const app = TestApp.create(body, new Size(80, 24));
    component.attachHost(body);
    const frame = (): string => {
        app.render();
        return app.backend.screenToString();
    };
    /** Clicks the first cell of `needle` on the screen. */
    const click = (needle: string): void => {
        const rows = frame().split("\n");
        const y = rows.findIndex((row) => row.includes(needle));
        expect(y).toBeGreaterThanOrEqual(0);
        const x = rows[y].indexOf(needle);
        const token = (action: MouseToken["action"]): MouseToken => ({
            kind: "mouse",
            action,
            button: "left",
            x: x + 1,
            y: y + 1,
            shiftKey: false,
            altKey: false,
            ctrlKey: false,
            raw: "",
        });
        app.backend.simulateMouse(token("press"));
        app.backend.simulateMouse(token("release"));
    };
    return { notifications, component, opened, frame, click };
}

describe("NotificationsComponent — links in messages", () => {
    it("a click on a question's link opens it; the question stays open and unanswered", async () => {
        const { notifications, opened, frame, click } = setup();
        const handle = notifications.show({
            severity: "info",
            message: "Build done. [Show log](command:probe.log?%5B1%5D)",
            modal: false,
            items: ["Retry"],
        });
        const answered = vi.fn();
        void handle.answered.then(answered);

        click("Show log");
        await Promise.resolve();

        expect(opened).toEqual(["command:probe.log?%5B1%5D"]);
        expect(answered).not.toHaveBeenCalled();
        expect(notifications.current()?.id).toBe(handle.id);
        expect(frame()).toContain("Build done. Show log");
    });

    it("a click on a passive toast's link opens it and leaves the toast", () => {
        const { notifications, opened, click } = setup();
        notifications.show({ severity: "warn", message: "See [docs](https://example.com).", modal: false, items: [] });

        click("docs");

        expect(opened).toEqual(["https://example.com"]);
        expect(notifications.passive()).toHaveLength(1);
    });

    it("a click on a progress toast's link does not cancel it", () => {
        const { notifications, opened, click } = setup();
        const onCancel = vi.fn();
        notifications.showProgress({
            message: "[Run 'App'](command:java.show.server.task.status): Resolving",
            cancellable: true,
            onCancel,
            onHide: () => undefined,
        });

        click("Run 'App'");

        expect(opened).toEqual(["command:java.show.server.task.status"]);
        expect(onCancel).not.toHaveBeenCalled();
        expect(notifications.passive()).toHaveLength(1);
    });

    it("a modal message shows the markdown as written", () => {
        const { notifications, frame } = setup();
        notifications.show({
            severity: "info",
            message: "Read [docs](https://example.com)",
            modal: true,
            items: ["OK"],
        });

        expect(frame()).toContain("Read [docs](https://example.com)");
    });

    it("without an opener a click on a link does nothing and does not throw", () => {
        const { notifications, click } = setup(false);
        notifications.show({ severity: "info", message: "[go](command:x)", modal: false, items: [] });

        expect(() => {
            click("go");
        }).not.toThrow();
        expect(notifications.passive()).toHaveLength(1);
    });
});
