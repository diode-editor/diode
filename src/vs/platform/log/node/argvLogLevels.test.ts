import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { parseCliArgs } from "../../environment/node/cliArgs.ts";
import { LogLevel } from "../common/logLevel.ts";
import { LogService } from "../common/logService.ts";
import { RingBufferSink } from "../common/ringBufferSink.ts";

import { applyStartupLogLevels, readArgvLogLevels, writeArgvLogLevels } from "./argvLogLevels.ts";

let root: string;
let file: string;

beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "diode-argv-"));
    file = path.join(root, "argv.json");
});

afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
});

function read(content: string) {
    fs.writeFileSync(file, content);
    const problems: string[] = [];
    const { window, extensions } = readArgvLogLevels(file, (problem) => problems.push(problem));
    return { window, extensions: [...extensions], problems };
}

describe("readArgvLogLevels", () => {
    it.each([
        ["a string", `{ "log-level": "debug" }`, LogLevel.Debug, []],
        ["a string of an extension", `{ "log-level": "Test.Demo=trace" }`, undefined, [["test.demo", LogLevel.Trace]]],
        [
            "an array, in a file with comments and a trailing comma",
            `{ // runtime\n "log-level": ["a.b=off", "WARN", "C.d-e.f:error"], }`,
            LogLevel.Warn,
            [
                ["a.b", LogLevel.Off],
                ["c.d-e.f", LogLevel.Error],
            ],
        ],
        ["no key", `{ "locale": "en" }`, undefined, []],
        ["an empty file", "", undefined, []],
        ["not an object", "null", undefined, []],
    ])("reads %s", (_name, content, window, extensions) => {
        expect(read(content)).toEqual({ window, extensions, problems: [] });
    });

    it("skips what is not a level and tells of it", () => {
        expect(read(`{ "log-level": ["loud", "a.b=loud", 3, "error"] }`)).toEqual({
            window: LogLevel.Error,
            extensions: [],
            problems: [`unknown log level "loud"`, `unknown log level "a.b=loud"`, "unknown log level 3"],
        });
    });

    it("a broken file gives no levels, even those that can be made out", () => {
        expect(read(`{ "log-level": "debug", oops`)).toEqual({
            window: undefined,
            extensions: [],
            problems: ["InvalidSymbol at offset 24"],
        });
    });

    it("no file is not a problem, an unreadable one is", () => {
        const problems: string[] = [];
        expect(readArgvLogLevels(file, (problem) => problems.push(problem)).window).toBeUndefined();
        expect(problems).toEqual([]);
        readArgvLogLevels(root, (problem) => problems.push(problem));
        expect(problems).toEqual([expect.stringContaining("EISDIR")]);
    });
});

describe("writeArgvLogLevels", () => {
    it("writes an array, the window's level first, and keeps the rest of the file", async () => {
        fs.writeFileSync(file, `{\n    // Do not remove\n    "locale": "en",\n    "log-level": "info"\n}\n`);
        await writeArgvLogLevels(file, {
            window: LogLevel.Debug,
            extensions: new Map([["demo.ext", LogLevel.Trace]]),
        });
        const text = fs.readFileSync(file, "utf-8");
        expect(text).toContain(`    // Do not remove\n    "locale": "en",\n`);
        expect(text.replace(/\s+/g, " ")).toContain(`"log-level": [ "debug", "demo.ext=trace" ]`);
    });

    it("creates the file with its directory; without a window level only the extensions are there", async () => {
        const fresh = path.join(root, "data", "argv.json");
        await writeArgvLogLevels(fresh, { window: undefined, extensions: new Map([["demo.ext", LogLevel.Warn]]) });
        expect(JSON.parse(fs.readFileSync(fresh, "utf-8"))).toEqual({ "log-level": ["demo.ext=warn"] });
    });

    it("refuses a file with parse errors and leaves it alone", async () => {
        fs.writeFileSync(file, `{ "locale": `);
        await expect(writeArgvLogLevels(file, { window: LogLevel.Debug, extensions: new Map() })).rejects.toThrow(
            "Unable to write into the file. Please open the file to correct errors/warnings in the file and try again.",
        );
        expect(fs.readFileSync(file, "utf-8")).toBe(`{ "locale": `);
    });
});

describe("applyStartupLogLevels", () => {
    const DEMO = "extensions.demo.ext.Demo.log";

    function start(content: string, args: readonly string[] = []) {
        fs.writeFileSync(file, content);
        const logService = new LogService();
        const history = new RingBufferSink();
        logService.addSink(history);
        applyStartupLogLevels(logService, file, parseCliArgs(args).logLevels);
        logService.createLogger(DEMO, { label: "Demo", extensionId: "Demo.Ext" });
        return {
            window: logService.getWindowLevel(),
            demo: logService.getLevel(DEMO),
            log: history.getEntries("configuration").map((e) => [e.level, e.message]),
        };
    }
    const SAVED = `{ "log-level": ["debug", "demo.ext=trace"] }`;

    it("[api:env.logLevel] [api:LogOutputChannel.logLevel] argv.json sets the window's and the extension's levels", () => {
        expect(start(SAVED)).toEqual({ window: LogLevel.Debug, demo: LogLevel.Trace, log: [] });
        expect(start("{}")).toEqual({ window: LogLevel.Info, demo: LogLevel.Info, log: [] });
    });

    it("the command line is above it: the window's level and a channel's, even one equal to the window's", () => {
        expect(start(SAVED, ["--log", "error"])).toMatchObject({ window: LogLevel.Error, demo: LogLevel.Trace });
        expect(start(SAVED, ["--verbose"]).window).toBe(LogLevel.Trace);
        expect(start(SAVED, ["--log", `${DEMO}:warn`])).toMatchObject({ window: LogLevel.Debug, demo: LogLevel.Warn });
        expect(start(SAVED, ["--log", `${DEMO}:debug`]).demo).toBe(LogLevel.Debug);
    });

    it("a broken file or an unknown level is a warning, the built-in defaults stay", () => {
        expect(start("{ nope")).toEqual({
            window: LogLevel.Info,
            demo: LogLevel.Info,
            log: [[LogLevel.Warn, `${file}: InvalidSymbol at offset 2`]],
        });
        expect(start(`{ "log-level": "loud" }`)).toEqual({
            window: LogLevel.Info,
            demo: LogLevel.Info,
            log: [[LogLevel.Warn, `${file}: unknown log level "loud"`]],
        });
    });
});
