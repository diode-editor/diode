import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    type INotificationMessage,
    NOTIFICATION_ASK_TIMEOUT_MS,
    NOTIFICATION_AUTO_HIDE_MS,
    NotificationService,
} from "./notificationService.ts";

function message(patch: Partial<INotificationMessage> = {}): INotificationMessage {
    return { severity: "info", message: "hello", modal: false, items: [], ...patch };
}

describe("NotificationService: a held notification (focus is in it)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("a held toast outlives its term; released, it goes a full term of its severity after the last expiry", () => {
        const service = new NotificationService();
        let holding = true;
        service.holdWhile(() => holding);
        service.show(message({ severity: "error" }));
        const term = NOTIFICATION_AUTO_HIDE_MS.error;

        vi.advanceTimersByTime(term * 2 + 1);
        expect(service.passive()).toHaveLength(1);

        holding = false;
        vi.advanceTimersByTime(term - 2);
        expect(service.passive()).toHaveLength(1);
        vi.advanceTimersByTime(1);
        expect(service.passive()).toEqual([]);
    });

    it("a disposed hold holds nothing", () => {
        const service = new NotificationService();
        service.holdWhile(() => true).dispose();
        service.show(message());

        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info);

        expect(service.passive()).toEqual([]);
    });

    it("only the held toast stays; the hold is asked by id", () => {
        const service = new NotificationService();
        const kept = service.show(message({ message: "kept" }));
        service.show(message({ message: "gone" }));
        service.holdWhile((id) => id === kept.id);

        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info);

        expect(service.passive().map((n) => n.message)).toEqual(["kept"]);
    });

    it("a held question gets no timeout answer; released, it does a full term later", async () => {
        const service = new NotificationService();
        let holding = true;
        service.holdWhile(() => holding);
        const answered = vi.fn();
        void service.show(message({ items: ["Yes"] })).answered.then(answered);

        await vi.advanceTimersByTimeAsync(NOTIFICATION_ASK_TIMEOUT_MS * 3);
        expect(answered).not.toHaveBeenCalled();
        expect(service.current()).not.toBeNull();

        holding = false;
        await vi.advanceTimersByTimeAsync(NOTIFICATION_ASK_TIMEOUT_MS - 1);
        expect(answered).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(answered).toHaveBeenCalledWith(undefined);
    });

    it("a dismissed held toast leaves no rearmed timer behind", () => {
        const service = new NotificationService();
        service.holdWhile(() => true);
        const { id } = service.show(message());
        vi.advanceTimersByTime(NOTIFICATION_AUTO_HIDE_MS.info);

        service.dismiss(id);

        expect(vi.getTimerCount()).toBe(0);
    });
});
