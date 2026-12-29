import { Disposable } from "../../../../base/common/lifecycle.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { IWorkbenchContribution } from "../../../common/iWorkbenchContribution.ts";
import {
    type NotificationService,
    NotificationServiceDIToken,
} from "../../../services/notification/browser/notificationService.ts";
import { type OpenerService, OpenerServiceDIToken } from "../../../services/opener/browser/openerService.ts";

import { type TerminalService, TerminalServiceDIToken } from "./terminalService.ts";

export const TerminalLaunchFailureContributionDIToken =
    // Stryker disable next-line StringLiteral: token() returns a new Token and dependencies resolve by reference to it — the string inside is only a debug label
    token<TerminalLaunchFailureContribution>("TerminalLaunchFailureContribution");

/** Upstream `TerminalLaunchHelpAction`. */
const LAUNCH_HELP_URL = "https://aka.ms/vscode-troubleshoot-terminal-launch";

/** Upstream `TerminalInstance._onProcessExit`: the terminal is gone at once, so why it did not start is a notification. */
export class TerminalLaunchFailureContribution extends Disposable implements IWorkbenchContribution {
    public static dependencies = [TerminalServiceDIToken, NotificationServiceDIToken, OpenerServiceDIToken] as const;

    public constructor(
        terminals: Pick<TerminalService, "onDidFailLaunch">,
        notifications: NotificationService,
        opener: Pick<OpenerService, "open">,
    ) {
        super();
        this.register(
            terminals.onDidFailLaunch((message) => {
                const handle = notifications.show({ severity: "error", message, modal: false, items: ["Open Help"] });
                void handle.answered.then((choice) => {
                    if (choice === 0) opener.open(LAUNCH_HELP_URL);
                });
            }),
        );
    }
}
