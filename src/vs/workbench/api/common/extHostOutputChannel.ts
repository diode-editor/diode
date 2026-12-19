import type * as vscode from "vscode";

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
    /** Created with `{ log: true }`: `append`/`appendLine` obey the level, as upstream (a plain channel's logger is `'always'`). */
    readonly isLog: boolean;
    readonly windowLogLevel: IWindowLogLevel;
}

/** `window.createOutputChannel`: every channel is a log channel, extensions call `channel.info(...)` on a plain one too. */
export function createLogOutputChannel({
    rpc,
    id,
    name,
    isLog,
    windowLogLevel,
}: IOutputChannelOptions): vscode.LogOutputChannel {
    const canLog = (level: ChannelLevel): boolean =>
        windowLogLevel.level !== LogLevel.Off && level >= windowLogLevel.level;
    const send = (level: ChannelLevel, value: string): void => {
        rpc.notify("output.append", { channel: id, label: name, level: wireLevel[level], value });
    };
    // The level is checked before formatting: a filtered trace line costs no JSON.
    const entry =
        (level: ChannelLevel, verbose = false) =>
        (message: string, ...args: unknown[]): void => {
            if (canLog(level)) send(level, formatLogArgs([message, ...args], verbose));
        };
    const appendLine = (value: string): void => {
        if (!isLog || canLog(LogLevel.Info)) send(LogLevel.Info, value);
    };
    // append without a newline is buffered until `\n`: the panel is line-based.
    let pending = "";
    const flushPending = (): void => {
        if (pending === "") return;
        const value = pending;
        pending = "";
        appendLine(value);
    };
    const append = (value: string): void => {
        pending += value;
        let nl = pending.indexOf("\n");
        while (nl !== -1) {
            appendLine(pending.slice(0, nl));
            pending = pending.slice(nl + 1);
            nl = pending.indexOf("\n");
        }
    };
    // Upstream `$update(Clear)`: an unfinished `append` goes with the rest.
    const clear = (): void => {
        pending = "";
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
        appendLine: (value: string) => {
            flushPending();
            appendLine(value);
        },
        // Upstream `$update(Replace)`: only `value` stays; it is flushed at once, the panel shows it without a newline.
        replace: (value: string) => {
            clear();
            append(value);
            flushPending();
        },
        clear,
        show: () => {
            rpc.notify("output.show", { channel: id, label: name });
        },
        // Upstream `$close`: the window closes the Output view only while it shows this channel.
        hide: () => {
            rpc.notify("output.hide", { channel: id });
        },
        dispose: () => {
            flushPending();
            levelListener.dispose();
        },
    };
}
