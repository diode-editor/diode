import { stripCodicons } from "../../../base/common/codicons.ts";
import { DisposableMap } from "../../../base/common/lifecycle.ts";
import { parseLinkedText } from "../../../base/common/linkedText.ts";
import type {
    IProgressNotificationHandle,
    NotificationService,
} from "../../services/notification/browser/notificationService.ts";
import {
    type IUserActivityService,
    PROGRESS_ACTIVITY_HOLD,
} from "../../services/userActivity/common/userActivityService.ts";
import type { IProgressSink, IProgressStartOptions } from "../common/iExtensionWindowSinks.ts";

import type { ExtensionViewProgressAdapter } from "./extensionViewProgressAdapter.ts";
import { accumulatePercent } from "./progressStatusBarAdapter.ts";

/** Upstream `withNotificationProgress`: a toast that flashes up and away reads as noise. */
export const PROGRESS_NOTIFICATION_MIN_VISIBLE_MS = 800;

class NotificationProgress {
    public message: string | undefined;
    /** Accumulated 0–100; undefined until the first increment (upstream: infinite until then). */
    public percent: number | undefined;
    /** null once the user cancelled or hid it. */
    public toast: IProgressNotificationHandle | null = null;
    public minVisibleElapsed = false;
    /** The task finished while the toast was younger than the minimum. */
    public ended = false;

    public constructor(public readonly title: string) {}

    /** Upstream: `"{title}: {message}"`, or whichever of the two there is. */
    public text(): string {
        const parts = [this.title, this.message].filter((p): p is string => p !== undefined && p !== "");
        return stripCodicons(parts.join(": "));
    }
}

/** Upstream `parseLinkedText(…).toString()`: a toast's `[label](href)` links shown as their labels in the status bar. */
function plainText(text: string | undefined): string | undefined {
    return text === undefined ? undefined : parseLinkedText(text).toString();
}

/**
 * Routes `withProgress` by location, as upstream `ProgressService`: Notification is a progress toast,
 * Window the status bar entry, SourceControl and `{ viewId }` a view's header spinner. A toast the user
 * hid while the task runs goes on in the status bar; after Cancel the task runs on without UI.
 */
export class ExtensionProgressAdapter implements IProgressSink {
    private readonly notified = new Map<number, NotificationProgress>();
    private readonly activityHolds = new DisposableMap<number>();

    public constructor(
        private readonly window: IProgressSink,
        private readonly notifications: NotificationService,
        private readonly views: Pick<ExtensionViewProgressAdapter, "start" | "end">,
        private readonly userActivity: Pick<IUserActivityService, "markActive">,
    ) {}

    public start(handle: number, options: IProgressStartOptions, onCancel: () => void): void {
        this.activityHolds.set(handle, this.userActivity.markActive(PROGRESS_ACTIVITY_HOLD));
        const { location } = options;
        if (location === "window") {
            this.window.start(handle, options, onCancel);
            return;
        }
        if (location !== "notification") {
            this.views.start(handle, location, options.title);
            return;
        }
        const entry = new NotificationProgress(options.title);
        this.notified.set(handle, entry);
        entry.toast = this.notifications.showProgress({
            message: entry.text(),
            cancellable: options.cancellable,
            onCancel: () => {
                entry.toast = null;
                onCancel();
            },
            onHide: () => {
                entry.toast = null;
                if (entry.ended) return;
                this.window.start(handle, { ...options, title: parseLinkedText(options.title).toString() }, onCancel);
                this.window.report(handle, plainText(entry.message), entry.percent);
            },
        });
        setTimeout(() => {
            entry.minVisibleElapsed = true;
            if (entry.ended) entry.toast?.close();
        }, PROGRESS_NOTIFICATION_MIN_VISIBLE_MS);
    }

    public report(handle: number, message?: string, increment?: number): void {
        // A view handle falls through to the status bar sink, which doesn't know it: a view shows only the indicator.
        const entry = this.notified.get(handle);
        if (entry === undefined) {
            this.window.report(handle, message, increment);
            return;
        }
        if (message !== undefined) entry.message = message;
        if (increment !== undefined) entry.percent = accumulatePercent(entry.percent, increment);
        if (entry.toast === null) {
            this.window.report(handle, plainText(message), increment);
            return;
        }
        entry.toast.update({ message: entry.text(), percent: entry.percent });
    }

    /** Every sink ignores a handle it doesn't know, so the view sink is told unconditionally. */
    public end(handle: number): void {
        this.activityHolds.deleteAndDispose(handle);
        this.views.end(handle);
        const entry = this.notified.get(handle);
        if (entry === undefined) {
            this.window.end(handle);
            return;
        }
        this.notified.delete(handle);
        entry.ended = true;
        if (entry.toast === null) this.window.end(handle);
        else if (entry.minVisibleElapsed) entry.toast.close();
    }
}
