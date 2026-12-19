import type * as vscode from "vscode";

import type { SubprocessRpc } from "./extHostProtocol.ts";
import type { ExtensionOwner } from "./vscodeHostContext.ts";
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
                return JSON.stringify(value);
            } catch {
                // A cyclic object: upstream keeps it as is and concatenates it.
                return Object.prototype.toString.call(value);
            }
        })
        .join(" ");
}

const wireLevel: Readonly<Record<Exclude<LogLevel, LogLevel.Off>, WireOutputLevel>> = {
    [LogLevel.Trace]: "trace",
    [LogLevel.Debug]: "debug",
    [LogLevel.Info]: "info",
    [LogLevel.Warning]: "warn",
    [LogLevel.Error]: "error",
};

export interface IOutputChannelOptions {
    readonly rpc: SubprocessRpc;
    readonly owner: ExtensionOwner;
    readonly windowLogLevel: IWindowLogLevel;
    readonly slugify: (name: string) => string;
}

/**
 * `window.createOutputChannel`. id `extensions.<owner>.<slug>`: same-named channels of different extensions and host
 * loggers do not collide. Every channel is a log channel (extensions call `channel.info(...)` on a plain channel too);
 * `{ log: true }` decides only whether `append`/`appendLine` obey the level, as upstream (a plain channel's logger is
 * `'always'`).
 */
export function createOutputChannelFactory({
    rpc,
    owner,
    windowLogLevel,
    slugify,
}: IOutputChannelOptions): (name: string, languageIdOrOptions?: string | { log: true }) => vscode.LogOutputChannel {
    return (name, languageIdOrOptions) => {
        const prefix = owner.current === undefined ? "extensions." : `extensions.${owner.current}.`;
        const channel = prefix + slugify(name);
        const isLog = typeof languageIdOrOptions === "object";
        const canLog = (level: Exclude<LogLevel, LogLevel.Off>): boolean =>
            windowLogLevel.level !== LogLevel.Off && level >= windowLogLevel.level;
        const log = (level: Exclude<LogLevel, LogLevel.Off>, value: string): void => {
            if (!canLog(level)) return;
            rpc.notify("output.append", { channel, label: name, level: wireLevel[level], value });
        };
        const appendInfo = (value: string): void => {
            if (isLog) log(LogLevel.Info, value);
            else rpc.notify("output.append", { channel, label: name, level: "info", value });
        };
        // append without a newline is buffered until `\n`: the panel is line-based.
        let pending = "";
        const flushPending = (): void => {
            if (pending === "") return;
            const value = pending;
            pending = "";
            appendInfo(value);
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
            trace: (message: string, ...args: unknown[]) => {
                log(LogLevel.Trace, formatLogArgs([message, ...args], true));
            },
            debug: (message: string, ...args: unknown[]) => {
                log(LogLevel.Debug, formatLogArgs([message, ...args]));
            },
            info: (message: string, ...args: unknown[]) => {
                log(LogLevel.Info, formatLogArgs([message, ...args]));
            },
            warn: (message: string, ...args: unknown[]) => {
                log(LogLevel.Warning, formatLogArgs([message, ...args]));
            },
            error: (error: string | Error, ...args: unknown[]) => {
                // Upstream puts the stack first; one without a stack prints as `String(error)`.
                const head = error instanceof Error ? (error.stack ?? String(error)) : error;
                log(LogLevel.Error, formatLogArgs([head, ...args]));
            },
            append: (value: string) => {
                pending += value;
                let nl = pending.indexOf("\n");
                while (nl !== -1) {
                    appendInfo(pending.slice(0, nl));
                    pending = pending.slice(nl + 1);
                    nl = pending.indexOf("\n");
                }
            },
            appendLine: (value: string) => {
                flushPending();
                appendInfo(value);
            },
            replace: () => {
                /* no-op: the log is append-only */
            },
            clear: () => {
                /* no-op: the log is append-only */
            },
            show: () => {
                rpc.notify("output.show", { channel, label: name });
            },
            hide: () => {
                /* no-op */
            },
            dispose: () => {
                flushPending();
                levelListener.dispose();
            },
        };
    };
}
