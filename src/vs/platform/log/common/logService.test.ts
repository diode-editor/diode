import { describe, expect, it, vi } from "vitest";

import type { ILogSink, LogEntry } from "./iLogService.ts";
import { LogLevel } from "./logLevel.ts";
import { LogService } from "./logService.ts";

function recordingSink(): ILogSink & { entries: LogEntry[] } {
    const entries: LogEntry[] = [];
    return {
        entries,
        append(entry): void {
            entries.push(entry);
        },
        dispose(): void {
            /* no-op */
        },
    };
}

describe("LogService — level filtering", () => {
    it("default level is trace (everything kept)", () => {
        const service = new LogService();
        const sink = recordingSink();
        service.addSink(sink);

        const logger = service.createLogger("test");
        logger.trace("trace msg");
        logger.debug("debug msg");
        logger.info("info msg");
        logger.error("error msg");

        expect(sink.entries.map((e) => e.message)).toEqual(["trace msg", "debug msg", "info msg", "error msg"]);
    });

    it("setLevel('*', Error) suppresses lower levels globally", () => {
        const service = new LogService();
        const sink = recordingSink();
        service.addSink(sink);
        service.setLevel("*", LogLevel.Error);

        const logger = service.createLogger("any.channel");
        logger.debug("debug");
        logger.warn("warn");
        logger.error("err");

        expect(sink.entries.map((e) => e.message)).toEqual(["err"]);
    });

    it("setLevel('off') for Off skips everything", () => {
        const service = new LogService();
        const sink = recordingSink();
        service.addSink(sink);
        service.setLevel("*", LogLevel.Off);

        const logger = service.createLogger("x");
        logger.error("err");

        expect(sink.entries).toHaveLength(0);
    });

    it("isEnabled(Off) is always false", () => {
        const service = new LogService();
        const logger = service.createLogger("x");
        expect(logger.isEnabled(LogLevel.Off)).toBe(false);
    });

    it("isEnabled reflects configured level", () => {
        const service = new LogService();
        service.setLevel("*", LogLevel.Warn);
        const logger = service.createLogger("x");
        expect(logger.isEnabled(LogLevel.Info)).toBe(false);
        expect(logger.isEnabled(LogLevel.Warn)).toBe(true);
        expect(logger.isEnabled(LogLevel.Error)).toBe(true);
    });
});

describe("LogService — channel hierarchy", () => {
    it("exact channel level wins over wildcard", () => {
        const service = new LogService();
        service.setLevel("*", LogLevel.Error);
        service.setLevel("noisy", LogLevel.Debug);

        expect(service.getLevel("noisy")).toBe(LogLevel.Debug);
        expect(service.getLevel("other")).toBe(LogLevel.Error);
    });

    it("parent segment level applies to sub-channels", () => {
        const service = new LogService();
        service.setLevel("*", LogLevel.Error);
        service.setLevel("extensions", LogLevel.Debug);

        expect(service.getLevel("extensions")).toBe(LogLevel.Debug);
        expect(service.getLevel("extensions.host")).toBe(LogLevel.Debug);
        expect(service.getLevel("extensions.host.stdout")).toBe(LogLevel.Debug);
    });

    it("nearest ancestor wins", () => {
        const service = new LogService();
        service.setLevel("a", LogLevel.Warn);
        service.setLevel("a.b", LogLevel.Debug);

        expect(service.getLevel("a")).toBe(LogLevel.Warn);
        expect(service.getLevel("a.b")).toBe(LogLevel.Debug);
        expect(service.getLevel("a.b.c")).toBe(LogLevel.Debug);
        expect(service.getLevel("a.x")).toBe(LogLevel.Warn);
    });

    it("setLevel after createLogger invalidates cached level", () => {
        const service = new LogService();
        const sink = recordingSink();
        service.addSink(sink);

        const logger = service.createLogger("x");
        logger.debug("first"); // default trace → passes
        service.setLevel("*", LogLevel.Error);
        logger.debug("second"); // now suppressed
        logger.error("third");

        expect(sink.entries.map((e) => e.message)).toEqual(["first", "third"]);
    });
});

describe("LogService — sinks", () => {
    it("fan-outs to all sinks", () => {
        const service = new LogService();
        const a = recordingSink();
        const b = recordingSink();
        service.addSink(a);
        service.addSink(b);

        service.createLogger("x").info("hi");

        expect(a.entries).toHaveLength(1);
        expect(b.entries).toHaveLength(1);
    });

    it("addSink returns disposable that detaches sink", () => {
        const service = new LogService();
        const sink = recordingSink();
        const sub = service.addSink(sink);

        service.createLogger("x").info("first");
        sub.dispose();
        service.createLogger("x").info("second");

        expect(sink.entries.map((e) => e.message)).toEqual(["first"]);
    });

    it("disposing the sink subscription twice is a no-op", () => {
        const service = new LogService();
        const sink = recordingSink();
        const sub = service.addSink(sink);

        sub.dispose();
        // Second dispose: sink already removed (indexOf < 0) — must not throw or
        // detach a different sink.
        expect(() => {
            sub.dispose();
        }).not.toThrow();

        service.createLogger("x").info("after");
        expect(sink.entries).toHaveLength(0);
    });

    it("a throwing sink does not break other sinks", () => {
        const service = new LogService();
        const bad: ILogSink = {
            append: () => {
                throw new Error("boom");
            },
            dispose: () => {},
        };
        const good = recordingSink();
        service.addSink(bad);
        service.addSink(good);

        service.createLogger("x").info("hi");

        expect(good.entries).toHaveLength(1);
    });
});

describe("LogService — onDidAppend", () => {
    it("notifies listeners with the entry", () => {
        const service = new LogService();
        const listener = vi.fn();
        service.onDidAppend(listener);

        service.createLogger("ch").warn("hello", 1, "two");

        expect(listener).toHaveBeenCalledOnce();
        const entry = listener.mock.calls[0][0] as LogEntry;
        expect(entry.channel).toBe("ch");
        expect(entry.level).toBe(LogLevel.Warn);
        expect(entry.message).toBe("hello");
        expect(entry.args).toEqual([1, "two"]);
        expect(typeof entry.timestamp).toBe("number");
    });

    it("disposable detaches listener", () => {
        const service = new LogService();
        const listener = vi.fn();
        const sub = service.onDidAppend(listener);

        service.createLogger("x").info("a");
        sub.dispose();
        service.createLogger("x").info("b");

        expect(listener).toHaveBeenCalledOnce();
    });

    it("listener throw is isolated", () => {
        const service = new LogService();
        service.onDidAppend(() => {
            throw new Error("boom");
        });
        const good = vi.fn();
        service.onDidAppend(good);

        service.createLogger("x").info("hi");

        expect(good).toHaveBeenCalledOnce();
    });
});

describe("LogService — entry shape", () => {
    it("emits args as passed", () => {
        const service = new LogService();
        const sink = recordingSink();
        service.addSink(sink);
        const logger = service.createLogger("ch");

        const err = new Error("oops");
        logger.error("failed", err, { extra: 1 });

        expect(sink.entries).toHaveLength(1);
        expect(sink.entries[0].args).toEqual([err, { extra: 1 }]);
    });

    it("timestamp is current time", () => {
        const service = new LogService();
        const sink = recordingSink();
        service.addSink(sink);
        const before = Date.now();
        service.createLogger("x").info("hi");
        const after = Date.now();
        expect(sink.entries[0].timestamp).toBeGreaterThanOrEqual(before);
        expect(sink.entries[0].timestamp).toBeLessThanOrEqual(after);
    });
});

describe("LogService — channel labels", () => {
    it("a channel without a label is not registered", () => {
        const service = new LogService();

        service.createLogger("anonymous");

        expect(service.getRegisteredChannels()).toEqual([]);
    });

    it("the first creator registers the label, a repeated call does not change it", () => {
        const service = new LogService();
        const seen: unknown[] = [];
        service.onDidRegisterChannel((descriptor) => seen.push(descriptor));

        service.createLogger("files.watcher", { label: "File Watcher" });
        service.createLogger("files.watcher", { label: "Another name" });
        service.createLogger("files.watcher");

        expect(service.getRegisteredChannels()).toEqual([{ id: "files.watcher", label: "File Watcher" }]);
        expect(seen).toEqual([{ id: "files.watcher", label: "File Watcher" }]);
    });

    it("order is registration order; unsubscribing works", () => {
        const service = new LogService();
        const seen: string[] = [];
        const subscription = service.onDidRegisterChannel((descriptor) => seen.push(descriptor.id));

        service.createLogger("b", { label: "B" });
        subscription.dispose();
        service.createLogger("a", { label: "A" });

        expect(service.getRegisteredChannels().map((d) => d.id)).toEqual(["b", "a"]);
        expect(seen).toEqual(["b"]);
    });
});

describe("LogService — window level (env.logLevel)", () => {
    it("is Info until a `*` rule is set, although channels default to Trace", () => {
        const service = new LogService();
        expect(service.getWindowLevel()).toBe(LogLevel.Info);
        expect(service.getLevel("any")).toBe(LogLevel.Trace);
        service.setLevel("*", LogLevel.Debug);
        expect(service.getWindowLevel()).toBe(LogLevel.Debug);
        expect(service.getLevel("any")).toBe(LogLevel.Debug);
    });

    it("a channel rule doesn't touch it", () => {
        const service = new LogService();
        const fired: LogLevel[] = [];
        service.onDidChangeWindowLevel((level) => fired.push(level));
        service.setLevel("extensions", LogLevel.Error);
        expect(service.getWindowLevel()).toBe(LogLevel.Info);
        expect(fired).toEqual([]);
    });

    it("fires the new level, already readable in the listener, only on an actual change", () => {
        const service = new LogService();
        const fired: [LogLevel, LogLevel][] = [];
        service.onDidChangeWindowLevel((level) => fired.push([level, service.getWindowLevel()]));
        // Info is the window default already: nothing changes.
        service.setLevel("*", LogLevel.Info);
        service.setLevel("*", LogLevel.Trace);
        service.setLevel("*", LogLevel.Trace);
        service.setLevel("*", LogLevel.Off);
        expect(fired).toEqual([
            [LogLevel.Trace, LogLevel.Trace],
            [LogLevel.Off, LogLevel.Off],
        ]);
    });
});

describe("LogService — a channel's own level", () => {
    it("the window level doesn't override it; the other channels change", () => {
        const service = new LogService();
        service.setLevel("a", LogLevel.Error);
        service.setLevel("*", LogLevel.Debug);
        expect(service.getLevel("a")).toBe(LogLevel.Error);
        expect(service.getLevel("b")).toBe(LogLevel.Debug);
        // Reached by the window, not set to it: still the channel's own.
        service.setLevel("*", LogLevel.Error);
        service.setLevel("*", LogLevel.Warn);
        expect(service.getLevel("a")).toBe(LogLevel.Error);
    });

    it("set to the window's level, the channel follows the window again, even with the default Trace or a parent's rule", () => {
        const service = new LogService();
        service.setLevel("a", LogLevel.Error);
        service.setLevel("a.b", LogLevel.Info);
        expect(service.getLevel("a.b")).toBe(LogLevel.Info);
        service.setLevel("*", LogLevel.Warn);
        expect(service.getLevel("a.b")).toBe(LogLevel.Warn);
        expect(service.getLevel("a.b.c")).toBe(LogLevel.Warn);
        expect(service.getLevel("a")).toBe(LogLevel.Error);
    });

    it("getChannelLevels lists the levels set for channels, without the window's; a follower has none", () => {
        const service = new LogService();
        service.setLevel("*", LogLevel.Warn);
        service.setLevel("a", LogLevel.Off);
        service.setLevel("b", LogLevel.Warn);
        expect(service.getChannelLevels()).toEqual([
            { channel: "a", level: LogLevel.Off },
            { channel: "b", level: undefined },
        ]);
    });

    it("onDidChangeChannelLevel fires for a channel, already readable in the listener, and not for the window", () => {
        const service = new LogService();
        const fired: unknown[] = [];
        service.onDidChangeChannelLevel(({ channel, level }) =>
            fired.push([channel, level, service.getLevel(channel)]),
        );
        service.setLevel("*", LogLevel.Debug);
        service.setLevel("a", LogLevel.Trace);
        expect(fired).toEqual([["a", LogLevel.Trace, LogLevel.Trace]]);
    });
});

describe("LogService — extension channels", () => {
    it("follow the window level, Info by default, and not the rules of their parents", () => {
        const service = new LogService();
        service.createLogger("extensions.x.log", { label: "X", extensionId: "Test.X" });
        expect(service.getRegisteredChannels()).toEqual([
            { id: "extensions.x.log", label: "X", extensionId: "Test.X" },
        ]);
        expect(service.getLevel("extensions.x.log")).toBe(LogLevel.Info);
        service.setLevel("extensions", LogLevel.Error);
        expect(service.getLevel("extensions.x.log")).toBe(LogLevel.Info);
        service.setLevel("*", LogLevel.Debug);
        expect(service.getLevel("extensions.x.log")).toBe(LogLevel.Debug);
    });

    it("a level set before the channel exists (`--log <channel>:<level>`) is its own", () => {
        const service = new LogService();
        service.setLevel("extensions.x.log", LogLevel.Trace);
        const sink = recordingSink();
        service.addSink(sink);
        service.createLogger("extensions.x.log", { label: "X", extensionId: "Test.X" }).trace("t");
        expect(sink.entries.map((e) => e.message)).toEqual(["t"]);
    });

    it("an extension's default level is for its channels without a level of their own, whatever the window's is", () => {
        const service = new LogService();
        service.setExtensionLevel("test.x", LogLevel.Trace);
        service.setLevel("x.followsWindow", LogLevel.Info);
        service.setLevel("x.own", LogLevel.Error);
        for (const id of ["x.log", "x.followsWindow", "x.own"]) {
            service.createLogger(id, { label: id, extensionId: "Test.X" });
        }
        service.createLogger("y.log", { label: "Y", extensionId: "test.y" });
        service.setLevel("*", LogLevel.Debug);
        expect(["x.log", "x.followsWindow", "x.own", "y.log"].map((id) => service.getLevel(id))).toEqual([
            LogLevel.Trace,
            LogLevel.Debug,
            LogLevel.Error,
            LogLevel.Debug,
        ]);
        expect(service.getExtensionLevels()).toEqual([{ extensionId: "test.x", level: LogLevel.Trace }]);
    });
});
