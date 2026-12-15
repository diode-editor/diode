import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    DeferredPromise,
    disposableTimeout,
    ResourceQueue,
    RunOnceScheduler,
    runWhenGlobalIdle,
    timeout,
} from "./async.ts";
import { setUnexpectedErrorHandler } from "./errors.ts";
import { setTimeout0 } from "./platform.ts";

describe("timeout and disposableTimeout", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("timeout resolves after the delay, not before", async () => {
        let done = false;
        void timeout(200).then(() => {
            done = true;
        });

        await vi.advanceTimersByTimeAsync(199);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toBe(true);
    });

    it("disposableTimeout runs the handler after the delay, or never once disposed", () => {
        const fired = vi.fn();
        disposableTimeout(fired, 100);
        const cancelled = vi.fn();
        disposableTimeout(cancelled, 100).dispose();
        const immediate = vi.fn();
        disposableTimeout(immediate);

        vi.advanceTimersByTime(0);
        expect(immediate).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(99);
        expect(fired).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(fired).toHaveBeenCalledTimes(1);
        expect(cancelled).not.toHaveBeenCalled();
    });
});

describe("RunOnceScheduler", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("runs the function once, the delay after the last schedule", () => {
        const runner = vi.fn();
        const scheduler = new RunOnceScheduler(runner, 100);

        scheduler.schedule();
        vi.advanceTimersByTime(60);
        scheduler.schedule(); // rescheduling restarts the countdown
        vi.advanceTimersByTime(60);
        expect(runner).not.toHaveBeenCalled();

        vi.advanceTimersByTime(40);
        expect(runner).toHaveBeenCalledOnce();

        vi.advanceTimersByTime(1000);
        expect(runner).toHaveBeenCalledOnce();
    });

    it("schedule(delay) uses its own delay instead of the constructor one", () => {
        const runner = vi.fn();
        const scheduler = new RunOnceScheduler(runner, 100);

        scheduler.schedule(0);
        vi.advanceTimersByTime(0);

        expect(runner).toHaveBeenCalledOnce();
    });

    it("isScheduled is set from schedule until the run or cancellation", () => {
        const scheduler = new RunOnceScheduler(() => {
            expect(scheduler.isScheduled()).toBe(false); // already cleared when it runs
        }, 10);
        expect(scheduler.isScheduled()).toBe(false);

        scheduler.schedule();
        expect(scheduler.isScheduled()).toBe(true);
        vi.advanceTimersByTime(10);
        expect(scheduler.isScheduled()).toBe(false);

        scheduler.schedule();
        scheduler.cancel();
        expect(scheduler.isScheduled()).toBe(false);
    });

    it("cancel drops the run; a repeated or idle cancel is harmless", () => {
        const runner = vi.fn();
        const scheduler = new RunOnceScheduler(runner, 10);
        scheduler.cancel();

        scheduler.schedule();
        scheduler.cancel();
        scheduler.cancel();
        vi.advanceTimersByTime(100);

        expect(runner).not.toHaveBeenCalled();
    });

    it("after dispose the function never runs — neither scheduled nor new", () => {
        const runner = vi.fn();
        const scheduler = new RunOnceScheduler(runner, 10);

        scheduler.schedule();
        scheduler.dispose();
        // dispose clears the timer too, not just releases the function.
        expect(scheduler.isScheduled()).toBe(false);
        vi.advanceTimersByTime(100);
        scheduler.schedule();
        vi.advanceTimersByTime(100);

        expect(runner).not.toHaveBeenCalled();
    });
});

describe("runWhenGlobalIdle", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("calls the callback in a macrotask with a one-frame budget (15 ms) that shrinks over time", () => {
        const remaining: number[] = [];
        runWhenGlobalIdle((idle) => {
            expect(idle.didTimeout).toBe(true);
            remaining.push(idle.timeRemaining());
            vi.setSystemTime(Date.now() + 10);
            remaining.push(idle.timeRemaining());
            vi.setSystemTime(Date.now() + 10);
            remaining.push(idle.timeRemaining());
        });
        expect(remaining).toEqual([]);

        vi.runAllTimers();
        expect(remaining).toEqual([15, 5, 0]);
    });

    it("dispose before the run — the callback is not called", () => {
        const callback = vi.fn();
        runWhenGlobalIdle(callback).dispose();
        vi.runAllTimers();
        expect(callback).not.toHaveBeenCalled();
    });
});

describe("setTimeout0", () => {
    it("a callback exception goes to onUnexpectedError instead of crashing the process", async () => {
        const errors: unknown[] = [];
        setUnexpectedErrorHandler((e) => errors.push(e));
        try {
            const boom = new Error("boom");
            setTimeout0(() => {
                throw boom;
            });
            await new Promise<void>((resolve) => setImmediate(resolve));
            expect(errors).toEqual([boom]);
        } finally {
            setUnexpectedErrorHandler((e) => {
                console.error(e);
            });
        }
    });

    it("queues the callback with setImmediate — after the current task and its microtasks", async () => {
        const order: string[] = [];
        setTimeout0(() => order.push("macrotask"));
        queueMicrotask(() => order.push("microtask"));
        order.push("sync");
        await new Promise<void>((resolve) => setImmediate(resolve));
        expect(order).toEqual(["sync", "microtask", "macrotask"]);
    });
});

describe("DeferredPromise", () => {
    it("resolves its promise from outside", async () => {
        const deferred = new DeferredPromise<number>();
        deferred.complete(1);
        deferred.complete(2);
        await expect(deferred.p).resolves.toBe(1);
    });
});

describe("ResourceQueue", () => {
    it("tasks of one key run one at a time in call order, a failure does not stop the next", async () => {
        const queue = new ResourceQueue();
        const log: string[] = [];
        const first = new DeferredPromise<void>();
        const a = queue.queueFor("k", async () => {
            log.push("a start");
            await first.p;
            log.push("a end");
            throw new Error("a failed");
        });
        const b = queue.queueFor("k", () => {
            log.push("b");
            return Promise.resolve("b result");
        });
        await Promise.resolve();
        expect(log).toEqual(["a start"]);

        first.complete();
        await expect(a).rejects.toThrow("a failed");
        await expect(b).resolves.toBe("b result");
        expect(log).toEqual(["a start", "a end", "b"]);
    });

    it("another key does not wait", async () => {
        const queue = new ResourceQueue();
        const never = new DeferredPromise<void>();
        void queue.queueFor("slow", () => never.p);
        await expect(queue.queueFor("fast", () => Promise.resolve(1))).resolves.toBe(1);
    });
});
