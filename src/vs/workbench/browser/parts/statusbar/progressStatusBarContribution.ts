import { Disposable } from "../../../../base/common/lifecycle.ts";
import { type CommandRegistry, CommandRegistryDIToken } from "../../../../platform/commands/common/commandRegistry.ts";
import { token } from "../../../../platform/instantiation/common/diContainer.ts";
import type { ProgressService } from "../../../../platform/progress/common/progressService.ts";
import { formatProgressPercent, ProgressServiceDIToken } from "../../../../platform/progress/common/progressService.ts";
import type { IWorkbenchContribution } from "../../../common/iWorkbenchContribution.ts";
import type { IStatusBarEntryHandle, StatusBarService } from "../../../services/statusbar/common/statusBarService.ts";
import { StatusBarServiceDIToken } from "../../../services/statusbar/common/statusBarService.ts";

export const ProgressStatusBarContributionDIToken =
    // Stryker disable next-line StringLiteral: token() returns a new Token and dependencies resolve by reference to it; the string is only a debug label
    token<ProgressStatusBarContribution>("ProgressStatusBarContribution");

/** Left of the chord hint, right of terminal-env — same as extension progress. */
const PROGRESS_PRIORITY = 60;

/**
 * Shows progress when the owning section's header isn't visible (e.g. a network push while the Explorer
 * is open). No `name`: a transient entry has no place in the visibility menu.
 */
export class ProgressStatusBarContribution extends Disposable implements IWorkbenchContribution {
    public static dependencies = [ProgressServiceDIToken, StatusBarServiceDIToken, CommandRegistryDIToken] as const;

    private handle: IStatusBarEntryHandle | null = null;

    public constructor(
        private readonly progress: ProgressService,
        private readonly statusBar: StatusBarService,
        private readonly commands: CommandRegistry,
    ) {
        super();
        this.register(
            progress.onDidChange(() => {
                this.sync();
            }),
        );
        this.register({
            dispose: () => {
                this.clear();
            },
        });
    }

    private sync(): void {
        const frame = this.progress.windowProgress();
        if (frame === null) {
            this.clear();
            return;
        }
        const text = `${frame.spinner} ${frame.title}${formatProgressPercent(frame.percent)}`;
        const { command } = frame;
        const onClick =
            command === undefined
                ? undefined
                : () => {
                      void this.commands.execute(command);
                  };
        if (this.handle === null) {
            this.handle = this.statusBar.addEntry({
                id: "status.progress",
                text,
                alignment: "left",
                priority: PROGRESS_PRIORITY,
                onClick,
            });
            return;
        }
        this.handle.update({ text, onClick });
    }

    private clear(): void {
        this.handle?.dispose();
        this.handle = null;
    }
}
