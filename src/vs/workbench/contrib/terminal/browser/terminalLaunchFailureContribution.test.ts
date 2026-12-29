import { describe, expect, it, vi } from "vitest";

import { flushMicrotasks } from "../../../../../TestUtils/timing.ts";
import { Emitter } from "../../../../base/common/event.ts";
import { NotificationService } from "../../../services/notification/browser/notificationService.ts";

import { TerminalLaunchFailureContribution } from "./terminalLaunchFailureContribution.ts";

function setup() {
    const failures = new Emitter<string>();
    const notifications = new NotificationService();
    const open = vi.fn();
    new TerminalLaunchFailureContribution({ onDidFailLaunch: failures.event }, notifications, { open });
    failures.fire("The terminal process failed to launch: x.");
    return { notifications, open };
}

describe("TerminalLaunchFailureContribution", () => {
    it("an error notification with the message; Open Help opens upstream's page", async () => {
        const { notifications, open } = setup();
        const shown = notifications.current();
        expect(shown).toMatchObject({
            severity: "error",
            message: "The terminal process failed to launch: x.",
            modal: false,
            items: ["Open Help"],
        });
        notifications.answer(shown?.id ?? -1, 0);
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledExactlyOnceWith("https://aka.ms/vscode-troubleshoot-terminal-launch");
        });
    });

    it("closed without a choice — nothing opens", async () => {
        const { notifications, open } = setup();
        notifications.dismiss(notifications.current()?.id ?? -1);
        await flushMicrotasks();
        expect(open).not.toHaveBeenCalled();
    });
});
