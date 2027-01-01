import * as fs from "node:fs";

import { parse as parseJsonc, type ParseError, printParseErrorCode } from "jsonc-parser";

import { editJsonFile } from "../../../base/node/editJsonFile.ts";
import { isFileNotFound } from "../../../base/node/fsErrors.ts";
import type { ILogService } from "../common/iLogService.ts";
import { type LogLevel, logLevelName, parseLogLevel } from "../common/logLevel.ts";

const LOG_LEVEL_KEY = "log-level";

/** Upstream `EXTENSION_IDENTIFIER_WITH_LOG_REGEX`. */
const EXTENSION_WITH_LEVEL = /^([^.]+\..+)[:=](.+)$/;

/** Upstream `ERROR_INVALID_FILE` of `IJSONEditingService`. */
const INVALID_FILE_ERROR =
    "Unable to write into the file. Please open the file to correct errors/warnings in the file and try again.";

/** The default log levels kept in `argv.json` under `log-level`. */
export interface IArgvLogLevels {
    readonly window: LogLevel | undefined;
    /** By lowercased extension id. */
    readonly extensions: ReadonlyMap<string, LogLevel>;
}

/** Upstream `_parseLogLevelsFromArgv`: a string or an array of `<level>` and `<extensionId>=<level>`. */
function parseArgvLogLevels(content: string, onProblem: (problem: string) => void): IArgvLogLevels {
    const extensions = new Map<string, LogLevel>();
    let window: LogLevel | undefined;
    const errors: ParseError[] = [];
    const argv = parseJsonc(content, errors, { allowTrailingComma: true, allowEmptyContent: true }) as
        | Record<string, unknown>
        | null
        | undefined;
    if (errors.length > 0) {
        onProblem(`${printParseErrorCode(errors[0].error)} at offset ${String(errors[0].offset)}`);
        return { window, extensions };
    }
    for (const entry of [argv?.[LOG_LEVEL_KEY] ?? []].flat() as unknown[]) {
        const text = String(entry);
        const ofExtension = EXTENSION_WITH_LEVEL.exec(text);
        const level = parseLogLevel(ofExtension === null ? text : ofExtension[2]);
        if (level === undefined) onProblem(`unknown log level ${JSON.stringify(entry)}`);
        else if (ofExtension === null) window = level;
        else extensions.set(ofExtension[1].toLowerCase(), level);
    }
    return { window, extensions };
}

/** Never fails: a file that cannot be read or parsed gives no levels, an entry that is not a level is skipped. */
export function readArgvLogLevels(
    file: string,
    onProblem: (problem: string) => void = () => undefined,
): IArgvLogLevels {
    let content = "";
    try {
        content = fs.readFileSync(file, "utf-8");
    } catch (err) {
        if (!isFileNotFound(err)) onProblem(String(err));
    }
    return parseArgvLogLevels(content, onProblem);
}

/** Upstream `_writeLogLevelsToArgv`: always an array; the rest of the file keeps its text. Rejects a file with parse errors. */
export async function writeArgvLogLevels(file: string, { window, extensions }: IArgvLogLevels): Promise<void> {
    const value = [
        ...(window === undefined ? [] : [logLevelName(window)]),
        ...[...extensions].map(([extensionId, level]) => `${extensionId}=${logLevelName(level)}`),
    ];
    await editJsonFile(file, [LOG_LEVEL_KEY], value, { missingContent: "", invalidContentError: INVALID_FILE_ERROR });
}

/**
 * The levels of a launch: `argv.json`, then the command line (`--log`, `--verbose`) over it. Call it before the first
 * write to the log but with its sinks attached: the problems of the file go there as warnings.
 */
export function applyStartupLogLevels(
    logService: ILogService,
    argvFile: string,
    commandLine: readonly { readonly channel: string; readonly level: LogLevel }[],
): void {
    const problems: string[] = [];
    const { window, extensions } = readArgvLogLevels(argvFile, (problem) => problems.push(problem));
    if (window !== undefined) logService.setLevel("*", window);
    for (const [extensionId, level] of extensions) logService.setExtensionLevel(extensionId, level);
    // The last rule for the same channel wins, the window level comes first.
    for (const { channel, level } of commandLine) logService.setLevel(channel, level);
    const logger = logService.createLogger("configuration");
    for (const problem of problems) logger.warn(`${argvFile}: ${problem}`);
}
