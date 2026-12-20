import { describe, expect, it } from "vitest";
import type * as vscode from "vscode";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { formatLogArgs } from "./extHostOutputChannel.ts";
import { makeStubRpc } from "./testStubRpc.ts";
import { buildVscodeNamespace } from "./vscodeNamespace.ts";
import { LogLevel } from "./vscodeTypes.ts";

/** A real `vscode` namespace: the window level comes over the same `env.*` notifications the host sends. */
function makeVscode(logLevel: LogLevel = LogLevel.Info) {
    const stub = makeStubRpc();
    const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
    stub.fire("env.initialize", { machineId: "m", shell: "/bin/sh", appRoot: "/app", logLevel });
    const lines = (): { level: string; value: string }[] =>
        stub.notifies
            .filter((n) => n.method === "output.append")
            .map((n) => {
                const { level, value } = n.params as { level: string; value: string };
                return { level, value };
            });
    const setWindowLevel = (level: LogLevel): void => {
        stub.fire("env.didChangeLogLevel", { logLevel: level });
    };
    return { vscode: namespace, lines, setWindowLevel };
}

function cyclic(): Record<string, unknown> {
    const value: Record<string, unknown> = { a: 1 };
    value.self = value;
    return value;
}

describe("formatLogArgs — upstream `format`", () => {
    it("joins arguments by a space: objects as JSON, the rest by String", () => {
        expect(formatLogArgs(["a", { b: 1 }, 2, undefined, null, [1, "x"], true])).toBe(
            'a {"b":1} 2 undefined null [1,"x"] true',
        );
    });

    it("an error argument prints its message; verbose adds the stack", () => {
        const error = new Error("boom");
        expect(formatLogArgs(["failed:", error])).toBe("failed: boom");
        expect(formatLogArgs(["failed:", error], true)).toBe(`failed: boom: ${String(error.stack)}`);
    });

    it("an error without a message or a stack falls back to upstream's text", () => {
        const error = new Error("");
        error.stack = undefined;
        expect(formatLogArgs([error], true)).toBe(
            "An unknown error occurred. Please consult the log for more details.",
        );
    });

    it("a cyclic object does not throw", () => {
        expect(formatLogArgs(["c", cyclic()])).toBe("c [object Object]");
    });
});

describe("LogOutputChannel — lines as upstream", () => {
    it("[api:LogOutputChannel.info] extra arguments land in the line", () => {
        const { vscode, lines } = makeVscode();
        const channel = vscode.window.createOutputChannel("X", { log: true });

        channel.info("a", { b: 1 }, 2);
        channel.warn("w", [3]);

        expect(lines()).toEqual([
            { level: "info", value: 'a {"b":1} 2' },
            { level: "warn", value: "w [3]" },
        ]);
    });

    it("[api:LogOutputChannel.error] an Error prints its stack, then the arguments", () => {
        const { vscode, lines } = makeVscode();
        const channel = vscode.window.createOutputChannel("X", { log: true });
        const error = new Error("boom");

        channel.error(error, { at: 1 });
        channel.error("plain", new Error("inner"));

        expect(lines()).toEqual([
            { level: "error", value: `${String(error.stack)} {"at":1}` },
            { level: "error", value: "plain inner" },
        ]);
        expect(lines()[0].value).toMatch(/^Error: boom\n {4}at /);
    });

    it("[api:LogOutputChannel.error] an Error without a stack prints as String(error)", () => {
        const { vscode, lines } = makeVscode();
        const error = new TypeError("bad");
        error.stack = undefined;

        vscode.window.createOutputChannel("X", { log: true }).error(error);

        expect(lines()).toEqual([{ level: "error", value: "TypeError: bad" }]);
    });

    it("[api:LogOutputChannel.trace] trace is verbose: an Error argument carries its stack", () => {
        const { vscode, lines } = makeVscode(LogLevel.Trace);
        const error = new Error("deep");

        const channel = vscode.window.createOutputChannel("X", { log: true });
        channel.trace("t", error);
        channel.debug("d", error);

        expect(lines()).toEqual([
            { level: "trace", value: `t deep: ${String(error.stack)}` },
            { level: "debug", value: "d deep" },
        ]);
    });
});

describe("LogOutputChannel — the window level", () => {
    it("[api:LogOutputChannel.logLevel] lines below the window level are not sent", () => {
        const { vscode, lines } = makeVscode(LogLevel.Warning);
        const channel = vscode.window.createOutputChannel("X", { log: true });

        expect(channel.logLevel).toBe(LogLevel.Warning);
        channel.trace("t");
        channel.debug("d");
        channel.info("i");
        channel.warn("w");
        channel.error("e");

        expect(lines().map((l) => l.value)).toEqual(["w", "e"]);
    });

    it("[api:LogOutputChannel.logLevel] Off sends nothing, not even errors", () => {
        const { vscode, lines } = makeVscode(LogLevel.Off);
        const channel = vscode.window.createOutputChannel("X", { log: true });

        channel.error("e");
        channel.appendLine("a");

        expect(lines()).toEqual([]);
    });

    it("[api:LogOutputChannel.onDidChangeLogLevel] fires the new level after the getter changed; a repeat is silent", () => {
        const { vscode, lines, setWindowLevel } = makeVscode();
        const channel = vscode.window.createOutputChannel("X", { log: true });
        const seen: [vscode.LogLevel, vscode.LogLevel][] = [];
        channel.onDidChangeLogLevel((level) => seen.push([level, channel.logLevel]));

        channel.debug("hidden");
        setWindowLevel(LogLevel.Debug);
        setWindowLevel(LogLevel.Debug);
        channel.debug("shown");

        expect(seen).toEqual([[LogLevel.Debug, LogLevel.Debug]]);
        expect(channel.logLevel).toBe(LogLevel.Debug);
        expect(lines()).toEqual([{ level: "debug", value: "shown" }]);
    });

    it("[api:LogOutputChannel.onDidChangeLogLevel] dispose unsubscribes the channel", () => {
        const { vscode, setWindowLevel } = makeVscode();
        const channel = vscode.window.createOutputChannel("X", { log: true });
        const seen: vscode.LogLevel[] = [];
        channel.onDidChangeLogLevel((level) => seen.push(level));

        channel.dispose();
        setWindowLevel(LogLevel.Trace);

        expect(seen).toEqual([]);
    });

    it("append/appendLine obey the level on a `{ log: true }` channel and always write on a plain one", () => {
        const { vscode, lines } = makeVscode(LogLevel.Warning);
        const log = vscode.window.createOutputChannel("Log", { log: true });
        const plain = vscode.window.createOutputChannel("Plain");

        log.appendLine("log line");
        log.append("log part\n");
        plain.appendLine("plain line");
        plain.append("plain part\n");
        (plain as vscode.LogOutputChannel).info("plain info");

        expect(lines()).toEqual([
            { level: "info", value: "plain line" },
            { level: "info", value: "plain part" },
        ]);
    });

    it("append/appendLine on a `{ log: true }` channel write as info at the Info level", () => {
        const { vscode, lines } = makeVscode(LogLevel.Info);
        const log = vscode.window.createOutputChannel("Log", { log: true });

        log.appendLine("line");
        log.append("part\n");

        expect(lines()).toEqual([
            { level: "info", value: "line" },
            { level: "info", value: "part" },
        ]);
    });

    it("a channel with a language id is a plain one too", () => {
        const { vscode, lines } = makeVscode(LogLevel.Error);

        vscode.window.createOutputChannel("Lang", "json").appendLine("{}");

        expect(lines()).toEqual([{ level: "info", value: "{}" }]);
    });
});

describe("LogOutputChannel — tester edges", () => {
    it("an object whose JSON is undefined prints `undefined`, as upstream's concatenation", () => {
        const { vscode, lines } = makeVscode();
        const channel = vscode.window.createOutputChannel("X", { log: true });

        channel.info("tj", { toJSON: () => undefined });

        expect(lines()).toEqual([{ level: "info", value: "tj undefined" }]);
    });

    it("strings are not quoted; null, bigint and an object JSON cannot encode print as upstream", () => {
        const { vscode, lines } = makeVscode();
        const channel = vscode.window.createOutputChannel("X", { log: true });

        channel.info("a", "b c", null, 10n, { n: 1n });

        expect(lines()).toEqual([{ level: "info", value: "a b c null 10 [object Object]" }]);
    });

    it("a plain channel writes even at Off", () => {
        const { vscode, lines } = makeVscode(LogLevel.Off);

        vscode.window.createOutputChannel("Plain").appendLine("x");

        expect(lines()).toEqual([{ level: "info", value: "x" }]);
    });

    it("Info → Off → Trace: the channel follows every change; disposing one channel keeps another's event", () => {
        const { vscode, lines, setWindowLevel } = makeVscode();
        const a = vscode.window.createOutputChannel("A", { log: true });
        const b = vscode.window.createOutputChannel("B", { log: true });
        const seen: vscode.LogLevel[] = [];
        b.onDidChangeLogLevel((level) => seen.push(level));

        setWindowLevel(LogLevel.Off);
        b.error("dropped");
        a.dispose();
        setWindowLevel(LogLevel.Trace);
        b.trace("kept");

        expect(seen).toEqual([LogLevel.Off, LogLevel.Trace]);
        expect(b.logLevel).toBe(LogLevel.Trace);
        expect(lines()).toEqual([{ level: "trace", value: "kept" }]);
    });
});

/** Every `output.*` notification in order: the host applies them in the same order. */
function outputCalls(): {
    vscode: typeof vscode;
    calls: () => [string, Record<string, unknown>][];
} {
    const stub = makeStubRpc();
    const { namespace } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk());
    const calls = (): [string, Record<string, unknown>][] =>
        stub.notifies
            .filter((n) => n.method.startsWith("output."))
            .map((n) => [n.method, n.params as Record<string, unknown>]);
    return { vscode: namespace, calls };
}

describe("OutputChannel — clear, replace and hide as upstream", () => {
    it("[api:OutputChannel.clear] clear sends output.clear between the lines around it", () => {
        const { vscode, calls } = outputCalls();
        const channel = vscode.window.createOutputChannel("X");

        channel.appendLine("a");
        channel.clear();
        channel.appendLine("b");

        expect(calls().map(([method, params]) => [method, params.channel, params.value])).toEqual([
            ["output.append", "extensions.x", "a"],
            ["output.clear", "extensions.x", undefined],
            ["output.append", "extensions.x", "b"],
        ]);
    });

    it("[api:OutputChannel.clear] an unfinished append goes with the rest", () => {
        const { vscode, calls } = outputCalls();
        const channel = vscode.window.createOutputChannel("X");

        channel.append("half");
        channel.clear();
        channel.appendLine("next");

        expect(calls().map(([method, params]) => [method, params.value])).toEqual([
            ["output.clear", undefined],
            ["output.append", "next"],
        ]);
    });

    it("[api:OutputChannel.replace] replace clears, then sends every line of the value at once", () => {
        const { vscode, calls } = outputCalls();
        const channel = vscode.window.createOutputChannel("X");

        channel.append("pending");
        channel.replace("one\ntwo");
        channel.appendLine("after");

        expect(calls().map(([method, params]) => [method, params.value])).toEqual([
            ["output.clear", undefined],
            ["output.append", "one"],
            ["output.append", "two"],
            ["output.append", "after"],
        ]);
    });

    it("[api:OutputChannel.replace] a value without a newline shows without waiting for one", () => {
        const { vscode, calls } = outputCalls();
        vscode.window.createOutputChannel("X").replace("only");

        expect(calls().map(([method, params]) => [method, params.value])).toEqual([
            ["output.clear", undefined],
            ["output.append", "only"],
        ]);
    });

    it("[api:OutputChannel.hide] hide sends output.hide with the channel id", () => {
        const { vscode, calls } = outputCalls();
        vscode.window.createOutputChannel("X").hide();

        expect(calls()).toEqual([["output.hide", { channel: "extensions.x" }]]);
    });
});
