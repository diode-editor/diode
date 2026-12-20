import type * as vscode from "vscode";

import { formatLogLine } from "../../../platform/log/common/logLineFormat.ts";

import type { SubprocessRpc } from "./extHostProtocol.ts";
import { EventEmitter, LogLevel } from "./vscodeTypes.ts";
import type { WireOutputLevel } from "./wireTypes.ts";

/** The window log level as `env` sees it: channels follow it (upstream `logService.getLevel()`). */
export interface IWindowLogLevel {
    readonly level: LogLevel;
    /** Fires after {@link level} already answers the new value; a repeat of the same level does not fire. */
    readonly onDidChange: vscode.Event<LogLevel>;
}

/** A window that never leaves Info: namespaces built without `env` (tests, `vscode.window` alone). */
export const fixedInfoLogLevel: IWindowLogLevel = {
    level: LogLevel.Info,
    onDidChange: new EventEmitter<LogLevel>().event,
};

const UNKNOWN_ERROR = "An unknown error occurred. Please consult the log for more details.";

/** Upstream `toErrorMessage` for an `Error`: the message, with the stack after it when verbose. */
function errorMessage(error: Error, verbose: boolean): string {
    const message = error.message || UNKNOWN_ERROR;
    return verbose && error.stack !== undefined ? `${message}: ${error.stack}` : message;
}

/** Upstream `format` (platform/log/common/log.ts): arguments joined by a space, objects as JSON, errors by message. */
export function formatLogArgs(args: readonly unknown[], verbose = false): string {
    return args
        .map((arg) => {
            const value = arg instanceof Error ? errorMessage(arg, verbose) : arg;
            if (typeof value !== "object") return String(value as string | number | bigint | boolean | undefined);
            try {
                // `toJSON` may answer undefined although the type promises a string: upstream concatenates it as is.
                return (JSON.stringify(value) as string | undefined) ?? "undefined";
            } catch {
                // A cyclic object: upstream keeps it as is and concatenates it.
                return Object.prototype.toString.call(value);
            }
        })
        .join(" ");
}

type ChannelLevel = Exclude<LogLevel, LogLevel.Off>;

const wireLevel: Readonly<Record<ChannelLevel, WireOutputLevel>> = {
    [LogLevel.Trace]: "trace",
    [LogLevel.Debug]: "debug",
    [LogLevel.Info]: "info",
    [LogLevel.Warning]: "warn",
    [LogLevel.Error]: "error",
};

export interface IOutputChannelOptions {
    readonly rpc: SubprocessRpc;
    /** The panel's channel id (`extensions.<owner>.<slug>`); {@link name} is its label. */
    readonly id: string;
    readonly name: string;
    /**
     * Created with `{ log: true }`: `append`/`appendLine` are `info` lines that obey the level, as upstream. Otherwise
     * a plain channel: the text goes to the panel as written (upstream logger with `donotUseFormatters`, `'always'`).
     */
    readonly isLog: boolean;
    /** A plain channel's `createOutputChannel(name, languageId)`. */
    readonly languageId?: string;
    readonly windowLogLevel: IWindowLogLevel;
}

/** Upstream `OUTPUT_MODE_ID`: the grammar-less language of a plain channel created without a `languageId`. */
const PLAIN_LANGUAGE_ID = "Log";

/** `window.createOutputChannel`: every channel is a log channel, extensions call `channel.info(...)` on a plain one too. */
export function createLogOutputChannel({
    rpc,
    id,
    name,
    isLog,
    languageId = PLAIN_LANGUAGE_ID,
    windowLogLevel,
}: IOutputChannelOptions): vscode.LogOutputChannel {
    const canLog = (level: ChannelLevel): boolean =>
        windowLogLevel.level !== LogLevel.Off && level >= windowLogLevel.level;
    // A plain channel has no levelled lines on the wire: its `info(...)` is text in log format among the raw text.
    const write = (value: string): void => {
        rpc.notify("output.write", { channel: id, label: name, languageId, value });
    };
    const send = (level: ChannelLevel, value: string): void => {
        if (isLog) rpc.notify("output.append", { channel: id, label: name, level: wireLevel[level], value });
        else write(`${formatLogLine(Date.now(), wireLevel[level], value)}\n`);
    };
    // The level is checked before formatting: a filtered trace line costs no JSON.
    const entry =
        (level: ChannelLevel, verbose = false) =>
        (message: string, ...args: unknown[]): void => {
            if (canLog(level)) send(level, formatLogArgs([message, ...args], verbose));
        };
    // Upstream: a log channel's `append` is `info`, a plain one's goes as is.
    const append = (value: string): void => {
        if (!isLog) write(value);
        else if (canLog(LogLevel.Info)) send(LogLevel.Info, value);
    };
    const clear = (): void => {
        rpc.notify("output.clear", { channel: id });
    };
    const onDidChangeLogLevel = new EventEmitter<LogLevel>();
    const levelListener = windowLogLevel.onDidChange((level) => {
        onDidChangeLogLevel.fire(level);
    });
    return {
        name,
        get logLevel(): vscode.LogLevel {
            return windowLogLevel.level;
        },
        onDidChangeLogLevel: onDidChangeLogLevel.event,
        trace: entry(LogLevel.Trace, true),
        debug: entry(LogLevel.Debug),
        info: entry(LogLevel.Info),
        warn: entry(LogLevel.Warning),
        error: (error: string | Error, ...args: unknown[]) => {
            if (!canLog(LogLevel.Error)) return;
            // Upstream puts the stack first; one without a stack prints as `String(error)`.
            const head = error instanceof Error ? (error.stack ?? String(error)) : error;
            send(LogLevel.Error, formatLogArgs([head, ...args]));
        },
        append,
        // Upstream: a log channel's `appendLine` is `append`, the logger ends the line itself.
        appendLine: (value: string) => {
            append(isLog ? value : `${value}\n`);
        },
        // Upstream `$update(Replace)`: only `value` stays.
        replace: (value: string) => {
            clear();
            append(value);
        },
        clear,
        show: () => {
            rpc.notify("output.show", { channel: id, label: name, ...(isLog ? {} : { languageId }) });
        },
        // Upstream `$close`: the window closes the Output view only while it shows this channel.
        hide: () => {
            rpc.notify("output.hide", { channel: id });
        },
        dispose: () => {
            levelListener.dispose();
        },
    };
}
