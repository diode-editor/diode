import { Size } from "@tuidom/core/common/geometryPromitives";
import type { MouseToken } from "@tuidom/core/input/rawTerminalToken";
import { BodyElement } from "@tuidom/elements/body/bodyElement";
import { afterEach, describe, expect, it } from "vitest";

import {
    createExtensionTestHarness,
    extensionFixture,
    type IExtensionHarness,
} from "../../../../../TestUtils/ExtensionTestHarness.ts";
import { TestApp } from "../../../../../TestUtils/TestApp.ts";
import { waitUntil } from "../../../../../TestUtils/timing.ts";
import { ContextKeyService } from "../../../../platform/contextkey/common/contextKeyService.ts";
import { KeybindingRegistry } from "../../../../platform/keybinding/common/keybindingRegistry.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import { ExtensionProgressAdapter } from "../../../api/browser/extensionProgressAdapter.ts";
import { NotificationExtensionAdapter } from "../../../api/browser/notificationExtensionAdapter.ts";
import { ProgressStatusBarAdapter } from "../../../api/browser/progressStatusBarAdapter.ts";
import { NotificationsComponent } from "../../../browser/parts/notifications/notificationsComponent.ts";
import { NotificationService } from "../../notification/browser/notificationService.ts";
import { OpenerService } from "../../opener/browser/openerService.ts";
import { StatusBarService } from "../../statusbar/common/statusBarService.ts";
import { UserActivityService } from "../../userActivity/common/userActivityService.ts";

// The real subprocess: links in a message and in a progress toast run the extension's command, with arguments.
describe("ExtensionHost — links in notifications", () => {
    let harness: IExtensionHarness | undefined;

    afterEach(async () => {
        await harness?.dispose();
        harness = undefined;
    });

    async function setup() {
        const notifications = new NotificationService();
        const statusBar = new StatusBarService(NULL_STATE_SERVICE);
        harness = await createExtensionTestHarness({
            extensions: [extensionFixture("test.linkedMessages", "showsLinkedMessages.cjs")],
            notificationSink: new NotificationExtensionAdapter(notifications),
            progressSink: new ExtensionProgressAdapter(
                new ProgressStatusBarAdapter(statusBar),
                notifications,
                { start: () => undefined, end: () => undefined },
                new UserActivityService(),
            ),
        });
        const opener = new OpenerService(
            harness.commandRegistry,
            { open: () => Promise.resolve(false) },
            { openFile: () => undefined },
        );
        const component = new NotificationsComponent(
            notifications,
            new KeybindingRegistry(),
            new ContextKeyService(),
            undefined,
            opener,
        );
        const body = new BodyElement();
        const app = TestApp.create(body, new Size(80, 24));
        component.attachHost(body);
        const frame = (): string => {
            app.render();
            return app.backend.screenToString();
        };
        const ext = harness;
        const click = (needle: string): void => {
            const rows = frame().split("\n");
            const y = rows.findIndex((row) => row.includes(needle));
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
        /** The calls of `probe.linkRan` in the subprocess, once they reach `expected`. */
        const runsBecome = async (expected: unknown): Promise<void> => {
            const deadline = Date.now() + 10_000;
            let got: unknown;
            do {
                got = await ext.commandRegistry.execute("probe.linkRuns");
                if (JSON.stringify(got) === JSON.stringify(expected)) return;
                await new Promise((resolve) => setTimeout(resolve, 20));
            } while (Date.now() < deadline);
            expect(got).toEqual(expected);
        };
        return { ext, frame, click, runsBecome, notifications };
    }

    it("[api:window.showInformationMessage] a click on a link label runs the command with its JSON arguments", async () => {
        const { ext, frame, click, runsBecome, notifications } = await setup();

        await ext.commandRegistry.execute("probe.showLinked");
        await waitUntil("the toast", () => frame().includes("Build done. Show log"));
        expect(frame()).not.toContain("](command:");

        click("Show log");
        await runsBecome([["a", 1]]);
        // The question is still open: a link is not an answer.
        expect(notifications.current()?.message).toContain("Show log");
    });

    it("[api:window.withProgress] links in the progress title and message run their commands", async () => {
        const { ext, frame, click, runsBecome } = await setup();

        await ext.commandRegistry.execute("probe.startLinkedProgress");
        await waitUntil("the progress toast", () => frame().includes("Run: see log"));
        expect(frame()).not.toContain("](command:");

        click("Run:");
        click("log");
        await runsBecome([[], ["log"]]);

        await ext.commandRegistry.execute("probe.finishLinkedProgress");
    });
});
