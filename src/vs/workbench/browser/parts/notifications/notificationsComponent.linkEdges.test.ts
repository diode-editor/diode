import { Point, Size } from "@tuidom/core/common/geometryPromitives";
import { TUIKeyboardEvent } from "@tuidom/core/dom/events/tuiKeyboardEvent";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { describe, expect, it, vi } from "vitest";

import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { NotificationService } from "../../../services/notification/browser/notificationService.ts";

import { NotificationsComponent } from "./notificationsComponent.ts";

function setup(width = 80, height = 24) {
    const notifications = new NotificationService();
    const opened: string[] = [];
    const component = new NotificationsComponent(notifications, new KeybindingRegistry(), new ContextKeyService(), {
        open: (href: string) => opened.push(href),
    });
    const body = new BodyElement();
    const app = TestApp.create(body, new Size(width, height));
    component.attachHost(body);
    const frame = (): string => {
        app.render();
        return app.backend.screenToString();
    };
    const clickAt = (x: number, y: number): void => {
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
    const find = (needle: string, offset = 0): [number, number] => {
        const rows = frame().split("\n");
        const y = rows.findIndex((row) => row.includes(needle));
        expect(y, `${needle} on screen:\n${rows.join("\n")}`).toBeGreaterThanOrEqual(0);
        const prefix = rows[y].slice(0, rows[y].indexOf(needle));
        // The CJK ideographs used below take two cells each.
        const cells = prefix.length + (prefix.match(/[\u3000-\u9fff]/g)?.length ?? 0);
        return [cells + offset, y];
    };
    const click = (needle: string, offset = 0): void => {
        const [x, y] = find(needle, offset);
        clickAt(x, y);
    };
    const press = (key: string, shiftKey = false): void => {
        app.focusedElement?.dispatchEvent(new TUIKeyboardEvent("keydown", { key, shiftKey }));
    };
    return { notifications, component, opened, frame, click, clickAt, find, press, app };
}

const info = (message: string, items: string[] = []) => ({ severity: "info" as const, message, modal: false, items });

describe("NotificationsComponent — link edges (#1373)", () => {
    it.each(["[a](foo)", "[a](ftp://x)", "go https://example.com now", "[a] (command:x)"])("%s stays raw", (m) => {
        const { notifications, frame } = setup();
        notifications.show(info(`Q ${m}`));
        expect(frame()).toContain(`Q ${m}`);
    });

    it("http and file links become labels", () => {
        const { notifications, frame, click, opened } = setup();
        notifications.show(info("A [h](http://x.org) B [f](file:///tmp/a.txt) C"));
        expect(frame()).toContain("A h B f C");
        click("f C");
        click("h B");
        expect(opened).toEqual(["file:///tmp/a.txt", "http://x.org"]);
    });

    it("click on adjacent text does nothing", () => {
        const { notifications, click, opened } = setup();
        notifications.show(info("Build done. [Show](command:x) now"));
        click("Build");
        click(" now", 0);
        click("done.", 5);
        expect(opened).toEqual([]);
    });

    it("two links adjacent without space are distinct targets", () => {
        const { notifications, frame, click, opened } = setup();
        notifications.show(info("[ab](command:x.a)[cd](command:x.c)"));
        expect(frame()).toContain("abcd");
        click("abcd", 1);
        click("abcd", 2);
        expect(opened).toEqual(["command:x.a", "command:x.c"]);
    });

    it("cyrillic and wide labels: cells map to the link", () => {
        const { notifications, frame, click, opened } = setup();
        notifications.show(info("前缀 [打开日志](command:x.wide) и [Настройки](command:x.cyr) конец"));
        expect(frame()).toContain("Настройки конец");
        click("Настройки", 8);
        click(" конец", 0);
        expect(opened).toEqual(["command:x.cyr"]);
    });

    it("wide label: click on every cell of the label opens", () => {
        const { notifications, frame, find, clickAt, opened } = setup();
        notifications.show(info("前缀 [打开日志](command:x.wide) end"));
        expect(frame()).toContain("前缀 打开日志 end");
        const [ex, y] = find(" end");
        // label occupies 8 cells before " end"
        for (let x = ex - 8; x < ex; x++) clickAt(x, y);
        clickAt(ex, y);
        expect(opened).toHaveLength(8);
    });

    it("a wrapped link: both rows open", () => {
        const { notifications, frame, click, opened } = setup();
        notifications.show(info("Some leading words before the [very long link label that wraps](command:x.w) tail"));
        const f = frame();
        expect(f).not.toContain("](");
        click("wraps");
        click("before the", 11);
        expect(opened).toEqual(["command:x.w", "command:x.w"]);
    });

    it("wrapping counts visible text", () => {
        const { notifications, frame } = setup();
        notifications.show(
            info("[Run 'App'](command:java.show.server.task.status): Resolving launch configuration..."),
        );
        expect(frame()).toContain("Run 'App': Resolving launch configuration...");
    });

    it("link in elided tail is not reachable by Tab", () => {
        const { notifications, component, frame, press, app } = setup();
        const long = Array.from({ length: 20 }, (_, i) => `word${i} filler text`).join(" ");
        notifications.show(info(`[first](command:x.1) ${long} [hidden](command:x.h)`, ["OK"]));
        expect(frame()).not.toContain("hidden");
        component.focusAsk();
        const seen = new Set<unknown>();
        for (let i = 0; i < 6; i++) {
            press("Tab");
            seen.add(app.focusedElement);
        }
        expect(seen.size).toBe(3); // first link + OK + ×
    });

    it("Enter on a link keeps the toast; the passive toast's timer is not extended", () => {
        vi.useFakeTimers();
        try {
            const { notifications, click, frame } = setup();
            notifications.show(info("Hi [go](command:x)"));
            const before = notifications.passive().length;
            vi.advanceTimersByTime(1000);
            click("go");
            expect(notifications.passive()).toHaveLength(before);
            vi.advanceTimersByTime(60_000);
            expect(frame()).not.toContain("Hi go");
        } finally {
            vi.useRealTimers();
        }
    });

    it("F6 → first button; Shift+Tab → last link; Enter opens; Escape closes unanswered", async () => {
        const { notifications, component, press, opened, app, frame } = setup();
        const h = notifications.show(info("Q [a](command:x.a) [b](command:x.b)", ["Yes", "No"]));
        frame();
        component.focusAsk();
        const yes = app.focusedElement;
        press("Tab", true);
        press("Enter");
        expect(opened).toEqual(["command:x.b"]);
        press("ArrowLeft");
        press("Enter");
        expect(opened).toEqual(["command:x.b", "command:x.b"]);
        press("Tab");
        expect(app.focusedElement).toBe(yes);
        press("Tab", true);
        press("Escape");
        expect(await h.answered).toBeUndefined();
        expect(frame()).not.toContain("Q a b");
    });

    it("focused link drawn in button colors on all rows", () => {
        const { notifications, component, press, app, find, frame } = setup();
        notifications.show(
            info("Some leading words before the [very long link label that wraps](command:x.w) tail", ["OK"]),
        );
        frame();
        const [x1, y1] = find("very");
        const [x2, y2] = find("wraps");
        const bg1 = app.backend.getBgAt(new Point(x1, y1));
        component.focusAsk();
        press("Tab", true);
        frame();
        expect(app.backend.getBgAt(new Point(x1, y1))).not.toBe(bg1);
        expect(app.backend.getBgAt(new Point(x2, y2))).toBe(app.backend.getBgAt(new Point(x1, y1)));
        expect(app.backend.getFgAt(new Point(x2, y2))).toBe(app.backend.getFgAt(new Point(x1, y1)));
    });

    it("duplicates compared by raw text", () => {
        const { notifications } = setup();
        notifications.show(info("[a](command:x.1)"));
        notifications.show(info("[a](command:x.2)"));
        expect(notifications.passive()).toHaveLength(2);
        notifications.show(info("[a](command:x.2)"));
        expect(notifications.passive()).toHaveLength(2);
    });

    it("narrow terminal: Tab reaches a link beyond the right edge", () => {
        const { notifications, component, press, opened, frame } = setup(30, 20);
        notifications.show(info("x ".repeat(18) + "[far](command:x.far)", ["OK"]));
        frame();
        component.focusAsk();
        press("Tab");
        press("Tab");
        press("Enter");
        expect(opened).toEqual(["command:x.far"]);
    });

    it("link is the whole message", () => {
        const { notifications, click, opened, frame } = setup();
        notifications.show(info("[Everything](command:x.e)"));
        expect(frame()).toContain("Everything");
        click("Everything", 9);
        expect(opened).toEqual(["command:x.e"]);
    });
});
