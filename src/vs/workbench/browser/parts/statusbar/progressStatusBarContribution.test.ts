import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CommandRegistry } from "../../../../platform/commands/common/commandRegistry.ts";
import { ProgressService } from "../../../../platform/progress/common/progressService.ts";
import { NULL_STATE_SERVICE } from "../../../../platform/state/common/nullStateService.ts";
import { StatusBarService } from "../../../services/statusbar/common/statusBarService.ts";

import { ProgressStatusBarContribution } from "./progressStatusBarContribution.ts";

describe("ProgressStatusBarContribution", () => {
    let progress: ProgressService;
    let statusBar: StatusBarService;
    let commands: CommandRegistry;
    let contribution: ProgressStatusBarContribution;

    beforeEach(() => {
        vi.useFakeTimers();
        progress = new ProgressService({ delayMs: 300, minVisibleMs: 500, intervalMs: 100 });
        statusBar = new StatusBarService(NULL_STATE_SERVICE);
        commands = new CommandRegistry();
        contribution = new ProgressStatusBarContribution(progress, statusBar, commands);
    });

    afterEach(() => {
        contribution.dispose();
        progress.dispose();
        vi.useRealTimers();
    });

    function texts(): string[] {
        return statusBar.entries().map((entry) => entry.text);
    }

    it("window progress appears as an entry with a spinner and is removed", async () => {
        let done!: () => void;
        const running = progress.withProgress(
            { location: "window", title: "Pushing…" },
            () =>
                new Promise<void>((resolve) => {
                    done = resolve;
                }),
        );
        expect(texts()).toEqual([]);

        vi.advanceTimersByTime(300);
        expect(texts()).toEqual(["⠋ Pushing…"]);
        // The entry is reused by id instead of a new one being added every frame.
        expect(statusBar.entries().map((entry) => entry.id)).toEqual(["status.progress"]);
        vi.advanceTimersByTime(100);
        expect(texts()).toEqual(["⠙ Pushing…"]);

        done();
        await running;
        vi.advanceTimersByTime(500);
        expect(texts()).toEqual([]);
    });

    it("a reported percent follows the title like extension progress, and goes away with it", () => {
        void progress.withProgress({ location: "window", title: "Installing redhat.java" }, (reporter) => {
            reporter.report({ percent: 47 });
            return new Promise<void>(() => {});
        });
        vi.advanceTimersByTime(300);
        expect(texts()).toEqual(["⠋ Installing redhat.java (47%)"]);
    });

    it("a percent reported away leaves the bare title", () => {
        void progress.withProgress({ location: "window", title: "Installing x" }, (reporter) => {
            reporter.report({ percent: 100 });
            reporter.report({ percent: undefined });
            return new Promise<void>(() => {});
        });
        vi.advanceTimersByTime(300);
        expect(texts()).toEqual(["⠋ Installing x"]);
    });

    it("the latest progress is shown, a click runs its command; without one it is not clickable", async () => {
        const run = vi.fn();
        commands.register("test.show", run);
        const options = { location: "window", title: "Building", command: "test.show" } as const;
        void progress.withProgress(options, () => new Promise<void>(() => {}));
        vi.advanceTimersByTime(300);
        const { promise, resolve } = Promise.withResolvers<undefined>();
        const fetching = progress.withProgress({ location: "window", title: "Fetching…" }, () => promise);
        vi.advanceTimersByTime(800);
        expect(texts()).toEqual([expect.stringContaining("Fetching…")]);
        expect(statusBar.entries()[0].onClick).toBeUndefined();

        resolve(undefined);
        await fetching;
        expect(texts()).toEqual([expect.stringContaining("Building")]);
        expect(run).not.toHaveBeenCalled();
        statusBar.entries()[0].onClick?.();
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("section progress leaves the status bar alone", () => {
        void progress.withProgress(
            { location: "view", viewId: "workbench.scm.changes", title: "Committing…" },
            () => new Promise<void>(() => {}),
        );
        vi.advanceTimersByTime(1000);
        expect(texts()).toEqual([]);
    });

    it("dispose removes the live entry", () => {
        void progress.withProgress({ location: "window", title: "Fetching…" }, () => new Promise<void>(() => {}));
        vi.advanceTimersByTime(300);
        expect(texts()).toHaveLength(1);

        contribution.dispose();
        expect(texts()).toEqual([]);
    });
});
