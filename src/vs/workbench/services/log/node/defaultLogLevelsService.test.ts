import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LogLevel } from "../../../../platform/log/common/logLevel.ts";
import { LogService } from "../../../../platform/log/common/logService.ts";

import { DefaultLogLevelsService } from "./defaultLogLevelsService.ts";

let root: string;
let argvResource: string;

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "diode-default-levels-"));
    argvResource = path.join(root, "argv.json");
});

afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

function setup() {
    const logService = new LogService();
    for (const [id, extensionId] of [
        ["demo.a", "Demo.Ext"],
        ["demo.b", "demo.ext"],
        ["other", "other.ext"],
        ["core", undefined],
    ] as const) {
        logService.createLogger(id, { label: id, extensionId });
    }
    const service = new DefaultLogLevelsService({ argvResource }, logService);
    const saved = (): unknown =>
        (JSON.parse(fs.readFileSync(argvResource, "utf-8")) as Record<string, unknown>)["log-level"];
    return { logService, service, saved };
}

describe("DefaultLogLevelsService", () => {
    it("Info until something is saved; an extension without its own default has the window's", async () => {
        const { service, saved } = setup();
        expect([service.getDefaultLogLevel(), service.getDefaultLogLevel("Demo.Ext")]).toEqual([
            LogLevel.Info,
            LogLevel.Info,
        ]);
        await service.setDefaultLogLevel(LogLevel.Debug);
        expect(service.getDefaultLogLevel("Demo.Ext")).toBe(LogLevel.Debug);
        await service.setDefaultLogLevel(LogLevel.Trace, "Demo.Ext");
        await service.setDefaultLogLevel(LogLevel.Warn, "other.ext");
        await service.setDefaultLogLevel(LogLevel.Off, "DEMO.ext");
        expect(saved()).toEqual(["debug", "demo.ext=off", "other.ext=warn"]);
        expect(service.getDefaultLogLevel("Demo.Ext")).toBe(LogLevel.Off);
        expect(service.getDefaultLogLevel()).toBe(LogLevel.Debug);
        await service.setDefaultLogLevel(LogLevel.Error);
        expect(saved()).toEqual(["error", "demo.ext=off", "other.ext=warn"]);
    });

    it("the window takes the new default only from the previous one", async () => {
        const { logService, service } = setup();
        await service.setDefaultLogLevel(LogLevel.Debug);
        expect(logService.getWindowLevel()).toBe(LogLevel.Debug);
        logService.setLevel("*", LogLevel.Error);
        await service.setDefaultLogLevel(LogLevel.Trace);
        expect(logService.getWindowLevel()).toBe(LogLevel.Error);
    });

    it("so do the channels of the extension, and only they", async () => {
        const { logService, service } = setup();
        logService.setLevel("core", LogLevel.Info);
        logService.setLevel("demo.b", LogLevel.Error);
        await service.setDefaultLogLevel(LogLevel.Trace, "Demo.Ext");
        expect(["demo.a", "demo.b", "other", "core"].map((id) => logService.getLevel(id))).toEqual([
            LogLevel.Trace,
            LogLevel.Error,
            LogLevel.Info,
            LogLevel.Info,
        ]);
        expect(logService.getWindowLevel()).toBe(LogLevel.Info);
    });

    it("nothing changes when the file cannot be written", async () => {
        const { logService, service } = setup();
        fs.writeFileSync(argvResource, "{ nope");
        await expect(service.setDefaultLogLevel(LogLevel.Trace)).rejects.toThrow("Unable to write into the file.");
        await expect(service.setDefaultLogLevel(LogLevel.Trace, "demo.ext")).rejects.toThrow();
        expect([logService.getWindowLevel(), logService.getLevel("demo.a")]).toEqual([LogLevel.Info, LogLevel.Info]);
    });
});
