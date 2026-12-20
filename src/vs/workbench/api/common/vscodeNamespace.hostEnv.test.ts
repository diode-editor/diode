import { afterEach, describe, expect, it, vi } from "vitest";

import { createNodeExtHostDisk } from "../node/extHostDisk.ts";

import { makeStubRpc } from "./testStubRpc.ts";
import { buildVscodeNamespace } from "./vscodeNamespace.ts";
import { LogLevel } from "./vscodeTypes.ts";

describe("vscode.env — host constants (env.initialize)", () => {
    it("machineId, shell and appRoot come from the host seed", () => {
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        stub.fire("env.initialize", { machineId: "a1b2", shell: "/usr/bin/fish", appRoot: "/cache/diode/rg/x" });
        expect(env.machineId).toBe("a1b2");
        expect(env.shell).toBe("/usr/bin/fish");
        expect(env.appRoot).toBe("/cache/diode/rg/x");
    });

    it("before the seed they are empty strings, not undefined (the members are string by contract)", () => {
        const { env } = buildVscodeNamespace(makeStubRpc().rpc, createNodeExtHostDisk()).namespace;
        expect(env.machineId).toBe("");
        expect(env.shell).toBe("");
        expect(env.appRoot).toBe("");
    });

    it("garbage in the seed gives empty strings", () => {
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        stub.fire("env.initialize", { machineId: 42, shell: null, appRoot: { fsPath: "/x" } });
        expect(env.machineId).toBe("");
        expect(env.shell).toBe("");
        expect(env.appRoot).toBe("");
        stub.fire("env.initialize", "not-an-object");
        expect(env.machineId).toBe("");
    });

    it("onDidChangeShell is a valid event; there are no profiles and the seed does not fire it", () => {
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        const fired: string[] = [];
        const sub = env.onDidChangeShell((shell) => fired.push(shell));
        stub.fire("env.initialize", { machineId: "m", shell: "/bin/zsh" });
        expect(fired).toEqual([]);
        sub.dispose();
    });
});

describe("vscode.env — logLevel (env.initialize, env.didChangeLogLevel)", () => {
    it("before the seed — upstream's default Info; the seed sets it without an event", () => {
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        const fired: LogLevel[] = [];
        env.onDidChangeLogLevel((level) => fired.push(level));
        expect(env.logLevel).toBe(LogLevel.Info);
        stub.fire("env.initialize", { machineId: "m", shell: "/bin/sh", appRoot: "", logLevel: LogLevel.Debug });
        expect(env.logLevel).toBe(LogLevel.Debug);
        expect(fired).toEqual([]);
    });

    it("a change fires the new level with the getter already updated; the same level again — silence", () => {
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        stub.fire("env.initialize", { machineId: "m", shell: "/bin/sh", appRoot: "", logLevel: LogLevel.Info });
        const fired: [LogLevel, LogLevel][] = [];
        env.onDidChangeLogLevel((level) => fired.push([level, env.logLevel]));
        stub.fire("env.didChangeLogLevel", { logLevel: LogLevel.Info });
        stub.fire("env.didChangeLogLevel", { logLevel: LogLevel.Trace });
        stub.fire("env.didChangeLogLevel", { logLevel: LogLevel.Trace });
        stub.fire("env.didChangeLogLevel", { logLevel: LogLevel.Off });
        expect(fired).toEqual([
            [LogLevel.Trace, LogLevel.Trace],
            [LogLevel.Off, LogLevel.Off],
        ]);
        // The rest of the seed survives a level change.
        expect(env.shell).toBe("/bin/sh");
    });
});

describe("vscode.env — session and install (env.initialize)", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("[api:env.sessionId] comes from the host seed, so a restarted host with the same seed answers the same id", () => {
        const seed = { sessionId: "uuid-1734690000000" };
        const first = makeStubRpc();
        const before = buildVscodeNamespace(first.rpc, createNodeExtHostDisk()).namespace.env;
        first.fire("env.initialize", seed);
        const second = makeStubRpc();
        const after = buildVscodeNamespace(second.rpc, createNodeExtHostDisk()).namespace.env;
        second.fire("env.initialize", seed);
        expect(before.sessionId).toBe("uuid-1734690000000");
        expect(after.sessionId).toBe(before.sessionId);
    });

    it("[api:env.sessionId] before the seed and from garbage — an empty string", () => {
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        expect(env.sessionId).toBe("");
        stub.fire("env.initialize", { sessionId: 7 });
        expect(env.sessionId).toBe("");
    });

    it("[api:env.isNewAppInstall] true for less than a day since the first launch, false from a day on", () => {
        vi.useFakeTimers({ now: Date.UTC(2026, 11, 20, 12, 0, 0) });
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        stub.fire("env.initialize", { firstSessionDate: "Sat, 19 Dec 2026 12:00:01 GMT" });
        expect(env.isNewAppInstall).toBe(true);
        // Read at access time, as upstream's getter: the same host crosses the day boundary.
        vi.advanceTimersByTime(1000);
        expect(env.isNewAppInstall).toBe(false);
        stub.fire("env.initialize", { firstSessionDate: "Sun, 20 Dec 2026 12:00:00 GMT" });
        expect(env.isNewAppInstall).toBe(true);
    });

    it("[api:env.isNewAppInstall] an unreadable or missing date — false", () => {
        const stub = makeStubRpc();
        const { env } = buildVscodeNamespace(stub.rpc, createNodeExtHostDisk()).namespace;
        expect(env.isNewAppInstall).toBe(false);
        stub.fire("env.initialize", { firstSessionDate: "not a date" });
        expect(env.isNewAppInstall).toBe(false);
    });

    it("[api:env.isAppPortable] always false: diode has no portable mode", () => {
        const { env } = buildVscodeNamespace(makeStubRpc().rpc, createNodeExtHostDisk()).namespace;
        expect(env.isAppPortable).toBe(false);
    });

    it("env stays frozen: assigning the new members throws in strict code", () => {
        const { env } = buildVscodeNamespace(makeStubRpc().rpc, createNodeExtHostDisk()).namespace;
        expect(Object.isFrozen(env)).toBe(true);
        expect(() => {
            (env as { isAppPortable: boolean }).isAppPortable = true;
        }).toThrow(TypeError);
        expect(() => {
            (env as { sessionId: string }).sessionId = "x";
        }).toThrow(TypeError);
    });
});
