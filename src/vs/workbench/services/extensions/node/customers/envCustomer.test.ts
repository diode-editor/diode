import { existsSync } from "node:fs";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { flushMicrotasks } from "../../../../../../TestUtils/timing.ts";
import { getSystemShell } from "../../../../../base/node/shell.ts";
import { LogLevel } from "../../../../../platform/log/common/logLevel.ts";
import { LogService } from "../../../../../platform/log/common/logService.ts";
import { createInProcessChannelPair } from "../../../../api/common/inProcessChannelPair.ts";
import { RpcEndpoint } from "../../../../api/common/rpcEndpoint.ts";
import { RIPGREP_APP_ROOT_DIR } from "../../../search/node/loadRipgrep.ts";
import { loadAppRoot } from "../loadAppRoot.ts";

import { EnvCustomer, fallbackExtensionHostEnvironment, type IExtensionHostEnvironment } from "./envCustomer.ts";

const RG = process.platform === "win32" ? "rg.exe" : "rg";

function setup(environment: IExtensionHostEnvironment) {
    const customer = new EnvCustomer(undefined, undefined, environment);
    const [a, b] = createInProcessChannelPair();
    const peer = new RpcEndpoint(b);
    const log: unknown[] = [];
    const levelChanges: unknown[] = [];
    peer.handleNotification("env.initialize", (params) => log.push(params));
    peer.handleNotification("env.didChangeLogLevel", (params) => levelChanges.push(params));
    const attachTo = () => customer.attach({ rpc: new RpcEndpoint(a), logger: undefined });
    return { customer, log, levelChanges, attachTo };
}

function windowLevelEnvironment(logService: LogService): IExtensionHostEnvironment {
    return {
        machineId: () => "m-1",
        defaultShell: () => "/bin/sh",
        appRoot: () => "",
        logLevel: () => logService.getWindowLevel(),
        onDidChangeLogLevel: logService.onDidChangeWindowLevel,
        firstSessionDate: () => "",
    };
}

describe("EnvCustomer — env.initialize seed", () => {
    it("sends the machine id, shell and app root to a live spawn; without a spawn — silent", async () => {
        let shell = "/bin/zsh";
        const h = setup({
            ...fallbackExtensionHostEnvironment(),
            machineId: () => "m-1",
            defaultShell: () => shell,
            appRoot: () => "/cache/rg/1",
        });
        h.customer.pushInitialState();
        h.attachTo();
        h.customer.pushInitialState();
        // Each spawn gets the current shell: the value is read at seed time.
        shell = "/usr/bin/fish";
        h.customer.pushInitialState();
        await flushMicrotasks();
        // The session id and the first launch's date have their own tests below.
        const seeds = (h.log as Record<string, unknown>[]).map(({ sessionId, firstSessionDate, ...rest }) => {
            expect([typeof sessionId, typeof firstSessionDate]).toEqual(["string", "string"]);
            return rest;
        });
        expect(seeds).toStrictEqual([
            { machineId: "m-1", shell: "/bin/zsh", appRoot: "/cache/rg/1", logLevel: 3 },
            { machineId: "m-1", shell: "/usr/bin/fish", appRoot: "/cache/rg/1", logLevel: 3 },
        ]);
    });

    it("[api:env.sessionId] every spawn of one host gets the same session id; another host (a new diode launch) — another", async () => {
        const h = setup(fallbackExtensionHostEnvironment());
        // A restarted extension host is a new spawn of the same host: a new channel, a new seed.
        h.attachTo().dispose();
        h.customer.pushInitialState();
        h.attachTo();
        h.customer.pushInitialState();
        const other = setup(fallbackExtensionHostEnvironment());
        other.attachTo();
        other.customer.pushInitialState();
        await flushMicrotasks();
        const [first, second] = h.log.map((seed) => (seed as { sessionId: string }).sessionId);
        // Upstream's shape: a uuid followed by the launch time in ms.
        expect(first).toMatch(/^[0-9a-f-]{36}\d{13}$/u);
        expect(second).toBe(first);
        expect((other.log[0] as { sessionId: string }).sessionId).not.toBe(first);
    });

    it("[api:env.isNewAppInstall] sends the first launch's date as the environment gives it at seed time", async () => {
        let firstSessionDate = "Sun, 20 Dec 2026 10:00:00 GMT";
        const h = setup({ ...fallbackExtensionHostEnvironment(), firstSessionDate: () => firstSessionDate });
        h.attachTo();
        h.customer.pushInitialState();
        firstSessionDate = "Mon, 21 Dec 2026 10:00:00 GMT";
        h.customer.pushInitialState();
        await flushMicrotasks();
        expect(h.log.map((seed) => (seed as { firstSessionDate: string }).firstSessionDate)).toEqual([
            "Sun, 20 Dec 2026 10:00:00 GMT",
            "Mon, 21 Dec 2026 10:00:00 GMT",
        ]);
    });

    it("seeds the window log level current at spawn time, in the API's numbering", async () => {
        const logService = new LogService();
        const h = setup(windowLevelEnvironment(logService));
        h.attachTo();
        h.customer.pushInitialState();
        logService.setLevel("*", LogLevel.Debug);
        h.customer.pushInitialState();
        logService.setLevel("*", LogLevel.Error);
        h.customer.pushInitialState();
        await flushMicrotasks();
        expect(h.log.map((seed) => (seed as { logLevel: number }).logLevel)).toEqual([3, 2, 5]);
    });
});

describe("EnvCustomer — env.didChangeLogLevel", () => {
    it("a window level change goes to the live spawn; a channel rule and the same level — silent", async () => {
        const logService = new LogService();
        const h = setup(windowLevelEnvironment(logService));
        h.attachTo();
        logService.setLevel("*", LogLevel.Trace);
        logService.setLevel("*", LogLevel.Trace);
        logService.setLevel("extensions", LogLevel.Error);
        logService.setLevel("*", LogLevel.Off);
        logService.setLevel("*", LogLevel.Warn);
        await flushMicrotasks();
        expect(h.levelChanges).toEqual([{ logLevel: 1 }, { logLevel: 0 }, { logLevel: 4 }]);
    });

    it("a dead spawn stops hearing changes; each spawn subscribes on its own", async () => {
        const logService = new LogService();
        const h = setup(windowLevelEnvironment(logService));
        const first = h.attachTo();
        const second = h.attachTo();
        logService.setLevel("*", LogLevel.Debug);
        first.dispose();
        logService.setLevel("*", LogLevel.Trace);
        second.dispose();
        logService.setLevel("*", LogLevel.Off);
        await flushMicrotasks();
        expect(h.levelChanges).toEqual([{ logLevel: 2 }, { logLevel: 2 }, { logLevel: 1 }]);
    });
});

describe("fallbackExtensionHostEnvironment", () => {
    it("the machine id is computed once per host; the shell is the system one; appRoot holds rg", () => {
        const env = fallbackExtensionHostEnvironment();
        const id = env.machineId();
        expect(id).toMatch(/^([0-9a-f]{64}|[0-9a-f-]{36})$/);
        expect(env.machineId()).toBe(id);
        expect(env.defaultShell()).toBe(getSystemShell());
        expect(env.appRoot()).toBe(loadAppRoot());
        expect(existsSync(path.join(env.appRoot(), RIPGREP_APP_ROOT_DIR, RG))).toBe(true);
        expect(env.logLevel()).toBe(LogLevel.Info);
    });

    it("the first launch is this host's first seed: a parseable date that stays the same", () => {
        const env = fallbackExtensionHostEnvironment();
        const before = Date.now();
        const date = env.firstSessionDate();
        expect(Date.parse(date)).toBeGreaterThan(before - 1000);
        expect(env.firstSessionDate()).toBe(date);
    });
});
