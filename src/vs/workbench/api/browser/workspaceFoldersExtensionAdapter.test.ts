import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NULL_STATE_SERVICE } from "../../../platform/state/common/nullStateService.ts";
import type { INotificationMessage } from "../../services/notification/browser/notificationService.ts";
import { StatusBarService } from "../../services/statusbar/common/statusBarService.ts";

import { WorkspaceFoldersExtensionAdapter } from "./workspaceFoldersExtensionAdapter.ts";

function setup(updateFolders = vi.fn(() => Promise.resolve())) {
    const shown: INotificationMessage[] = [];
    const statusBar = new StatusBarService(NULL_STATE_SERVICE);
    const adapter = new WorkspaceFoldersExtensionAdapter(
        () => ({ updateFolders }),
        statusBar,
        {
            show: (message) => {
                shown.push(message);
                return { dispose: () => undefined } as never;
            },
        },
        (id) => (id === "golang.go" ? "Go" : undefined),
    );
    const update = (deleteCount: number, added: number, extensionId: string | null = "golang.go") =>
        adapter.update({
            extensionId,
            index: 1,
            deleteCount,
            foldersToAdd: Array.from({ length: added }, (_, i) => ({
                uri: `file:///ws/${String(i)}`,
                name: `n${String(i)}`,
            })),
        });
    const status = (): string[] => statusBar.entries().map((entry) => entry.text);
    return { update, updateFolders, shown, statusBar, status };
}

describe("WorkspaceFoldersExtensionAdapter", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("the request goes to the workspace editing service, no toast", async () => {
        const { update, updateFolders, shown } = setup();
        await update(2, 1);
        expect(updateFolders.mock.calls).toEqual([
            [1, 2, [{ uri: expect.objectContaining({ scheme: "file", path: "/ws/0" }) as unknown, name: "n0" }]],
        ]);
        expect(shown).toEqual([]);
    });

    it.each([
        [0, 1, "Extension 'Go' added 1 folder to the workspace"],
        [0, 2, "Extension 'Go' added 2 folders to the workspace"],
        [1, 0, "Extension 'Go' removed 1 folder from the workspace"],
        [3, 0, "Extension 'Go' removed 3 folders from the workspace"],
        [1, 1, "Extension 'Go' changed folders of the workspace"],
    ])("the status bar after %i deleted and %i added: %s", async (deleteCount, added, text) => {
        const { update, status } = setup();
        await update(deleteCount, added);
        expect(status()).toEqual([text]);
    });

    it("the message is the last on the left, stays for 10 seconds, and a newer one replaces it", async () => {
        const { update, statusBar, status } = setup();
        statusBar.addEntry({ id: "x", text: "x", alignment: "left", priority: -1000 });
        await update(0, 1);
        vi.advanceTimersByTime(9_000);
        expect(status()).toEqual(["x", "Extension 'Go' added 1 folder to the workspace"]);
        await update(1, 0);
        vi.advanceTimersByTime(9_999);
        expect(status()).toEqual(["x", "Extension 'Go' removed 1 folder from the workspace"]);
        // The user can hide it like any other entry.
        expect(statusBar.entries()[1]).toMatchObject({ id: "status.message", name: "Status Message" });
        vi.advanceTimersByTime(1);
        expect(status()).toEqual(["x"]);
    });

    it("a failure is an error toast on behalf of the extension; the update still settles", async () => {
        const { update, shown } = setup(vi.fn(() => Promise.reject(new Error("no space left"))));
        await update(0, 1);
        await update(0, 1, "pub.ext");
        await update(0, 1, null);
        expect(shown[0]).toEqual({
            severity: "error",
            message: "Extension 'Go' failed to update workspace folders: Error: no space left",
            modal: false,
            items: [],
        });
        expect(shown.slice(1).map((m) => m.message.split(" failed")[0])).toEqual([
            "Extension 'pub.ext'",
            "Extension 'unknown'",
        ]);
    });
});
